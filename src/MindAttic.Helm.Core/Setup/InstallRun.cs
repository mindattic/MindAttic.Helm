using MindAttic.Helm.Sessions;
using MindAttic.Helm.Settings;

namespace MindAttic.Helm.Setup;

/// <summary>
/// An install run with no dashboard (M.ORCH-T4904, owner 2026-12-12: "dont keep the whole dashboard to install just the daemon"):
/// what the WPF dashboard's <c>--install</c> did, run by the headless daemon exe (<c>MindAttic.Helm.Daemon.exe --install</c>).
/// It refuses while a Claude CLI works (<c>--ignore-busy</c> skips that), installs the daemon exe (<see cref="Installer.InstallDaemon"/>,
/// <c>--force</c> over a newer one), then sets this machine up from the installed copy: the daemon restarted, its logon start, the
/// CLI hooks and each login's settings, or on a client of a host only the client's jobs. Nothing is asked: a missing workspace is
/// logged for the frontend's first run to set. Shortcuts are left to the frontends' install (M.ORCH-T4906).
/// </summary>
public static class InstallRun
{
    public const string Arg = "--install";

    /// <summary>Opens the installed Electron app and exits (M.ORCH-T4905): what the deploy's Run starts, since its launcher only
    /// starts the app's own exe, which is now this daemon.</summary>
    public const string OpenUiArg = "--open-ui";

    /// <summary>Whether <paramref name="args"/> ask to open the UI.</summary>
    public static bool WantsUi(IEnumerable<string> args) => args.Contains(OpenUiArg, StringComparer.OrdinalIgnoreCase);

    /// <summary>The installed Electron app: Electron\ in the install folder.</summary>
    public static string ElectronExe(Installer? installer = null) =>
        Path.Combine((installer ?? new Installer()).InstallDir, "Electron", Term.AppExes.FileName(Term.AppExes.Electron));

    /// <summary>Starts the installed Electron app outside this process's job; 0, or 1 when it isn't installed or won't start.</summary>
    public static int OpenUi()
    {
        var exe = ElectronExe();
        if (!File.Exists(exe))
        {
            Console.Error.WriteLine($"No Electron app at {exe}: redeploy (run.ps1 -Redeploy) installs it.");
            return 1;
        }
        try
        {
            Term.Breakaway.Start(new System.Diagnostics.ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe)! });
            return 0;
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException or IOException)
        {
            Console.Error.WriteLine($"The Electron app didn't start: {ex.Message}");
            return 1;
        }
    }

    /// <summary>The exit code for a refusal because a Claude CLI is still working (M.ORCH-T873); run.ps1 reads it.</summary>
    public const int BusyRefusedExit = 3;

    /// <summary>Whether <paramref name="args"/> ask for an install run.</summary>
    public static bool Wanted(IEnumerable<string> args) => args.Contains(Arg, StringComparer.OrdinalIgnoreCase);

    /// <summary>Runs the install from <paramref name="self"/>, the running daemon exe; the process's exit code.</summary>
    public static int Run(string self, IReadOnlyCollection<string> args)
    {
        var log = OrchestratorLog.For("Installer");
        bool Has(string flag) => args.Contains(flag, StringComparer.OrdinalIgnoreCase);
        var installer = new Installer();
        if (!Installer.SamePath(self, installer.InstalledDaemonExe) && !Has("--ignore-busy"))
        {
            var busy = BusyClis.Scan();
            if (!busy.AllIdle)
            {
                var lines = BusyClis.Describe(busy);
                log.Warning("Install refused: {Count} Claude CLI(s) still working or unknown: {Clis:l}", lines.Count, string.Join(" | ", lines));
                Console.Error.WriteLine("Install refused: these Claude CLIs are still working (or their state can't be read); --ignore-busy installs anyway.");
                foreach (var line in lines) Console.Error.WriteLine("  " + line);
                return BusyRefusedExit;
            }
        }
        try
        {
            installer.InstallDaemon(self, force: Has("--force"));
            log.Information("Installed {Exe:l}", installer.InstalledDaemonExe);
            Console.WriteLine($"Installed {installer.InstalledDaemonExe}");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            log.Error(ex, "Install failed");
            Console.Error.WriteLine($"Install failed: {ex.Message}");
            // The old daemon runs again, or pacing and the hooks' holds stay off until the next logon (M.ORCH-T353).
            try { if (!Installer.DaemonRunning() && File.Exists(installer.InstalledDaemonExe)) installer.EnsureDaemon(installer.InstalledDaemonExe); }
            catch (InvalidOperationException startEx) { log.Warning(startEx, "Restarting the old daemon after a failed install failed; contained"); }
            return 1;
        }
        try { if (Installer.RetireOrchestrator() is { } retired) { log.Information("Install: {Did:l}", retired); Console.WriteLine($"Install: {retired}"); } }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException) { log.Warning(ex, "Retiring the Orchestrator's install failed; contained"); }
        var root = OrchestratorOptions.Load(new JsonStore()).WorkspaceRoot;
        if (WorkspaceBootstrap.IsEmpty(root))
            log.Warning("No workspace at {Root:l} yet: a frontend's first run sets one; the daemon runs meanwhile", root);
        foreach (var did in Setup(installer, installer.InstalledDaemonExe, log))
        {
            log.Information("Setup: {Did:l}", did);
            Console.WriteLine($"Setup: {did}");
        }
        return 0;
    }

    /// <summary>What the dashboard's RepairSetup did, from the installed daemon exe <paramref name="exe"/>: each step that changed
    /// something, said. A step that fails is logged and the rest still run.</summary>
    public static IEnumerable<string> Setup(Installer installer, string exe, Serilog.ILogger log)
    {
        var did = new List<string>();
        void Step(Func<string?> step)
        {
            try { if (step() is { } done) did.Add(done); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidOperationException
                or System.Runtime.InteropServices.COMException)
            {
                log.Error(ex, "A setup step failed; the rest still run");
            }
        }
        var store = new JsonStore();
        // A client paces nothing and runs no daemon (M.ORCH-T1473): only its jobs.
        if (!MachineTopology.Current.InstallsPaceHooks)
        {
            Step(() => Scheduling.BranchQueue.EnsureJob(store, store.LoadSettings(), OrchestratorOptions.Load(store).WorkspaceRoot));
            Step(() => AgentGateRemoval.Remove());
            return did;
        }
        var gate = store.LoadSettings();
        AgentGate.Tunables = AgentGate.GateTunables.From(gate);
        Step(() => installer.EnsureDaemon(exe));
        Step(() => Installer.EnsureLogonStart(exe));
        Step(() => AgentGate.Ensure(contextPercent: gate.ContextCyclePercent, keepGoing: gate.KeepGoing, transcriptKeepDays: gate.TranscriptKeepDays));
        Step(() => AgentGate.EnsureOtherProviders());
        Step(() => new AccountDirs().RefreshSettings());
        return did;
    }
}
