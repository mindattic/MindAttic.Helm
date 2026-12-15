using System.Globalization;
using System.Runtime.CompilerServices;
using MindAttic.SideBar.Billing;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Term;
using MindAttic.SideBar.Ui.Dashboard.Chats;
using MindAttic.SideBar.Ui.Dashboard.Tabs;

namespace MindAttic.SideBar.Ui.Dashboard;

/// <summary>Turns terminal CLI tab <paramref name="TabId"/> into a chat (M.ORCH-T4857); answers the chat's id, or null.</summary>
public sealed record CliToChatCommand(string TabId)
{
    public const string Name = "cmd.cli.toChat";
}

/// <summary>Turns every idle local Claude terminal CLI into a chat (M.ORCH-T4865); answers what it did.</summary>
public sealed record CliAllToChatCommand
{
    public const string Name = "cmd.cli.allToChat";
}

/// <summary>
/// A terminal CLI out of xterm (M.ORCH-T4857): an idle Claude CLI in a TermHost on this machine is closed and its Claude session
/// reopened in ChatHost on the same login and folder (<c>chat.create</c>'s resume, M.ORCH-T4855), whose page shows its earlier
/// turns (M.ORCH-T4856) and takes its next messages from the composer. Its session id, folder and login come from the live CLI
/// roster (<see cref="AccountMove.Live"/>), found by its TermHost's pid as a restart finds it.
/// <para>A Claude session has one open chat at most (M.ORCH-T5151): before the terminal closes, ChatHost's open chats are read
/// afresh (<see cref="ChatHostCalls"/>), and an open chat already resuming the same session is brought back instead of a new
/// one made (<see cref="OpenOverAsync"/>). A running or asking twin leaves the terminal as it is, and when ChatHost's list can't
/// be read nothing is closed or opened.</para>
/// </summary>
public static class CliToChat
{
    /// <summary>ChatHost's <c>chat.list</c>, <c>chat.close</c> and <c>chat.reopen</c>, registered by the process holding the
    /// ChatHost link (UiHost) beside its <see cref="NewCli.ChatOpener"/> (M.ORCH-T5151).</summary>
    public sealed record ChatHostCalls(
        Func<CancellationToken, Task<IReadOnlyList<ChatInfo>>> List,
        Func<string, CancellationToken, Task> Close,
        Func<string, CancellationToken, Task> Reopen);

    /// <summary>What to do with the open chats over one Claude session before it becomes a chat: <see cref="Live"/>, a running or
    /// asking one that blocks the turn; else <see cref="Keep"/>, the one to bring back, and <see cref="Extra"/>, the idle rest to close.</summary>
    internal sealed record ChatReuse(ChatInfo? Live, ChatInfo? Keep, IReadOnlyList<ChatInfo> Extra);

    private static readonly ConditionalWeakTable<DashboardModel, ChatHostCalls> hosts = new();

    /// <summary>Has <paramref name="model"/>'s CLI-to-chat turns read and close ChatHost's open chats through <paramref name="calls"/>.</summary>
    public static void ReuseChatsWith(DashboardModel model, ChatHostCalls calls) => hosts.AddOrUpdate(model, calls);

    /// <summary>The open chats in <paramref name="listed"/> (ChatHost's <c>chat.list</c>, in its order) resuming Claude session
    /// <paramref name="sessionId"/>: the first running or asking one blocks; else the one listed last (made last) is kept and the
    /// others are extra.</summary>
    internal static ChatReuse Plan(IReadOnlyList<ChatInfo> listed, string sessionId)
    {
        var twins = listed.Where(c => string.Equals(c.SdkSessionId, sessionId, StringComparison.Ordinal)).ToList();
        if (twins.FirstOrDefault(ChatSweep.IsLive) is { } live) return new(live, null, []);
        return twins.Count == 0 ? new(null, null, []) : new(null, twins[^1], twins[..^1]);
    }

