using MindAttic.Helm.Platform.Paths;

namespace MindAttic.Helm.Platform;

/// <summary>
/// The product's names in one place (M.ORCH-T4935): <see cref="Product"/>, the name the Orchestrator had (<see cref="Legacy"/>),
/// and the folders Helm keeps its data in. Everything that builds one of these names or folders takes it from here.
/// </summary>
public static class HelmNames
{
    /// <summary>The product's name, and its data folders' name.</summary>
    public const string Product = "MindAttic.Helm";

    /// <summary>The name the Orchestrator ran under before the rename (M.ORCH-T4930).</summary>
    public const string Legacy = "MindAttic.Orchestrator";

    /// <summary>The Orchestrator's short data folder's name, <c>MindAttic\Orchestrator</c> (<see cref="IPlatformPaths.LegacyDataFolder"/>),
    /// and the app name its UiHost wrote its discovery file under.</summary>
    public const string LegacyShort = "Orchestrator";

    /// <summary>The executables' names, without <c>.exe</c> (M.ORCH-T4938). Each has a <c>Legacy…</c> twin, the name the Orchestrator's
    /// build runs under: a node not yet upgraded still runs it, so a lookup of a running process takes both (<see cref="Both"/>).</summary>
    public const string Daemon = Product + ".Daemon", LegacyDaemon = Legacy + ".Daemon";
    public const string Gateway = Product + ".Gateway", LegacyGateway = Legacy + ".Gateway";
    public const string Rendezvous = Product + ".Rendezvous", LegacyRendezvous = Legacy + ".Rendezvous";
    public const string TermHost = Product + ".TermHost", LegacyTermHost = Legacy + ".TermHost";
    public const string UiHost = Product + ".UiHost", LegacyUiHost = Legacy + ".UiHost";
    public const string ChatHost = Product + ".ChatHost", LegacyChatHost = Legacy + ".ChatHost";
    public const string Electron = Product + ".Electron", LegacyElectron = Legacy + ".Electron";

    /// <summary>The CLI's command, and the one it had: the install puts a copy named <see cref="LegacyCli"/> beside it, so the
    /// hooks, scripts and other repos that run <c>orchestrator</c> keep working.</summary>
    public const string Cli = "helm", LegacyCli = "orchestrator";

    /// <summary>The status bus's pipe for Windows user <paramref name="userName"/> (M.ORCH-T4943): the daemon's stream,
    /// <c>mindattic-helm-status-&lt;user&gt;</c>, or with <paramref name="inbox"/> its inbox, <c>mindattic-helm-status-in-&lt;user&gt;</c>,
    /// every character of the user name that isn't a letter or digit a dash. <paramref name="legacy"/> gives the Orchestrator's
    /// name, <c>mindattic-orchestrator-status-…</c>: the daemon serves it too while Tickets.Desktop, the shared statusline and
    /// TermHosts started before the rename still use it, and a client here falls back to it while the daemon is the old build.</summary>
    public static string StatusPipe(string userName, bool inbox = false, bool legacy = false) =>
        (legacy ? "mindattic-orchestrator-status-" : "mindattic-helm-status-") + (inbox ? "in-" : "")
        + new string([.. userName.Select(c => char.IsLetterOrDigit(c) ? c : '-')]);

    /// <summary>The installed app's display name: the Electron window's productName, the shortcuts', the firewall rule's.</summary>
    public const string DisplayName = "MindAttic Helm", LegacyDisplayName = "MindAttic Orchestrator";

    /// <summary>The Helm name of a part and its Orchestrator name (<c>MindAttic.Helm.TermHost</c>, <c>MindAttic.Orchestrator.TermHost</c>),
    /// with <paramref name="suffix"/> (say <c>.exe</c>) appended: what a lookup of a running process by name matches.</summary>
    public static IReadOnlyList<string> Both(string name, string suffix = "") =>
        name.StartsWith(Product + ".", StringComparison.OrdinalIgnoreCase)
            ? [name + suffix, Legacy + name[Product.Length..] + suffix]
            : [name + suffix];

    /// <summary>Whether <paramref name="processName"/> (with or without <c>.exe</c>) is one of this product's processes, under either name.</summary>
    public static bool IsOurs(string processName) =>
        processName.StartsWith(Product + ".", StringComparison.OrdinalIgnoreCase) || processName.StartsWith(Legacy + ".", StringComparison.OrdinalIgnoreCase)
        || processName.Equals(Legacy + ".exe", StringComparison.OrdinalIgnoreCase) || processName.Equals(Legacy, StringComparison.OrdinalIgnoreCase);

