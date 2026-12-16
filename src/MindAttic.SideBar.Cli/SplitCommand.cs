using System.ComponentModel;
using MindAttic.SideBar;
using MindAttic.Tickets.Data;
using Spectre.Console;
using Spectre.Console.Cli;

/// <summary>
/// <c>orchestrator split &lt;repo&gt; --account &lt;email&gt; --brief &lt;file&gt; [--ticket ID]... [--from &lt;session&gt;]</c>
/// (M.ORCH-T5331): hands a piece of work to a new CLI in one step. It starts a Claude CLI in &lt;repo&gt; on that login the way
/// <c>orchestrator start --window</c> does (<see cref="StartCommand"/>, its own CliHost and window, the brief's text as its first
/// prompt), prints the new session id, carries the prompts queued for &lt;repo&gt; in the --from CLI's queue (else this CLI's own,
/// <c>MINDATTIC_TERM_ID</c>) to the end of the new CLI's queue (<see cref="PromptQueueCli.Transfer"/>, as <c>clis queue move
/// --to --repo</c> does), and notes each --ticket with the new session. Exit 0 started (a queue move or note that failed is said in
/// yellow), 1 the brief, a ticket or the start was refused, as <c>start</c>'s own exit.
/// </summary>
internal sealed class SplitCommand : AsyncCommand<SplitCommand.Settings>
{
    public const string NoteAuthor = "orchestrator split";

    public sealed class Settings : CommandSettings
    {
        [CommandArgument(0, "<REPO>")]
        [Description("The repo the new CLI works in.")]
        public string Repo { get; init; } = "";

        [CommandOption("--account <EMAIL>")]
        [Description("The login the new CLI runs on (its whole email), as orchestrator start --account.")]
        public string? Account { get; init; }

        [CommandOption("--brief <FILE>")]
        [Description("A file whose text is the new CLI's first prompt.")]
        public string? Brief { get; init; }

        [CommandOption("--ticket <ID>")]
        [Description("A ticket the new CLI takes over; each is noted with its session. Repeat for more.")]
        public string[] Tickets { get; init; } = [];

        [CommandOption("--from <SESSION>")]
        [Description("The CLI whose queued prompts for <REPO> move to the new one (a session id, pid or repo, as clis queue takes); without it, this CLI's own session (MINDATTIC_TERM_ID).")]
        public string? From { get; init; }
    }