    /// <summary>
    /// The chat <paramref name="request"/>'s Claude session continues in, once its terminal closed: each extra twin of
    /// <paramref name="reuse"/> is closed, and the kept one is closed and reopened, so its next message resumes the session as
    /// the terminal left it, and its id answered. A kept chat ChatHost won't close is answered as it is, never doubled; one that
    /// closed but won't reopen (its transcript unreadable) stays closed, and only then is a new chat opened through
    /// <paramref name="open"/>. With no twin, a new chat opens.
    /// </summary>
    internal static async Task<string> OpenOverAsync(ChatHostCalls host, NewCli.ChatOpener open, ChatOpenRequest request, ChatReuse reuse,
        CancellationToken ct)
    {
        if (reuse.Live is not null) throw new InvalidOperationException($"chat {reuse.Live.ChatId} runs the same Claude session");
        var log = OrchestratorLog.For("Dashboard");
        foreach (var extra in reuse.Extra)
        {
            try
            {
                await host.Close(extra.ChatId, ct).ConfigureAwait(false);
                log.Information("CLI to chat: closed chat {ChatId:l}, an idle twin over Claude session {Session:l}", extra.ChatId, request.Resume);
            }
            catch (Exception ex) when (ex is not OutOfMemoryException and not OperationCanceledException)
            {
                log.Warning("CLI to chat: idle twin chat {ChatId:l} didn't close ({Error:l}); the stale chat sweep takes it", extra.ChatId, ex.Message);
            }
        }
        if (reuse.Keep is { } keep)
        {
            try
            {
                await host.Close(keep.ChatId, ct).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is not OutOfMemoryException and not OperationCanceledException)
            {
                log.Warning("CLI to chat: chat {ChatId:l} over the same session didn't close ({Error:l}); it is kept as it is", keep.ChatId, ex.Message);
                return keep.ChatId;
            }
            try
            {
                await host.Reopen(keep.ChatId, ct).ConfigureAwait(false);
                log.Information("CLI to chat: Claude session {Session:l} continues in its open chat {ChatId:l}", request.Resume, keep.ChatId);
                return keep.ChatId;
            }
            catch (Exception ex) when (ex is not OutOfMemoryException and not OperationCanceledException)
            {
                log.Warning("CLI to chat: chat {ChatId:l} closed but didn't reopen ({Error:l}); a new chat opens", keep.ChatId, ex.Message);
            }
        }
        return await open(request, ct).ConfigureAwait(false);
    }

    /// <summary>Per model, the terminal tabs Open every CLI as a chat found working or asking, turned once idle (M.ORCH-T4868).</summary>
    private static readonly ConditionalWeakTable<DashboardModel, HashSet<string>> waiting = new();

    internal static void Add(DashboardCommands commands, DashboardModel model)
    {
        commands.Handle<CliToChatCommand, string?>(CliToChatCommand.Name, (p, ct) => ConvertAsync(model, p.TabId, ct));
        commands.Handle<CliAllToChatCommand, string>(CliAllToChatCommand.Name, (_, ct) => ConvertAllAsync(model, ct));
    }

    /// <summary>Every local terminal CLI, one at a time, as <see cref="ConvertAsync"/> turns one: what turned, and how many stayed busy
    /// or couldn't (another provider, no live CLI found; the log says which).</summary>
    public static async Task<string> ConvertAllAsync(DashboardModel model, CancellationToken ct)
    {
        var terminals = model.Tabs.Slice().Logins.SelectMany(l => l.Tabs).Where(t => t.Node is null && t.Kind == TabKind.Terminal).ToList();
        int turned = 0, busy = 0, stayed = 0;
        foreach (var tab in terminals)
        {
            if (tab.Status != TabState.Idle) { busy++; WhenIdle(model, tab.Id); continue; }
            if (await ConvertAsync(model, tab.Id, ct).ConfigureAwait(false) is not null) turned++;
            else stayed++;
        }
        var said = terminals.Count == 0 ? "No terminal CLIs are open here." : $"{turned} of {terminals.Count} terminal CLI(s) are chats now."
            + (busy > 0 ? $" {busy} were working or asking: each turns into a chat as soon as it's idle." : "")
            + (stayed > 0 ? $" {stayed} stayed terminals (another provider, or no live Claude CLI found; the log says which)." : "");
        OrchestratorLog.For("Dashboard").Information("Open every CLI as a chat: {Said:l}", said);
        return said;
    }

