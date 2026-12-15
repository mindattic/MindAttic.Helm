namespace MindAttic.SideBar.Term;

/// <summary>
/// The Orchestrator's app exe names, without <c>.exe</c> (M.ORCH-T3635): the WPF dashboard is <see cref="Wpf"/>, a node not yet
/// upgraded still runs it as <see cref="LegacyWpf"/>, and the Electron dashboard and its hosts get their own names. Kept here,
/// in the assembly every other project references, so the Gateway reads the same names as Core.
/// </summary>
public static class AppExes
{
    /// <summary>The WPF dashboard (and its <c>--daemon</c> launches).</summary>
    public const string Wpf = "MindAttic.Orchestrator.Wpf";

    /// <summary>The WPF dashboard's name before M.ORCH-T3635: still recognised as a dashboard while a node is mid-upgrade.</summary>
    public const string LegacyWpf = "MindAttic.Orchestrator.Desktop";

    /// <summary>The Electron dashboard (epic M.ORCH-T3575).</summary>
    public const string Electron = MindAttic.SideBar.Platform.SideBarNames.Electron;

    /// <summary>The Electron dashboard's UI host.</summary>
    public const string UiHost = MindAttic.SideBar.Platform.SideBarNames.UiHost;

    /// <summary>The Electron dashboard's chat host.</summary>
    public const string ChatHost = MindAttic.SideBar.Platform.SideBarNames.ChatHost;

    /// <summary><paramref name="name"/> as this OS's executable file name: <c>.exe</c> on Windows only (M.ORCH-T3954).</summary>
    public static string FileName(string name) => MindAttic.SideBar.Platform.Paths.PlatformPaths.Current.ExeName(name);

    /// <summary>The WPF dashboard's process names, new and old, for a lookup by process name.</summary>
    public static readonly IReadOnlyList<string> WpfNames = [Wpf, LegacyWpf];

    /// <summary>Every dashboard's process names, WPF and Electron, new and old (M.ORCH-T5207).</summary>
    public static readonly IReadOnlyList<string> DashboardNames = [Wpf, LegacyWpf, Electron, MindAttic.SideBar.Platform.SideBarNames.LegacyElectron];

    /// <summary>Whether <paramref name="processName"/> (a process name, with or without <c>.exe</c>) is a dashboard: the WPF one under
    /// either name, or the Electron one under its SideBar or Orchestrator name.</summary>
    public static bool IsDashboardProcess(string processName)
    {
        var name = processName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? processName[..^4] : processName;
        return name.Equals(Wpf, StringComparison.OrdinalIgnoreCase)
            || name.Equals(LegacyWpf, StringComparison.OrdinalIgnoreCase)
            || name.Equals(Electron, StringComparison.OrdinalIgnoreCase)
            || name.Equals(MindAttic.SideBar.Platform.SideBarNames.LegacyElectron, StringComparison.OrdinalIgnoreCase);
    }
}
