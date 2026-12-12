using System.Diagnostics;
using MindAttic.Orchestrator.Chats;

namespace MindAttic.Orchestrator.Sessions;

/// <summary>
/// Whether the Orchestrator crashed (M.ORCH-T4893): UiHost, which every frontend (Electron, Tauri, MAUI, the WPF shell) goes
/// through, keeps <c>uihost.alive</c> beside its discovery file holding its pid while it runs and removes it on every clean exit
/// (its idle exit once no frontend is connected, <c>host.shutdown</c>, a redeploy). A file left naming a process that is gone is
/// a UiHost that died without exiting: a crash, so the daemon's life rafts (<see cref="FallbackViewers"/>) open until a UiHost
/// runs again and writes its own pid. Never throws.
/// </summary>
public static class UiHostAlive
{
    /// <summary>The marker file, in <see cref="ChatHostLaunches.DiscoveryFolder"/>.</summary>
    public static string DefaultPath => Path.Combine(ChatHostLaunches.DiscoveryFolder, "uihost.alive");

    /// <summary>Marks UiHost process <paramref name="pid"/> as running.</summary>
    public static void Mark(int pid, string? path = null)
    {
        var file = path ?? DefaultPath;
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            File.WriteAllText(file, pid.ToString(System.Globalization.CultureInfo.InvariantCulture));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>Removes the marker on a clean exit, only while it still names <paramref name="pid"/> (a newer UiHost's stays).</summary>
    public static void Clear(int pid, string? path = null)
    {
        var file = path ?? DefaultPath;
        try
        {
            if (Read(file) == pid) File.Delete(file);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>Whether the last UiHost died without a clean exit: the marker names a process that no longer runs as UiHost.</summary>
    public static bool Crashed(string? path = null) => Crashed(Read(path ?? DefaultPath), IsUiHost);

    internal static bool Crashed(int? pid, Func<int, bool> isUiHost) => pid is { } id && !isUiHost(id);

    private static int? Read(string file)
    {
        try
        {
            return File.Exists(file) && int.TryParse(File.ReadAllText(file).Trim(), out var pid) && pid > 0 ? pid : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>Whether <paramref name="pid"/> runs a UiHost (a reused pid of something else counts as gone).</summary>
    private static bool IsUiHost(int pid)
    {
        try
        {
            using var process = Process.GetProcessById(pid);
            return !process.HasExited && process.ProcessName.Contains("UiHost", StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { return false; }
    }
}
