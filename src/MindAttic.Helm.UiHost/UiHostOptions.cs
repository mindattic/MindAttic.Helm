using MindAttic.Helm.Settings;

namespace MindAttic.Helm.UiHost;

/// <summary>
/// What Orchestrator sets on the kit's Electron host (M.ORCH-T3643, docs/electron/architecture.md): its app name (the
/// discovery folder, <see cref="Platform.HelmNames.LocalShortData"/>), the <c>/ui</c> socket path, the log component, how long it
/// stays up with no client and how long a slice's burst of changes is gathered into one publish.
/// </summary>
public sealed record UiHostOptions(TimeSpan IdleExit, int SliceCoalesceMs = 33)
{
    /// <summary>Whether the last run's tabs come back at start and this run's are kept for the next (M.ORCH-T4085): on in the
    /// real host (<see cref="Load"/>), off in one a test builds.</summary>
    public bool RestoreSessions { get; init; }

    /// <summary>The kit's app name: the discovery file is <c>%LOCALAPPDATA%\MindAttic\&lt;AppName&gt;\uihost.json</c>, the
    /// Orchestrator's <c>Orchestrator</c> until its data has moved to Helm's (M.ORCH-T4948), so Helm's frontends and the Orchestrator's find one UiHost.</summary>
    public static string AppName => Platform.HelmNames.Migrated ? Platform.HelmNames.Product : Platform.HelmNames.LegacyShort;

    /// <summary>The WebSocket path the dashboard's renderer talks to.</summary>
    public const string SocketPath = "/ui";

    /// <summary>The OrchestratorLog component every UiHost entry is tagged with.</summary>
    public const string Component = "UiHost";

    /// <summary>The idle exit from <see cref="OrchestratorSettings.UiHostIdleExitMinutes"/> and the slice coalescing from
    /// <see cref="OrchestratorSettings.UiHostSliceCoalesceMs"/>, each kept within its setting's range.</summary>
    public static UiHostOptions From(OrchestratorSettings settings) =>
        new(TimeSpan.FromMinutes(Math.Clamp(settings.UiHostIdleExitMinutes, 1, 1440)), Math.Clamp(settings.UiHostSliceCoalesceMs, 0, 1000));

    /// <summary>The options from this machine's settings, or the defaults when they can't be read.</summary>
    public static UiHostOptions Load() =>
        From(new JsonStore().TryLoadSettings(out var settings) ? settings : new OrchestratorSettings()) with { RestoreSessions = true };
}