    /// <summary>Per model, the terminal tabs <see cref="Sweep"/> already took up since the last link to ChatHost (M.ORCH-T4881).</summary>
    private static readonly ConditionalWeakTable<DashboardModel, HashSet<string>> swept = new();

    /// <summary>
    /// Keeps no terminal CLI on a page (M.ORCH-T4881, feature M.ORCH-T4879): from now on, while <paramref name="linked"/> says
    /// ChatHost is linked, every local terminal tab is turned into a chat as <see cref="ConvertAsync"/> turns one, at once when idle
    /// and else as soon as it's idle, checked whenever the tabs change. <see cref="Relinked"/> starts over after a new link, so a
    /// tab that couldn't turn while ChatHost was down is tried again. Another provider's terminal and a raw command line stay
    /// (logged once per link) until their own chat engines.
    /// </summary>
    public static void KeepAsChats(DashboardModel model, Func<bool> linked)
    {
        model.Tabs.Changed += () =>
        {
            if (linked()) Sweep(model);
        };
        if (linked()) Sweep(model);
    }

    /// <summary>ChatHost linked again: every terminal tab is tried afresh.</summary>
    public static void Relinked(DashboardModel model)
    {
        var seen = swept.GetValue(model, _ => new(StringComparer.OrdinalIgnoreCase));
        lock (seen) seen.Clear();
        Sweep(model);
    }

    private static void Sweep(DashboardModel model)
    {
        var seen = swept.GetValue(model, _ => new(StringComparer.OrdinalIgnoreCase));
        List<TabEntry> fresh;
        lock (seen)
            fresh = [.. model.Tabs.Slice().Logins.SelectMany(l => l.Tabs).Where(t => t.Node is null && t.Kind == TabKind.Terminal && seen.Add(t.Id))];
        foreach (var tab in fresh)
        {
            if (tab.Status != TabState.Idle)
            {
                WhenIdle(model, tab.Id);
                continue;
            }
            _ = Task.Run(async () =>
            {
                try { await ConvertAsync(model, tab.Id, CancellationToken.None).ConfigureAwait(false); }
                catch (Exception ex) when (ex is not OutOfMemoryException)
                {
                    OrchestratorLog.For("Dashboard").Warning("CLI to chat {Tab:l}: the automatic turn failed: {Error:l}", tab.Id, ex.Message);
                }
            });
        }
    }

    /// <summary>Turns tab <paramref name="tabId"/> into a chat the first time the tabs show it idle (M.ORCH-T4868); a tab that
    /// closes first is forgotten. One watcher per model, on <see cref="TabsModel.Changed"/>; the turn runs off that event, since
    /// it closes the tab and so changes the tabs again.</summary>
    private static void WhenIdle(DashboardModel model, string tabId)
    {
        var watched = true;
        var tabs = waiting.GetValue(model, _ => { watched = false; return new HashSet<string>(StringComparer.OrdinalIgnoreCase); });
        lock (tabs) tabs.Add(tabId);
        if (watched) return;
        model.Tabs.Changed += () =>
        {
            List<string> ready;
            lock (tabs)
            {
                if (tabs.Count == 0) return;
                ready = [];
                foreach (var id in tabs.ToList())
                {
                    var tab = model.Tabs.Get(id);
                    if (tab is null || tab.Kind != TabKind.Terminal) tabs.Remove(id);
                    else if (tab.Status == TabState.Idle) { tabs.Remove(id); ready.Add(id); }
                }
            }
            foreach (var id in ready)
                _ = Task.Run(async () =>
                {
                    try { await ConvertAsync(model, id, CancellationToken.None).ConfigureAwait(false); }
                    catch (Exception ex) when (ex is not OutOfMemoryException)
                    {
                        OrchestratorLog.For("Dashboard").Warning("CLI to chat {Tab:l}: turning it once idle failed: {Error:l}", id, ex.Message);
                    }
                });
        };
    }