    // M.ORCH-T4948: Helm runs side by side with a live Orchestrator and shares its data until the deliberate switch moves it
    // (HelmDataMigration.RunOnce, which leaves its marker in HelmLocalData). Until that marker exists every folder below is the
    // Orchestrator's own; after, each is Helm's, and the Orchestrator's two local folders are one.

    /// <summary>Whether the Orchestrator's data has moved to Helm's folders: <see cref="HelmDataMigration"/>'s marker is in
    /// <see cref="HelmLocalData"/>.</summary>
    public static bool Migrated => MigratedOn(PlatformPaths.Current);

    /// <summary><see cref="Migrated"/> for <paramref name="paths"/>.</summary>
    public static bool MigratedOn(IPlatformPaths paths) => File.Exists(Path.Combine(paths.HelmDataFolder, HelmDataMigration.MarkerName));

    /// <summary>Helm's roaming folder, <c>%APPDATA%\MindAttic\MindAttic.Helm</c>; the Orchestrator's, <c>…\MindAttic.Orchestrator</c>.</summary>
    public static string HelmRoamingData => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "MindAttic", Product);
    public static string LegacyRoamingData => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "MindAttic", Legacy);

    /// <summary>Helm's local folder, <see cref="IPlatformPaths.HelmDataFolder"/>, where both <see cref="LocalData"/> and
    /// <see cref="LocalShortData"/> are once migrated.</summary>
    public static string HelmLocalData => PlatformPaths.Current.HelmDataFolder;

    /// <summary>Helm's machine-wide folder, <c>%ProgramData%\MindAttic\MindAttic.Helm</c>; the Orchestrator's, <c>…\MindAttic.Orchestrator</c>.</summary>
    public static string HelmMachineData => Path.Combine(PlatformPaths.Current.MachineDataFolder, Product);
    public static string LegacyMachineData => Path.Combine(PlatformPaths.Current.MachineDataFolder, Legacy);

    /// <summary>The per-user data that roams with the account (the store, logs, leases): <see cref="LegacyRoamingData"/> until
    /// <see cref="Migrated"/>, then <see cref="HelmRoamingData"/>.</summary>
    public static string RoamingData => Migrated ? HelmRoamingData : LegacyRoamingData;

    /// <summary>This machine's per-user data that the Orchestrator kept in <c>%LOCALAPPDATA%\MindAttic\MindAttic.Orchestrator</c>
    /// (the gateway, the session registry, logs, caches, the roster, prompt images): <see cref="IPlatformPaths.LocalFolder"/>.</summary>
    public static string LocalData => PlatformPaths.Current.LocalFolder;

    /// <summary>This machine's per-user data that the Orchestrator kept in <c>%LOCALAPPDATA%\MindAttic\Orchestrator</c> (UiHost's and
    /// ChatHost's discovery files, chats, the mesh keys, memory-simulate.txt): <see cref="IPlatformPaths.DataFolder"/>.</summary>
    public static string LocalShortData => PlatformPaths.Current.DataFolder;

    /// <summary>Data every account on this machine shares: <see cref="LegacyMachineData"/> until <see cref="Migrated"/>, then
    /// <see cref="HelmMachineData"/>.</summary>
    public static string MachineData => Migrated ? HelmMachineData : LegacyMachineData;

    /// <summary>Each folder the Orchestrator kept its data in and the Helm folder it moves to (<see cref="HelmDataMigration"/>).
    /// <c>Stays</c> names the files, relative to the old folder, that are left where they are.</summary>
    public static IReadOnlyList<(string From, string To, Func<string, bool>? Stays)> LegacyFolders()
    {
        var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return
        [
            (Path.Combine(roaming, "MindAttic", Legacy), HelmRoamingData, null),
            (Path.Combine(local, "MindAttic", Legacy), HelmLocalData, null),
            // The Vault keeps the Orchestrator settings app's files here under its app id "Orchestrator"; they move with it.
            (Path.Combine(local, "MindAttic", LegacyShort), HelmLocalData, VaultSettingsFile),
            (Path.Combine(local, "mindattic", "orchestrator"), HelmLocalData, VaultSettingsFile),
            // The machine folder's member-terms holds only live hosts' registry files, in folders the gateway makes and ACLs per
            // account; it starts empty under MachineData, and nothing in it is carried over.
        ];
    }

    private static bool VaultSettingsFile(string relative) =>
        !relative.Contains(Path.DirectorySeparatorChar) && relative.StartsWith("settings.", StringComparison.OrdinalIgnoreCase);
}
