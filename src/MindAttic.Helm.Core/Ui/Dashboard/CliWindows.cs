using System.Diagnostics;
using System.Runtime.InteropServices;
using MindAttic.Helm.Sessions;
using MindAttic.Helm.Term;
using MindAttic.Helm.Ui.Dashboard.Tabs;

namespace MindAttic.Helm.Ui.Dashboard;

/// <summary>Brings CLI tab <paramref name="TabId"/>'s own window forward, opening it when none is (M.ORCH-T4983); whether it is
/// shown now.</summary>
public sealed record CliFocusCommand(string TabId)
{
    public const string Name = "cmd.cli.focus";
}

/// <summary>
/// A CLI's own window as the sidebar and tabs see it (M.ORCH-T4983): <c>cmd.cli.focus</c> brings it forward, opening it
/// (<see cref="CliVisibility.Set"/>) when none is, and every terminal tab of this machine carries whether its window is shown
/// and that window's process id (<see cref="TabEntry.WindowShown"/>, <see cref="TabEntry.WindowPid"/>), laid over each tabs
/// pass (<see cref="Laid"/>) and set at once when focus opens one. A TermViewer window is raised itself; a tab in its login's
/// Windows Terminal window (M.ORCH-T4981) raises that window, by the tab's title when it is the one in front, else by sending
/// the login's window a command, which summons it.
/// </summary>
public static partial class CliWindows
{
    internal static void Add(DashboardCommands commands, DashboardModel model)
    {
        commands.Declare<CliFocusCommand, bool>(CliFocusCommand.Name, "a sidebar CLI's click: its own window comes forward (M.ORCH-T4983)",
            p => string.IsNullOrWhiteSpace(p.TabId) ? ["A tab is needed."] : []);
        commands.Handle<CliFocusCommand, bool>(CliFocusCommand.Name, p => Focus(model, p.TabId));
    }

    /// <summary><paramref name="login"/>'s tabs with each terminal CLI of this machine's window state as of now.</summary>
    public static LoginTabs Laid(LoginTabs login) =>
        login with { Tabs = [.. login.Tabs.Select(Laid)] };

    private static TabEntry Laid(TabEntry tab)
    {
        if (tab.Kind != TabKind.Terminal || tab.Node is not null) return tab;
        var (shown, pid) = StateOf(tab.Id);
        return tab with { WindowShown = shown, WindowPid = pid };
    }

    /// <summary>Whether tab <paramref name="tabId"/>'s own window is shown, and its process id when it was opened here.</summary>
    public static (bool Shown, int? Pid) StateOf(string tabId)
    {
        var (shown, window) = CliVisibility.WindowOf(tabId);
        int? pid = null;
        try { pid = window?.Id; }
        catch (InvalidOperationException) { }
        return (shown, shown ? pid : null);
    }

    /// <summary>Brings tab <paramref name="tabId"/>'s window forward, opening it first when none is shown; whether it is shown
    /// now. False, with why logged, for a tab that has none here (another machine's, a chat, no running session).</summary>
    public static bool Focus(DashboardModel model, string tabId)
    {
        var log = OrchestratorLog.For("Dashboard");
        var opened = false;
        if (!CliVisibility.WindowOf(tabId).Shown)
        {
            if (!CliVisibility.Set(model, tabId, true)) return Publish(model, tabId);
            opened = true;
        }
        var (_, window) = CliVisibility.WindowOf(tabId);
        var raised = Raise(tabId, window);
        log.Information("Focus CLI {Tab:l}: {What:l}", tabId,
            opened ? "its own window opened" : raised ? "its own window came forward" : "its window is shown but couldn't be brought forward");
        return Publish(model, tabId);
    }

    /// <summary>Sets tab <paramref name="tabId"/>'s window state in the tabs slice now, not at the next pass; whether it's shown.</summary>
    private static bool Publish(DashboardModel model, string tabId)
    {
        var (shown, pid) = StateOf(tabId);
        model.Tabs.SetWindow(tabId, shown, pid);
        return shown;
    }

    private static bool Raise(string tabId, Process? window)
    {
        if (!OperatingSystem.IsWindows()) return false;
        try
        {
            if (window is not null)
            {
                window.Refresh();
                if (!window.HasExited && window.MainWindowHandle != IntPtr.Zero) return Forward(window.MainWindowHandle);
            }
            // No window of its own: the CLI's attach runs as a tab of its login's Windows Terminal window.
            if (TermSessions.Get(tabId) is not { } session) return false;
            var look = LoginLook.ForConfigDir(string.IsNullOrWhiteSpace(session.ConfigDir) ? null : session.ConfigDir);
            if (TerminalWindowTitled(FallbackViewers.TabTitle(look, session)) is { } front && Forward(front)) return true;
            if (FallbackViewers.WindowsTerminalExe() is not { } wt) return false;
            // A command sent to the login's named window summons it; focus-pane on its only pane changes nothing else.
            var psi = new ProcessStartInfo(wt) { UseShellExecute = false, CreateNoWindow = true };
            foreach (var a in new[] { "-w", look.Window, "focus-pane", "--target", "0" }) psi.ArgumentList.Add(a);
            using var started = Process.Start(psi);
            return started is not null;
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or IOException)
        {
            OrchestratorLog.For("Dashboard").Warning(ex, "Focus CLI {Tab:l}: its window couldn't be brought forward", tabId);
            return false;
        }
    }

    /// <summary>The Windows Terminal window whose title (its tab in front) is <paramref name="title"/>, else none.</summary>
    private static IntPtr TerminalWindowTitled(string title)
    {
        var hwnd = FindWindowExW(IntPtr.Zero, IntPtr.Zero, "CASCADIA_HOSTING_WINDOW_CLASS", title);
        return hwnd != IntPtr.Zero && IsWindowVisible(hwnd) ? hwnd : IntPtr.Zero;
    }

    /// <summary>Restores <paramref name="hwnd"/> when it is minimised and puts it in front.</summary>
    private static bool Forward(IntPtr hwnd)
    {
        if (IsIconic(hwnd)) ShowWindow(hwnd, 9 /* SW_RESTORE */);
        return SetForegroundWindow(hwnd);
    }

    [LibraryImport("user32.dll", EntryPoint = "FindWindowExW", StringMarshalling = StringMarshalling.Utf16)]
    private static partial IntPtr FindWindowExW(IntPtr parent, IntPtr after, string className, string title);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsWindowVisible(IntPtr hwnd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool IsIconic(IntPtr hwnd);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool ShowWindow(IntPtr hwnd, int command);

    [LibraryImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool SetForegroundWindow(IntPtr hwnd);
}
