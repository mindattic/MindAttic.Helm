using System.ComponentModel;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Term;
using Spectre.Console;
using Spectre.Console.Cli;

/// <summary>
/// <c>orchestrator attach &lt;SESSION&gt;</c> (M.ORCH-T4980): makes this console window a hosted CLI's own terminal. It joins the
/// CLI's TermHost session as an interactive viewer (<see cref="TermAttach"/>), writes its VT output to the console, sends the
/// console's keys and size back, and holds the session's viewer slot (<see cref="TermViewerSlot"/>) so no fallback viewer or
/// Show CLI window doubles it. It ends when the CLI exits or its host goes away; closing the window ends only this process, and
/// the CLI runs on under its host.
/// </summary>
internal sealed class AttachCommand : AsyncCommand<AttachCommand.Settings>
{
    public sealed class Settings : CommandSettings
    {
        [CommandArgument(0, "<SESSION>")]
        [Description("A hosted CLI's session id, or the start of one, from orchestrator term list.")]
        public string Session { get; init; } = "";
    }

    public override async Task<int> ExecuteAsync(CommandContext context, Settings settings)
    {
        if (string.IsNullOrWhiteSpace(settings.Session))
        { AnsiConsole.MarkupLine("[red]Name the session to attach to (orchestrator term list lists them).[/]"); return 1; }
        var (session, error) = DockTarget.Resolve(settings.Session);
        if (session is null) { AnsiConsole.MarkupLine($"[red]{Markup.Escape(error!)}[/]"); return 1; }
        if (string.Equals(session.Id, Environment.GetEnvironmentVariable("MINDATTIC_TERM_ID"), StringComparison.OrdinalIgnoreCase))
        { AnsiConsole.MarkupLine("[red]That is this CLI's own session: attach to it from another window.[/]"); return 1; }
        if (!OperatingSystem.IsWindows()) { AnsiConsole.MarkupLine("[red]attach runs on Windows only.[/]"); return 1; }

        using var slot = TermAttach.TryHoldSlot(session.Id);
        if (slot is null)
        { AnsiConsole.MarkupLine($"[yellow]{Markup.Escape(session.Repo ?? session.Id)} already has a window of its own.[/]"); return 2; }

        using var raw = RawConsole.Enter(out var rawError);
        if (raw is null) { AnsiConsole.MarkupLine($"[red]{Markup.Escape(rawError!)}[/]"); return 1; }

        var pipe = string.IsNullOrWhiteSpace(session.Pipe) ? TermProtocol.PipeName(session.Id) : session.Pipe;
        var name = session.Repo ?? session.Title ?? session.Id;
        Console.Title = name;
        await using var console = Console.OpenStandardOutput();
        await using var keys = Console.OpenStandardInput();
        TermAttach.Ended ended;
        try
        {
            ended = await TermAttach.AttachAsync(pipe, console, keys, raw.Size, title => { try { Console.Title = title; } catch (IOException) { } },
                CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or TimeoutException or OperationCanceledException or UnauthorizedAccessException)
        {
            ended = new TermAttach.Ended(null, $"Couldn't attach to {name}: {ex.Message}");
        }
        await console.WriteAsync(System.Text.Encoding.UTF8.GetBytes(TermAttach.ResetModes + "\r\n")).ConfigureAwait(false);
        raw.Dispose();
        AnsiConsole.MarkupLine($"[grey]{Markup.Escape(ended.Message)}[/]");
        // A CLI that was stopped (SideBar's ×, orchestrator clis stop) takes its host and session record with it: exit clean then,
        // so Windows Terminal closes the tab instead of leaving "[process exited with code 2]" (M.ORCH-T5116). A host that
        // went away while its session is still listed is a lost link, and the tab stays to say so.
        // The pipe breaks a moment before the host removes its record, so the record gets a few seconds to go (live, 2026-12-14:
        // checked at once, a stopped CLI's tab stayed open).
        return ended.ExitCode is not null || await SessionGoneAsync(session.Id, TimeSpan.FromSeconds(5)).ConfigureAwait(false) ? 0 : 2;
    }

    /// <summary>Whether session <paramref name="id"/>'s record is gone within <paramref name="wait"/>: its CLI was stopped.
    /// <paramref name="exists"/> stands in for <see cref="TermSessions.Get"/> in tests.</summary>
    internal static async Task<bool> SessionGoneAsync(string id, TimeSpan wait, Func<string, bool>? exists = null)
    {
        exists ??= s => TermSessions.Get(s) is not null;
        var until = DateTime.UtcNow + wait;
        while (true)
        {
            if (!exists(id)) return true;
            if (DateTime.UtcNow >= until) return false;
            await Task.Delay(250).ConfigureAwait(false);
        }
    }
}
