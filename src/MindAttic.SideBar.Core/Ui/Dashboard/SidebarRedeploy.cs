using MindAttic.SideBar.Platform;
using MindAttic.SideBar.Term;

namespace MindAttic.SideBar.Ui.Dashboard;

/// <summary>The version label's Redeploy (M.ORCH-T5300): no parameters.</summary>
public sealed record RedeploySidebarCommand
{
    public const string CommandName = "cmd.sidebar.redeploy";
}

/// <summary>
/// The version label's Redeploy (M.ORCH-T5300): puts the newest build in place by running the repo's <c>run.ps1 -Redeploy
/// -RunRelease</c>, the same deploy as <c>/release</c>, in a window of its own so its progress (and a refusal while a CLI works)
/// shows. Started outside UiHost's job (<see cref="Breakaway"/>), since the deploy restarts UiHost and this window.
/// </summary>
public static class SidebarRedeploy
{
    internal static void Add(DashboardCommands commands)
    {
        commands.Declare<RedeploySidebarCommand, string?>(RedeploySidebarCommand.CommandName, "the version label's Redeploy (M.ORCH-T5300)");
        commands.Handle<RedeploySidebarCommand, string?>(RedeploySidebarCommand.CommandName, (_, _) => Task.FromResult(Start()));
    }

    /// <summary>The deploy's command line for the checkout at <paramref name="checkout"/>.</summary>
    internal static string CommandLine(string checkout) =>
        Breakaway.CommandLine("powershell.exe",
            ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", Path.Combine(checkout, "run.ps1"), "-Redeploy", "-RunRelease"]);

    private static string? Start()
    {
        var checkout = SideBarNames.RepoCheckout(OrchestratorOptions.Load().WorkspaceRoot);
        if (!File.Exists(Path.Combine(checkout, "run.ps1"))) return $"No run.ps1 in {checkout}.";
        try
        {
            var started = Breakaway.Start(CommandLine(checkout), checkout);
            OrchestratorLog.For("Dashboard").Information("Redeploy started from {Checkout} (pid {Pid})", checkout, started.Pid);
            return null;
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or IOException)
        {
            return $"The deploy didn't start: {ex.Message}";
        }
    }
}
