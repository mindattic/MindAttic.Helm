using System.Reflection;

namespace MindAttic.SideBar.Sessions;

/// <summary>
/// Only the daemon starts a CLI (M.ORCH-T5047, docs/SERVICES.md section 1a): <see cref="TermLauncher"/> calls <see cref="Check"/>
/// before it starts any TermHost, which refuses inside a process that must ask the daemon instead (UiHost and the Gateway, whose
/// starts go through the Engine API's engine.cli.start). <c>tools\check-cli-starters.ps1</c>, run by run.ps1, is the same rule at
/// build time.
/// </summary>
public static class CliStarters
{
    /// <summary>The processes that never start a CLI themselves, by entry assembly name.</summary>
    public static readonly IReadOnlyList<string> Refused =
        [Platform.SideBarNames.UiHost, Platform.SideBarNames.Gateway];

    /// <summary>This process's entry assembly; null when there's none (a test host's is checked as its own name).</summary>
    internal static string? Process { get; set; } = Assembly.GetEntryAssembly()?.GetName().Name;

    /// <summary>Throws <see cref="InvalidOperationException"/> when this process may not start a CLI.</summary>
    public static void Check()
    {
        if (Process is { } name && Refused.Contains(name, StringComparer.OrdinalIgnoreCase))
            throw new InvalidOperationException($"{name} doesn't start CLIs: only the daemon does; ask it through engine.cli.start.");
    }
}
