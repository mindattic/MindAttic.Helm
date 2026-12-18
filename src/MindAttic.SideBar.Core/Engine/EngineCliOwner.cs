using System.Globalization;
using MindAttic.SideBar.Activity;
using MindAttic.SideBar.Billing;
using MindAttic.SideBar.Budget;
using MindAttic.SideBar.Chats;
using MindAttic.SideBar.Engine.Contract;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Settings;
using MindAttic.SideBar.Term;
using MindAttic.SideBar.Ui.Dashboard;

namespace MindAttic.SideBar.Engine;

/// <summary>
/// The Engine API's CLIs (M.ORCH-T5044): engine.cli.start, stop and list, run in the daemon, which is so the only parent of every
/// CLI's CliHost. A start is checked and launched as the New CLI dialog's always was (<see cref="NewCli.StartHere"/>); a restored
/// tab's request starts exactly as saved (<see cref="NewCli.StartPane"/>); a chat opens in ChatHost (<see cref="ChatHostDirect"/>).
/// </summary>
public sealed class EngineCliOwner(JsonStore store, SessionControl control)
{
    public async Task<EngineCliStarted> StartAsync(EngineCliStartParams p, CancellationToken ct)
    {
        if (p.Pane is { Length: > 0 } pane)
        {
            PaneRequest request;
            try { request = PaneBroker.Deserialize(pane) ?? throw new InvalidOperationException("the pane is empty"); }
            catch (Exception ex) when (ex is System.Text.Json.JsonException or InvalidOperationException) { return new(false, null, $"Not a tab request: {ex.Message}"); }
            try
            {
                var id = await Task.Run(() => NewCli.StartPane(store, request), ct).ConfigureAwait(false);
                OrchestratorLog.For("Engine").Information("engine.cli.start: {Title:l} in {Folder:l} started as {Id:l}", request.Title, request.Directory, id);
                return new(true, id, $"{request.Title}: started");
            }
            catch (InvalidOperationException ex) { return new(false, null, ex.Message); }
        }

        var command = new NewCliCommand(p.Login, p.Project, Prompt: p.Prompt)
        {
            Provider = p.Provider, Model = p.Model, Elevated = p.Elevated ?? false, CommandLine = p.CommandLine, Title = p.Title,
            Kind = p.Mode == EngineCliMode.Chat ? NewCli.Chat : NewCli.Terminal,
        };
        if (p.Mode == EngineCliMode.Chat) return await OpenChatAsync(command, ct).ConfigureAwait(false);
        var (started, line) = await Task.Run(() => NewCli.StartHere(store, control, command, ct), ct).ConfigureAwait(false);
        return new(started is not null, started, line);
    }

    /// <summary>A chat in ChatHost on <paramref name="p"/>'s login and project; ChatHost sets the login's environment itself.</summary>
    private async Task<EngineCliStarted> OpenChatAsync(NewCliCommand p, CancellationToken ct)
    {
        var log = OrchestratorLog.For("Engine");
        EngineCliStarted No(string why)
        {
            log.Warning("engine.cli.start: chat in {Repo:l} on {Login:l} not opened: {Why:l}", p.Repo, p.Login, why);
            return new(false, null, why);
        }
        if (NewCli.Directory(p.Repo) is not { } target) return No($"{p.Repo} is neither a roster repo nor a folder");
        // As NewCli.OpenChatAsync does (M.ORCH-T5327): clone a missing checkout, fast-forward a clean one, then the login lock and
        // the node and disk start guards.
        if (await NewCli.EnsureCheckoutAsync(p.Repo, target, ct).ConfigureAwait(false) is { } unusable) return No(unusable);
        if (!ApiKeyPerson.Is(p.Login) && AccountDirs.Normalize(p.Login) is { } email && LoginLocks.IsLocked(LoginLocks.Load(store), email))
            return No($"{p.Login} is locked");
        var settings = store.LoadSettings();
        if ((NodeAdmission.StartHeld(settings) ?? DiskGuard.StartHeld(settings)) is { } held) return No(held);
        try
        {
            var chatId = await ChatHostDirect.OpenAsync(new ChatOpenRequest(p.Login, target.Path)
            {
                Model = string.IsNullOrWhiteSpace(p.Model) ? null : p.Model.Trim(),
                Prompt = string.IsNullOrWhiteSpace(p.Prompt) ? null : p.Prompt,
                Provider = NewCli.ChatProviderOf(p.Provider),
                Elevated = p.Elevated,
            }, cancel: ct).ConfigureAwait(false);
            return new(true, chatId, $"{target.Title}: chat opened");
        }
        // Only the caller's own cancel passes through; the open's own timeout is a chat that didn't open (M.ORCH-T5431).
        catch (Exception ex) when (ex is not OutOfMemoryException && !(ex is OperationCanceledException && ct.IsCancellationRequested)) { return new(false, null, ex.Message); }
    }

    public static EngineCliStopped Stop(string id)
    {
        if (TermSessions.Get(id) is not { } session) return new(false, $"No CLI {id} runs on this machine");
        return CliHostKill.Kill(session) ? new(true, $"{session.Title ?? id}: ended") : new(false, $"{session.Title ?? id}: its CliHost still runs (see the log)");
    }

    /// <summary>Every CLI's CliHost in the registry, each with its tab request when it has one.</summary>
    public static EngineClis List() =>
        new([.. TermSessions.Enumerate().Select(s => new EngineCli(s.Id, s.Pipe, s.HostPid, s.Title, s.Login, s.Repo, s.Cwd, s.State,
            s.StartedUtc.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture), s.IsMenu,
            TermPaneFile.Read(s.Id) is { } pane ? PaneBroker.Serialize(pane) : null))]);
}
