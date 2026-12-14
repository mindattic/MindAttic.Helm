namespace MindAttic.Helm.Platform.Paths;

/// <summary>
/// Where things live on this OS (M.ORCH-T3954; docs/electron/cross-platform.md, section Plan): the Orchestrator's per-user data
/// folder, the machine-wide data folder, the setup's default workspace and temp folders, and executable file names. Windows keeps
/// the paths it has always used, so an existing install keeps working.
/// </summary>
public interface IPlatformPaths
{
    /// <summary>The OS these paths are for.</summary>
    OsKind Os { get; }

    /// <summary>Helm's own per-user data folder, which both of the Orchestrator's collapse into at the switch (M.ORCH-T4948):
    /// <c>%LOCALAPPDATA%\MindAttic\MindAttic.Helm</c>, <c>~/Library/Application Support/MindAttic/MindAttic.Helm</c>,
    /// <c>$XDG_DATA_HOME/MindAttic/MindAttic.Helm</c>. <see cref="HelmDataMigration"/>'s marker is here.</summary>
    string HelmDataFolder { get; }

    /// <summary>The Orchestrator's short per-user data folder (discovery files, ChatHost's, the mesh keys, the pipes and locks):
    /// <c>%LOCALAPPDATA%\MindAttic\Orchestrator</c>, <c>~/Library/Application Support/MindAttic/Orchestrator</c>,
    /// <c>$XDG_DATA_HOME/mindattic/orchestrator</c>.</summary>
    string LegacyDataFolder { get; }

    /// <summary>The Orchestrator's other per-user data folder, under .NET's LocalApplicationData (the gateway, the session
    /// registry, logs, caches): <c>%LOCALAPPDATA%\MindAttic\MindAttic.Orchestrator</c>.</summary>
    string LegacyLocalFolder { get; }

    /// <summary><see cref="LegacyDataFolder"/> until the Orchestrator's data has moved to Helm's (M.ORCH-T4948), so Helm and a
    /// running Orchestrator share it; <see cref="HelmDataFolder"/> after.</summary>
    string DataFolder { get; }

    /// <summary><see cref="LegacyLocalFolder"/> until the Orchestrator's data has moved to Helm's (M.ORCH-T4948);
    /// <see cref="HelmDataFolder"/> after.</summary>
    string LocalFolder { get; }

    /// <summary>Data every account on this machine shares: <c>%ProgramData%\MindAttic</c>,
    /// <c>/Library/Application Support/MindAttic</c>, <c>/var/lib/mindattic</c>.</summary>
    string MachineDataFolder { get; }

    /// <summary>The workspace when setup chose none: <c>C:\MindAttic\Projects</c>, else <c>~/MindAttic/Projects</c>.</summary>
    string DefaultWorkspace { get; }

    /// <summary>The temp, release and cache parent when setup chose none: <c>C:\MindAttic\</c>, else <c>~/MindAttic</c>.</summary>
    string DefaultTempFolder { get; }

    /// <summary><paramref name="name"/> as an executable's file name: with <c>.exe</c> on Windows, as is elsewhere.</summary>
    string ExeName(string name);
}

/// <summary>What the paths are built from (a seam for tests): the home folder, environment variables and the folders .NET gives
/// for <see cref="Environment.SpecialFolder"/>.</summary>
public sealed record PathEnvironment(string Home, Func<string, string?> Variable, Func<Environment.SpecialFolder, string> Folder)
{
    /// <summary>This process's environment.</summary>
    public static PathEnvironment Current { get; } = new(
        Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
        Environment.GetEnvironmentVariable,
        Environment.GetFolderPath);
}

/// <summary>Windows: the paths the Orchestrator has always used.</summary>
public sealed class WindowsPaths(PathEnvironment env) : IPlatformPaths
{
    public OsKind Os => OsKind.Windows;
    public string HelmDataFolder => System.IO.Path.Combine(env.Folder(Environment.SpecialFolder.LocalApplicationData), "MindAttic", HelmNames.Product);
    public string LegacyDataFolder => System.IO.Path.Combine(env.Folder(Environment.SpecialFolder.LocalApplicationData), "MindAttic", HelmNames.LegacyShort);
    public string LegacyLocalFolder => System.IO.Path.Combine(env.Folder(Environment.SpecialFolder.LocalApplicationData), "MindAttic", HelmNames.Legacy);
    public string DataFolder => HelmNames.MigratedOn(this) ? HelmDataFolder : LegacyDataFolder;
    public string LocalFolder => HelmNames.MigratedOn(this) ? HelmDataFolder : LegacyLocalFolder;
    public string MachineDataFolder => System.IO.Path.Combine(env.Folder(Environment.SpecialFolder.CommonApplicationData), "MindAttic");
    public string DefaultWorkspace => @"C:\MindAttic\Projects";
    public string DefaultTempFolder => @"C:\MindAttic\";
    public string ExeName(string name) => name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name : name + ".exe";
}

