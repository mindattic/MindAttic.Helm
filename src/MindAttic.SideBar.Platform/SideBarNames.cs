using MindAttic.SideBar.Platform.Paths;

namespace MindAttic.SideBar.Platform;

/// <summary>
/// The product's names in one place (M.ORCH-T4935), in two kinds (M.ORCH-T4966, epic M.ORCH-T4955): the engine's, which stay the
/// Orchestrator's for good (its exes, the <c>orchestrator</c> CLI, the status bus's pipes and every data folder, so SideBar and a
/// running Orchestrator are one engine on one set of data and nothing is ever migrated), and the UI's, SideBar's own (the Electron
/// dashboard <see cref="Electron"/>, <see cref="DisplayName"/>, <see cref="UrlScheme"/>). Everything that builds one of these names
/// or folders takes it from here.
/// </summary>
public static class SideBarNames
{
    // ---- UI names: SideBar's own ----

    /// <summary>The UI product's name: <c>MindAttic.SideBar</c>. Not a data folder's name (the data is the engine's), nor the repo's
    /// (<see cref="Repo"/>).</summary>
    public const string Product = "MindAttic.SideBar";

    /// <summary>SideBar's Electron dashboard's exe name, without <c>.exe</c>.</summary>
    public const string Electron = Product + ".Electron";

    /// <summary>The installed app's display name: the Electron window's productName, the shortcuts', the firewall rule's.</summary>
    public const string DisplayName = "MindAttic SideBar";

    /// <summary>The deep link scheme SideBar's dashboard registers, <c>sidebar://</c>, without its <c>://</c>.</summary>
    public const string UrlScheme = "sidebar";

    // ---- The repo (M.ORCH-T5276) ----

    /// <summary>This repo's name, on GitHub and as its checkout's folder in the workspace: <c>MindAttic.Orchestrator</c>, the
    /// successor of the archived MindAttic.Orchestrator.Legacy. Its projects are still <c>MindAttic.SideBar.*</c>.</summary>
    public const string Repo = "MindAttic.Orchestrator";

    /// <summary>The repo's names before <see cref="Repo"/>, newest first: a workspace not renamed yet still has its checkout under
    /// one. Looked for after <see cref="Repo"/>, never created.</summary>
    public static readonly IReadOnlyList<string> LegacyRepos = [Product, HelmProduct];

    /// <summary><see cref="Repo"/> then <see cref="LegacyRepos"/>: every folder name this repo's checkout may have.</summary>
    public static readonly IReadOnlyList<string> RepoFolders = [Repo, .. LegacyRepos];

    /// <summary>The repo's solution file, which tells its checkout from the archived MindAttic.Orchestrator.Legacy's: a workspace not
    /// renamed yet may hold that one as <c>MindAttic.Orchestrator</c> beside this one as <c>MindAttic.SideBar</c>.</summary>
    public const string Solution = "MindAttic.SideBar.slnx";

    /// <summary>This repo's checkout in <paramref name="workspace"/>: the first of <see cref="RepoFolders"/> holding <see cref="Solution"/>,
    /// else the first that exists, else <see cref="Repo"/>'s folder.</summary>
    public static string RepoCheckout(string workspace)
    {
        var dirs = RepoFolders.Select(n => Path.Combine(workspace, n)).ToList();
        return dirs.FirstOrDefault(d => File.Exists(Path.Combine(d, Solution))) ?? dirs.FirstOrDefault(Directory.Exists) ?? dirs[0];
    }

    // ---- The names before SideBar (M.ORCH-T5258): kept working, never built anew ----

    /// <summary>The product's name before it was SideBar, <c>MindAttic.Helm</c>: a process of a build from then is still ours.</summary>
    public const string HelmProduct = "MindAttic.Helm";

    /// <summary>The deep link scheme before SideBar, <c>helm://</c>: still registered, so an old link opens SideBar.</summary>
    public const string HelmUrlScheme = "helm";

    // ---- Engine names: the Orchestrator's, always ----

    /// <summary>The engine's name: its exes' prefix, its install folder's and its data folders' name.</summary>
    public const string Engine = "MindAttic.Orchestrator";

    /// <summary>The engine's short data folder's name, <c>MindAttic\Orchestrator</c> (<see cref="IPlatformPaths.DataFolder"/>), and
    /// the app name its UiHost writes its discovery file under.</summary>
    public const string EngineShort = "Orchestrator";

    /// <summary>The engine's display name: its shortcuts' and its firewall rule's.</summary>
    public const string EngineDisplayName = "MindAttic Orchestrator";

    /// <summary>The engine's executables' names, without <c>.exe</c> (M.ORCH-T4938): the Orchestrator's, the names the hosts'
    /// assemblies build to. A lookup of a running process takes the SideBar-named copy an interim build ran under too (<see cref="Both"/>).</summary>
    public const string Daemon = Engine + ".Daemon";
    public const string Gateway = Engine + ".Gateway";
    public const string Rendezvous = Engine + ".Rendezvous";
    public const string CliHost = Engine + ".TermHost"; // legacy runtime name, kept so live CLIs and v163 peers keep working
    public const string UiHost = Engine + ".UiHost";
    public const string ChatHost = Engine + ".ChatHost";

