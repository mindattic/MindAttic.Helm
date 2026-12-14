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

    /// <summary>The per-user data that roams with the account (the store, logs, leases): <c>%APPDATA%\MindAttic\MindAttic.Helm</c>,
    /// <c>~/.config/MindAttic/MindAttic.Helm</c> elsewhere.</summary>
    public static string RoamingData => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "MindAttic", Product);

    /// <summary>This machine's per-user data (discovery files, caches, the session registry): <see cref="IPlatformPaths.DataFolder"/>,
    /// <c>%LOCALAPPDATA%\MindAttic\MindAttic.Helm</c>.</summary>
    public static string LocalData => PlatformPaths.Current.DataFolder;

    /// <summary>Data every account on this machine shares: <c>%ProgramData%\MindAttic\MindAttic.Helm</c>, under
    /// <see cref="IPlatformPaths.MachineDataFolder"/>.</summary>
    public static string MachineData => Path.Combine(PlatformPaths.Current.MachineDataFolder, Product);

    /// <summary>Each folder the Orchestrator kept its data in and the Helm folder it moves to (<see cref="HelmDataMigration"/>).
    /// <c>Stays</c> names the files, relative to the old folder, that are left where they are.</summary>
    public static IReadOnlyList<(string From, string To, Func<string, bool>? Stays)> LegacyFolders()
    {
        var roaming = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return
        [
            (Path.Combine(roaming, "MindAttic", Legacy), RoamingData, null),
            (Path.Combine(local, "MindAttic", Legacy), LocalData, null),
            // The Vault keeps the Orchestrator settings app's files here under its app id "Orchestrator"; they move with it.
            (Path.Combine(local, "MindAttic", "Orchestrator"), LocalData, VaultSettingsFile),
            (Path.Combine(local, "mindattic", "orchestrator"), LocalData, VaultSettingsFile),
            // The machine folder's member-terms holds only live hosts' registry files, in folders the gateway makes and ACLs per
            // account; it starts empty under MachineData, and nothing in it is carried over.
        ];
    }

    private static bool VaultSettingsFile(string relative) =>
        !relative.Contains(Path.DirectorySeparatorChar) && relative.StartsWith("settings.", StringComparison.OrdinalIgnoreCase);
}
