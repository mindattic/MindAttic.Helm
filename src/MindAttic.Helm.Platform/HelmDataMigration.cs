using System.Diagnostics;

namespace MindAttic.Helm.Platform;

/// <summary>
/// Moves the Orchestrator's data folders to Helm's (M.ORCH-T4937), once per account, and only at the switch (M.ORCH-T4948): the
/// Helm install's retirement of the Orchestrator calls <see cref="RunOnce"/> after stopping its processes, never an ordinary
/// process start, because until then Helm runs beside the live Orchestrator on its folders (<see cref="HelmNames.Migrated"/>).
/// A named mutex keeps two switches from racing, and a marker in <see cref="HelmNames.HelmLocalData"/> says it is done. A folder
/// moves whole when its new folder doesn't exist yet; otherwise file by file, never over a file already there. A file that can't
/// be moved is copied when it can be read; one that can't be is reported, and the next switch tries again.
/// </summary>
public static class HelmDataMigration
{
    /// <summary>The marker's file name in <see cref="HelmNames.HelmLocalData"/>.</summary>
    public const string MarkerName = "migrated-from-orchestrator";

    private const string MutexName = "MindAttic.Helm.DataMigration";

    /// <summary>Moves every <see cref="HelmNames.LegacyFolders"/> unless the marker says it's done. Refuses, moving nothing, while
    /// any other Orchestrator or Helm process runs in this session (<see cref="Running"/>): each holds the folders it started on.
    /// Returns what couldn't be moved or why it refused (nothing when it finished, or had nothing to do); never throws for a file
    /// it couldn't reach.</summary>
    public static IReadOnlyList<string> RunOnce()
    {
        var marker = Path.Combine(HelmNames.HelmLocalData, MarkerName);
        if (File.Exists(marker)) return [];
        if (Running() is { Count: > 0 } running)
            return [$"not moving the Orchestrator's data while these still run: {string.Join(", ", running)}"];
        using var mutex = new Mutex(false, MutexName);
        try
        {
            if (!mutex.WaitOne(TimeSpan.FromSeconds(30))) return ["another Helm process is still moving Helm's data folders"];
        }
        catch (AbandonedMutexException) { }
        try
        {
            if (File.Exists(marker)) return [];
            var problems = new List<string>();
            foreach (var (from, to, stays) in HelmNames.LegacyFolders()) Move(from, to, stays, problems);
            if (problems.Count == 0)
            {
                Directory.CreateDirectory(HelmNames.HelmLocalData);
                File.WriteAllText(marker, DateTime.UtcNow.ToString("o"));
            }
            return problems;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return [ex.Message]; }
        finally { mutex.ReleaseMutex(); }
    }

    /// <summary>Each process in this session, other than this one, that runs under an Orchestrator or Helm name
    /// (<see cref="HelmNames.IsOurs"/>): the old install's daemon, dashboards, UiHost, ChatHost, Electron, gateway and TermHosts,
    /// and Helm's own, which use the Orchestrator's folders until the marker exists. Named <c>name (pid)</c>.</summary>
    public static IReadOnlyList<string> Running()
    {
        using var self = Process.GetCurrentProcess();
        var found = new List<string>();
        foreach (var p in Process.GetProcesses())
        {
            using (p)
            {
                try
                {
                    if (p.Id != self.Id && p.SessionId == self.SessionId && HelmNames.IsOurs(p.ProcessName)) found.Add($"{p.ProcessName} ({p.Id})");
                }
                catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception) { }
            }
        }
        return found;
    }

    /// <summary>Moves <paramref name="from"/> to <paramref name="to"/>, leaving the files <paramref name="stays"/> names, and adds
    /// each file it could neither move nor copy to <paramref name="problems"/>.</summary>
    internal static void Move(string from, string to, Func<string, bool>? stays, List<string> problems)
    {
        if (!Directory.Exists(from) || string.Equals(Path.GetFullPath(from), Path.GetFullPath(to), StringComparison.OrdinalIgnoreCase)) return;
        if (stays is null && !Directory.Exists(to))
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                Directory.Move(from, to);
                return;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }

        List<string> files;
        try { files = [.. Directory.EnumerateFiles(from, "*", SearchOption.AllDirectories)]; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { problems.Add($"{from}: {ex.Message}"); return; }
        foreach (var file in files)
        {
            var relative = Path.GetRelativePath(from, file);
            if (stays?.Invoke(relative) == true) continue;
            var target = Path.Combine(to, relative);
            if (File.Exists(target)) continue;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                File.Move(file, target);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                try { File.Copy(file, target); }
                catch (Exception copy) when (copy is IOException or UnauthorizedAccessException) { problems.Add($"{file}: {copy.Message}"); }
            }
        }
        RemoveEmpty(from);
    }

    private static void RemoveEmpty(string folder)
    {
        try
        {
            foreach (var child in Directory.EnumerateDirectories(folder)) RemoveEmpty(child);
            if (!Directory.EnumerateFileSystemEntries(folder).Any()) Directory.Delete(folder);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }
}