    /// <summary>The CLI's command, <c>orchestrator</c>, and its alias <c>sidebar</c>: the install puts a copy named
    /// <see cref="CliAlias"/> beside it, and either name runs the same CLI.</summary>
    public const string Cli = "orchestrator", CliAlias = "sidebar";

    /// <summary>The CLI's name before SideBar, <c>helm</c> (M.ORCH-T5258): installed beside it too, since scripts in other repos run
    /// <c>helm claim</c> and the like.</summary>
    public const string HelmCliAlias = "helm";

    /// <summary>The status bus's pipe for Windows user <paramref name="userName"/> (M.ORCH-T4943): the daemon's stream,
    /// <c>mindattic-orchestrator-status-&lt;user&gt;</c>, or with <paramref name="inbox"/> its inbox,
    /// <c>mindattic-orchestrator-status-in-&lt;user&gt;</c>, every character of the user name that isn't a letter or digit a dash.
    /// <paramref name="legacy"/> gives the name SideBar's interim builds used, <c>mindattic-helm-status-…</c>, which the daemon may still
    /// serve as a second name while such a build's clients run.</summary>
    public static string StatusPipe(string userName, bool inbox = false, bool legacy = false) =>
        (legacy ? "mindattic-helm-status-" : "mindattic-orchestrator-status-") + (inbox ? "in-" : "")
        + new string([.. userName.Select(c => char.IsLetterOrDigit(c) ? c : '-')]);

    /// <summary>A part's name under every prefix it has run under, the engine's first (<c>MindAttic.Orchestrator.TermHost</c>,
    /// <c>MindAttic.SideBar.TermHost</c>, and the Helm-named copy an interim build ran, <c>MindAttic.Helm.TermHost</c>), whichever was
    /// given, with <paramref name="suffix"/> (say <c>.exe</c>) appended: what a lookup of a running process by name matches. A name under
    /// none of them is returned alone.</summary>
    public static IReadOnlyList<string> Both(string name, string suffix = "")
    {
        foreach (var prefix in new[] { Engine, Product, HelmProduct })
            if (name.StartsWith(prefix + ".", StringComparison.OrdinalIgnoreCase))
            {
                var part = name[prefix.Length..];
                return [Engine + part + suffix, Product + part + suffix, HelmProduct + part + suffix];
            }
        return [name + suffix];
    }

    /// <summary>Whether <paramref name="processName"/> (with or without <c>.exe</c>) is one of this product's processes, under any of its names.</summary>
    public static bool IsOurs(string processName) =>
        processName.StartsWith(Product + ".", StringComparison.OrdinalIgnoreCase) || processName.StartsWith(Engine + ".", StringComparison.OrdinalIgnoreCase)
        || processName.StartsWith(HelmProduct + ".", StringComparison.OrdinalIgnoreCase)
        || processName.Equals(Engine + ".exe", StringComparison.OrdinalIgnoreCase) || processName.Equals(Engine, StringComparison.OrdinalIgnoreCase);

    // ---- Engine data folders: the Orchestrator's, always (M.ORCH-T4966; no data migration ever) ----

    /// <summary>The per-user data that roams with the account (the store, logs, leases): <c>%APPDATA%\MindAttic\MindAttic.Orchestrator</c>.</summary>
    public static string RoamingData => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "MindAttic", Engine);

    /// <summary>This machine's per-user data in <c>%LOCALAPPDATA%\MindAttic\MindAttic.Orchestrator</c> (the gateway, the session
    /// registry, logs, caches, the roster, prompt images): <see cref="IPlatformPaths.LocalFolder"/>.</summary>
    public static string LocalData => PlatformPaths.Current.LocalFolder;

    /// <summary>This machine's per-user data in <c>%LOCALAPPDATA%\MindAttic\Orchestrator</c> (UiHost's and ChatHost's discovery files,
    /// chats, the mesh keys, memory-simulate.txt): <see cref="IPlatformPaths.DataFolder"/>.</summary>
    public static string LocalShortData => PlatformPaths.Current.DataFolder;

    /// <summary>Data every account on this machine shares: <c>%ProgramData%\MindAttic\MindAttic.Orchestrator</c>.</summary>
    public static string MachineData => Path.Combine(PlatformPaths.Current.MachineDataFolder, Engine);

    // ---- Compat names (M.ORCH-T4966): the names before the split, kept so callers compile until each moves to the names above ----

    /// <summary>Compat: <see cref="Engine"/>.</summary>
    public const string Legacy = Engine;
    /// <summary>Compat: <see cref="EngineShort"/>.</summary>
    public const string LegacyShort = EngineShort;
    /// <summary>Compat: <see cref="EngineDisplayName"/>.</summary>
    public const string LegacyDisplayName = EngineDisplayName;
    /// <summary>Compat: the engine's exe names, now the same as <see cref="Daemon"/> and its siblings.</summary>
    public const string LegacyDaemon = Daemon, LegacyGateway = Gateway, LegacyRendezvous = Rendezvous, LegacyCliHost = CliHost,
        LegacyUiHost = UiHost, LegacyChatHost = ChatHost;
    /// <summary>The Orchestrator's own Electron dashboard, <c>MindAttic.Orchestrator.Electron</c>, beside SideBar's <see cref="Electron"/>.</summary>
    public const string LegacyElectron = Engine + ".Electron";
    /// <summary>Compat: <see cref="CliAlias"/>, the CLI's other name.</summary>
    public const string LegacyCli = HelmCliAlias;
}
