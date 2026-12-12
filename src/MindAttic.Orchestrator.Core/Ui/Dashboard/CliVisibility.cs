using System.Collections.Concurrent;
using System.Diagnostics;
using MindAttic.Orchestrator.Sessions;
using MindAttic.Orchestrator.Term;

namespace MindAttic.Orchestrator.Ui.Dashboard;

/// <summary>Shows (<paramref name="Visible"/> true) or hides (false) CLI tab <paramref name="TabId"/>'s own window, or with none
/// only asks (M.ORCH-T4895); answers whether it is shown now.</summary>
public sealed record CliVisibleCommand(string TabId, bool? Visible = null)
{
    public const string Name = "cmd.cli.visible";
}

/// <summary>
/// A headless CLI made visible by hand (owner, 2026-12-12: "you can toggle visibility on or off if you want to see the cli";
/// M.ORCH-T4895): on opens the CLI itself in its own TermViewer window on its TermHost session (<see cref="FallbackViewers.OpenOwn"/>,
/// which holds the session's viewer slot), off closes the window this opened. The CLI runs on headless either way; the
/// bridge page stays. Only a TermHost CLI on this machine has one: a chat runs in ChatHost with no console to show.
/// </summary>
public static class CliVisibility
{
    /// <summary>The windows opened here, by session id.</summary>
    private static readonly ConcurrentDictionary<string, Process> Shown = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>How long a window shown here has to take its slot before it counts as shown anyway.</summary>
    private static readonly TimeSpan SlotWait = TimeSpan.FromSeconds(3);

    internal static void Add(DashboardCommands commands, DashboardModel model) =>
        commands.Handle<CliVisibleCommand, bool>(CliVisibleCommand.Name, p => Set(model, p.TabId, p.Visible));

    /// <summary>Sets tab <paramref name="tabId"/>'s window as <paramref name="visible"/> asks (null: leaves it); whether it is
    /// shown now. False, with why logged, for no such tab, another machine's, a chat, or no running session here.</summary>
    public static bool Set(DashboardModel model, string tabId, bool? visible)
    {
        var log = OrchestratorLog.For("Dashboard");
        bool No(string why)
        {
            if (visible == true) log.Warning("Show CLI {Tab:l}: not shown: {Why:l}", tabId, why);
            return false;
        }
        if (model.Tabs.Get(tabId) is not { } tab) return No("no such tab");
        if (tab.Node is not null) return No($"it runs on {tab.Node}, whose own UI shows it");
        if (tab.Kind != Tabs.TabKind.Terminal) return No("a chat runs in ChatHost, with no console to show");
        if (TermSessions.Get(tabId) is not { HostPid: > 0 } session) return No("its session isn't running here");
        switch (visible)
        {
            case true when !IsShown(tabId):
                if (FallbackViewers.OpenOwn(session) is not { } window) return No("no TermViewer could start; the log says why");
                Shown[tabId] = window;
                var until = DateTime.UtcNow + SlotWait;
                while (!TermViewerSlot.IsHeld(tabId) && !window.HasExited && DateTime.UtcNow < until) Thread.Sleep(50);
                log.Information("Show CLI {Tab:l}: its own window is open", tabId);
                return !window.HasExited;
            case false:
                Hide(tabId, log);
                return IsShown(tabId);
            default:
                return IsShown(tabId);
        }
    }

    private static bool IsShown(string tabId) =>
        TermViewerSlot.IsHeld(tabId) || (Shown.TryGetValue(tabId, out var window) && !Exited(window));

    private static void Hide(string tabId, Serilog.ILogger log)
    {
        if (!Shown.TryRemove(tabId, out var window)) return;
        using (window)
        {
            try
            {
                if (window.HasExited) return;
                // Asked to close first, as its own close button would; ended when it doesn't. The CLI's host is untouched.
                if (!window.CloseMainWindow() || !window.WaitForExit(2000)) window.Kill();
                log.Information("Show CLI {Tab:l}: its own window is closed; the CLI runs on headless", tabId);
            }
            catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
            {
                log.Warning(ex, "Show CLI {Tab:l}: its window couldn't be closed", tabId);
            }
        }
    }

    private static bool Exited(Process window)
    {
        try { return window.HasExited; }
        catch (InvalidOperationException) { return true; }
    }
}
