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