    /// <summary>The chat id tab <paramref name="tabId"/> became; null, with why logged, for no such tab, another machine's, a chat
    /// already, one working or asking, no live Claude CLI found for it, or a close or open that failed.</summary>
    public static async Task<string?> ConvertAsync(DashboardModel model, string tabId, CancellationToken ct)
    {
        var log = OrchestratorLog.For("Dashboard");
        string? No(string why)
        {
            log.Warning("CLI to chat {Tab:l}: not turned: {Why:l}", tabId, why);
            return null;
        }
        if (!NewCli.TryChatOpener(model, out var open)) return No("this process has no link to ChatHost");
        if (model.Tabs.Get(tabId) is not { } tab) return No("no such tab");
        if (tab.Node is not null) return No($"it runs on {tab.Node}");
        if (tab.Kind != TabKind.Terminal) return No("it is a chat already");
        if (tab.Status != TabState.Idle) return No("it is working or waiting on a question; turn it when it is idle");
        if (TermSessions.Get(tabId) is not { HostPid: > 0 } running) return No("its session isn't running here");
        var move = AccountMove.Default(store: model.Store);
        var found = AccountMove.Find(move.Live(new HostSessionScanner(model.Aggregator.Options).Scan(), DateTime.UtcNow),
            running.HostPid.ToString(CultureInfo.InvariantCulture));
        if (found.Count != 1) return No(found.Count == 0 ? "no live Claude CLI runs in it" : $"{found.Count} Claude CLIs run in it");
        var cli = found[0];
        var cwd = string.IsNullOrWhiteSpace(cli.Cwd) ? running.Cwd : cli.Cwd;
        if (string.IsNullOrWhiteSpace(cwd)) return No("its folder isn't known");
        // An elevated terminal's chat runs elevated too (M.ORCH-T4886), so turning it never drops its rights.
        var elevated = TermPaneFile.Read(tabId)?.Elevated == true;
        var reuse = new ChatReuse(null, null, []);
        hosts.TryGetValue(model, out var host);
        if (host is not null && !string.IsNullOrWhiteSpace(cli.SessionId))
        {
            try { reuse = Plan(await host.List(ct).ConfigureAwait(false), cli.SessionId); }
            catch (Exception ex) when (ex is not OutOfMemoryException and not OperationCanceledException)
            {
                return No($"ChatHost's open chats couldn't be read ({ex.Message}), so none was closed or opened");
            }
            if (reuse.Live is { } live) return No($"chat {live.ChatId} ({live.Title}) runs the same Claude session; it is never closed");
        }
        // Closed first, so two Claude processes never write the one session.
        if (!TabActions.Close(model.Tabs, tabId)) return No("its terminal couldn't be closed");
        try
        {
            ChatOpenRequest request = new(cli.Account ?? "", cwd.Trim()) { Resume = cli.SessionId, Title = tab.Title, AgentId = running.AgentId, Elevated = elevated };
            var chatId = host is null
                ? await open(request, ct).ConfigureAwait(false)
                : await OpenOverAsync(host, open, request, reuse, ct).ConfigureAwait(false);
            log.Information("CLI to chat {Tab:l}: session reopened as chat {ChatId:l}", tabId, chatId);
            return chatId;
        }
        catch (Exception ex) when (ex is not OutOfMemoryException and not OperationCanceledException)
        {
            return No($"its terminal closed, but the chat didn't open ({ex.Message}); claude --resume {cli.SessionId} reopens it");
        }
    }
}