/// <summary>macOS: Application Support, and the setup folders under the home folder.</summary>
public sealed class MacPaths(PathEnvironment env) : IPlatformPaths
{
    public OsKind Os => OsKind.MacOs;
    public string HelmDataFolder => UnixPaths.Join(env.Home, "Library", "Application Support", "MindAttic", HelmNames.Product);
    public string LegacyDataFolder => UnixPaths.Join(env.Home, "Library", "Application Support", "MindAttic", HelmNames.LegacyShort);
    public string LegacyLocalFolder => UnixPaths.Join(env.Folder(Environment.SpecialFolder.LocalApplicationData), "MindAttic", HelmNames.Legacy);
    public string DataFolder => HelmNames.MigratedOn(this) ? HelmDataFolder : LegacyDataFolder;
    public string LocalFolder => HelmNames.MigratedOn(this) ? HelmDataFolder : LegacyLocalFolder;
    public string MachineDataFolder => "/Library/Application Support/MindAttic";
    public string DefaultWorkspace => UnixPaths.Join(env.Home, "MindAttic", "Projects");
    public string DefaultTempFolder => UnixPaths.Join(env.Home, "MindAttic");
    public string ExeName(string name) => UnixPaths.Strip(name);
}

/// <summary>Linux: the XDG data folder (<c>~/.local/share</c> when <c>XDG_DATA_HOME</c> is unset), and the setup folders under
/// the home folder.</summary>
public sealed class LinuxPaths(PathEnvironment env) : IPlatformPaths
{
    public OsKind Os => OsKind.Linux;
    public string HelmDataFolder => UnixPaths.Join(DataHome, "MindAttic", HelmNames.Product);
    public string LegacyDataFolder => UnixPaths.Join(DataHome, "mindattic", "orchestrator");
    public string LegacyLocalFolder => UnixPaths.Join(env.Folder(Environment.SpecialFolder.LocalApplicationData), "MindAttic", HelmNames.Legacy);
    public string DataFolder => HelmNames.MigratedOn(this) ? HelmDataFolder : LegacyDataFolder;
    public string LocalFolder => HelmNames.MigratedOn(this) ? HelmDataFolder : LegacyLocalFolder;
    public string MachineDataFolder => "/var/lib/mindattic";
    public string DefaultWorkspace => UnixPaths.Join(env.Home, "MindAttic", "Projects");
    public string DefaultTempFolder => UnixPaths.Join(env.Home, "MindAttic");
    public string ExeName(string name) => UnixPaths.Strip(name);

    /// <summary><c>$XDG_DATA_HOME</c> when it is an absolute path (the spec ignores a relative one), else <c>~/.local/share</c>.</summary>
    private string DataHome => env.Variable("XDG_DATA_HOME") is { Length: > 0 } xdg && xdg.StartsWith('/')
        ? xdg
        : UnixPaths.Join(env.Home, ".local", "share");
}

internal static class UnixPaths
{
    public static string Strip(string name) => name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name[..^4] : name;

    /// <summary>Joins with '/' whatever OS builds the path, so another OS's paths can be planned (and tested) from Windows.</summary>
    public static string Join(params string[] parts) => string.Join('/', parts.Select((p, i) => i == 0 ? p.TrimEnd('/') : p.Trim('/')));
}

/// <summary>This OS's <see cref="IPlatformPaths"/> (M.ORCH-T3954).</summary>
public static class PlatformPaths
{
    static PlatformPaths() => RegisterDefaults();

    /// <summary>The paths for this OS.</summary>
    public static IPlatformPaths Current => Platform.Get<IPlatformPaths>();

    /// <summary>The paths for <paramref name="os"/> built from <paramref name="env"/> (tests, and planning for another OS).</summary>
    public static IPlatformPaths For(OsKind os, PathEnvironment env) => os switch
    {
        OsKind.Windows => new WindowsPaths(env),
        OsKind.MacOs => new MacPaths(env),
        _ => new LinuxPaths(env),
    };

    /// <summary>Registers each OS's paths over the process environment (tests call it again after <see cref="Platform.Reset"/>).</summary>
    internal static void RegisterDefaults()
    {
        foreach (var os in Enum.GetValues<OsKind>()) Platform.Register<IPlatformPaths>(os, () => For(os, PathEnvironment.Current));
    }
}
