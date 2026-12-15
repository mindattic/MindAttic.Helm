using System.Diagnostics;
using MindAttic.SideBar.Term;
using MindAttic.SideBar.Ui.Dashboard.Tabs;

namespace MindAttic.SideBar.Ui.Dashboard;

/// <summary>
/// A CLI and its tree node live and end together (M.ORCH-T5255), each told by an event, never a poll:
/// <list type="bullet">
/// <item>The CLI ends (its <c>/exit</c>, a crash, Stop from anywhere): TermHost deletes the session's record as it goes; the record
/// watcher (<see cref="CliTitles"/>) hears it, and the node goes at once.</item>
/// <item>The CLI's own window is closed by its close button: the window's <c>attach</c> process (its PID, held since SideBar opened
/// it) raises its exit; with the CLI's host still running, that close means "close this CLI", so the CLI is stopped as the
/// node's × stops it and the node goes. A window SideBar closes itself (Show CLI off) is let go first and never counts.</item>
/// <item>The node's × stops the CLI through the engine; its window's attach then exits clean and Windows Terminal closes the
/// tab (M.ORCH-T5116).</item>
/// </list>
/// </summary>
public static class CliLifetimes
{
    /// <summary>How long after a record's deletion it must still be gone: a rewrite replaces it, a stop leaves it gone.</summary>
    private static readonly TimeSpan Settle = TimeSpan.FromMilliseconds(300);

    /// <summary>The CLI's session ended (its record was deleted): once it's still gone after <see cref="Settle"/>, the node goes.</summary>
    internal static void RecordDeleted(DashboardModel model, string id, Func<string, TermSessionRecord?>? session = null)
    {
        _ = Task.Delay(Settle).ContinueWith(_ => Ended(model, id, session), TaskScheduler.Default);
    }

    /// <summary>Removes tab <paramref name="id"/>'s node when its session is gone; whether it did.</summary>
    internal static bool Ended(DashboardModel model, string id, Func<string, TermSessionRecord?>? session = null)
    {
        if ((session ?? (s => TermSessions.Get(s)))(id) is not null) return false;
        if (model.Tabs.Get(id) is not { Kind: TabKind.Terminal, Node: null }) return false;
        OrchestratorLog.For("Dashboard").Information("CLI {Tab:l} ended; its node goes", id);
        return model.Tabs.Close(id);
    }

    /// <summary>Hears window <paramref name="window"/> (tab <paramref name="tabId"/>'s <c>attach</c>) exit; <paramref name="stillOurs"/>
    /// says whether SideBar still counts it as that tab's window, false once SideBar closed it itself.</summary>
    internal static void WatchWindow(DashboardModel model, string tabId, Process window, Func<Process, bool> stillOurs)
    {
        try
        {
            window.EnableRaisingEvents = true;
            window.Exited += (_, _) => _ = Task.Run(() => WindowClosed(model, tabId, stillOurs(window)));
            // Exited before the handler was added: it doesn't fire then.
            if (window.HasExited) _ = Task.Run(() => WindowClosed(model, tabId, stillOurs(window)));
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            OrchestratorLog.For("Dashboard").Warning("CLI {Tab:l}: its window's exit can't be heard ({Why:l})", tabId, ex.Message);
        }
    }

    /// <summary>
    /// Tab <paramref name="tabId"/>'s window closed. One SideBar closed itself (<paramref name="ours"/> false) is nothing more. Else:
    /// a CLI whose host still runs was closed by its window's close button, so it is stopped and its node goes; one whose host is
    /// gone ended first (the window followed it), so only the node goes. What it came to.
    /// </summary>
    internal static WindowCloseOutcome WindowClosed(DashboardModel model, string tabId, bool ours,
        Func<string, TermSessionRecord?>? session = null, Func<int, bool>? hostAlive = null, Func<string, bool>? stop = null)
    {
        if (!ours) return WindowCloseOutcome.SideBarClosedIt;
        if (model.Tabs.Get(tabId) is not { Kind: TabKind.Terminal, Node: null }) return WindowCloseOutcome.NoNode;
        var record = (session ?? (s => TermSessions.Get(s)))(tabId);
        var log = OrchestratorLog.For("Dashboard");
        if (record is { HostPid: > 0 } live && (hostAlive ?? HostAlive)(live.HostPid))
        {
            log.Information("CLI {Tab:l}: its window was closed, so the CLI is closed too", tabId);
            return (stop ?? (id => TabActions.Close(model.Tabs, id)))(tabId) ? WindowCloseOutcome.Stopped : WindowCloseOutcome.StopFailed;
        }
        return model.Tabs.Close(tabId) ? WindowCloseOutcome.NodeRemoved : WindowCloseOutcome.NoNode;
    }

    private static bool HostAlive(int pid)
    {
        try
        {
            using var host = Process.GetProcessById(pid);
            return !host.HasExited;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception)
        {
            return false;
        }
    }
}

/// <summary>What a CLI window's close came to (M.ORCH-T5255).</summary>
public enum WindowCloseOutcome
{
    /// <summary>SideBar closed it (Show CLI off): the CLI runs on headless.</summary>
    SideBarClosedIt,
    /// <summary>No node of this machine's to change.</summary>
    NoNode,
    /// <summary>The CLI was running: it was stopped and its node went.</summary>
    Stopped,
    /// <summary>The CLI was running but couldn't be stopped; its node stays.</summary>
    StopFailed,
    /// <summary>The CLI had already ended: its node went.</summary>
    NodeRemoved,
}