    public override async Task<int> ExecuteAsync(CommandContext context, Settings settings)
    {
        if (string.IsNullOrWhiteSpace(settings.Account))
        {
            AnsiConsole.MarkupLine("[red]Name the login: --account <email>.[/]");
            return 1;
        }
        if (string.IsNullOrWhiteSpace(settings.Brief))
        {
            AnsiConsole.MarkupLine("[red]Give the brief: --brief <file>.[/]");
            return 1;
        }
        string brief;
        try { brief = await File.ReadAllTextAsync(settings.Brief.Trim()).ConfigureAwait(false); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            AnsiConsole.MarkupLine($"[red]Couldn't read the brief {Markup.Escape(settings.Brief.Trim())}: {Markup.Escape(ex.Message)}[/]");
            return 1;
        }
        if (string.IsNullOrWhiteSpace(brief))
        {
            AnsiConsole.MarkupLine($"[red]The brief {Markup.Escape(settings.Brief.Trim())} is empty.[/]");
            return 1;
        }
        var tickets = settings.Tickets.Select(t => t.Trim()).Where(t => t.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        // Every ticket is checked before the CLI starts, so a mistyped one starts nothing.
        if (tickets.Count > 0 && MissingTicket(tickets) is { } missing)
        {
            AnsiConsole.MarkupLine($"[red]{Markup.Escape(missing)} Not started.[/]");
            return 1;
        }

        // The start itself is orchestrator start --window --new: a terminal under its own CliHost, never a message to a CLI already
        // open on that login (a split is a new CLI by definition).
        var start = new StartCommand();
        var exit = start.Execute(context, new StartCommand.Settings
        {
            Repo = settings.Repo,
            Account = settings.Account,
            Prompt = brief,
            Window = true,
            New = true,
        });
        if (exit != 0) return exit;
        if (start.Started is not { } started)
        {
            AnsiConsole.MarkupLine("[red]The CLI didn't start as a hosted session, so there is no session to hand the queue and tickets to.[/]");
            return 1;
        }
        Console.Out.WriteLine($"Session: {started.Id}");

        await MoveQueueAsync(settings, started.Id).ConfigureAwait(false);
        if (tickets.Count > 0) NoteTickets(tickets, settings.Repo, started.Id, started.AgentId, settings.Account!.Trim());
        return 0;
    }

    /// <summary>Why one of <paramref name="tickets"/> can't be noted (the ticket database or the ticket is missing); null when all are there.</summary>
    private static string? MissingTicket(IReadOnlyList<string> tickets)
    {
        using var db = TicketsDb.OpenIfMigrated(OrchestratorOptions.Load().WorkspaceRoot);
        if (db is null) return "The workspace has no ticket database to note --ticket on.";
        return tickets.FirstOrDefault(t => db.Ticket(t) is null) is { } gone ? $"No ticket {gone}." : null;
    }

    /// <summary>Carries the prompts queued for the repo in the --from CLI's queue (else this CLI's own) to the new session's queue.
    /// Never fails the split: the CLI is already running, so a problem is said in yellow.</summary>
    private static async Task MoveQueueAsync(Settings settings, string toSession)
    {
        var from = string.IsNullOrWhiteSpace(settings.From) ? Environment.GetEnvironmentVariable("MINDATTIC_TERM_ID") : settings.From.Trim();
        if (string.IsNullOrWhiteSpace(from))
        {
            AnsiConsole.MarkupLine("[grey]No --from and this CLI has no session of its own (MINDATTIC_TERM_ID): no queued prompts moved.[/]");
            return;
        }
        if (UiCli.CaughtUp(out var state, out _) is not { } replica)
        {
            AnsiConsole.MarkupLine($"[yellow]Queued prompts not moved: the shared UI state couldn't be read. orchestrator clis queue move {Markup.Escape(from)} --to {Markup.Escape(toSession)} --repo {Markup.Escape(settings.Repo)} tries again.[/]");
            return;
        }
        var (fromSession, error) = await PromptQueueTarget.ResolveAsync(replica, from).ConfigureAwait(false);
        if (fromSession is null)
        {
            AnsiConsole.MarkupLine($"[yellow]Queued prompts not moved: {Markup.Escape(error ?? $"no open CLI matches {from}")}.[/]");
            return;
        }
        var outcome = PromptQueueCli.Transfer(replica, fromSession, toSession, [], settings.Repo);
        if (outcome.Exit != 0)
        {
            AnsiConsole.MarkupLine($"[yellow]Queued prompts not moved: {Markup.Escape(outcome.Message)}[/]");
            return;
        }
        if (!PromptQueueCli.Publish(replica, state, outcome, out _)) return;
        AnsiConsole.MarkupLine($"[green]{Markup.Escape(outcome.Message)}[/]");
    }

    /// <summary>Notes each ticket with the session (and agent) now working it.</summary>
    private static void NoteTickets(IReadOnlyList<string> tickets, string repo, string session, string? agent, string account)
    {
        try
        {
            using var db = TicketsDb.OpenIfMigrated(OrchestratorOptions.Load().WorkspaceRoot);
            if (db is null)
            {
                AnsiConsole.MarkupLine("[yellow]Tickets not noted: the workspace has no ticket database.[/]");
                return;
            }
            var text = $"Split to a new CLI in {repo} on {account}: session {session}" + (agent is { Length: > 0 } ? $" (agent {agent})" : "") + ".";
            foreach (var id in tickets)
            {
                try
                {
                    var note = db.AddNote(id, NoteAuthor, text);
                    AnsiConsole.MarkupLine($"[grey]Noted {Markup.Escape(note.TicketId)} with session {Markup.Escape(session)}.[/]");
                }
                catch (KeyNotFoundException ex) { AnsiConsole.MarkupLine($"[yellow]{Markup.Escape(id)} not noted: {Markup.Escape(ex.Message)}[/]"); }
            }
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            AnsiConsole.MarkupLine($"[yellow]Tickets not noted: {Markup.Escape(ex.Message)}[/]");
        }
    }
}
