namespace MindAttic.Helm.Platform;

/// <summary>
/// Moves the Orchestrator's data folders to Helm's (M.ORCH-T4937), once per account: the first Helm process to start runs it, a
/// named mutex keeps concurrent starts from racing, and a marker in <see cref="HelmNames.LocalData"/> says it is done. A folder
/// moves whole when its new folder doesn't exist yet; otherwise file by file, never over a file already there. A file an
/// Orchestrator still running holds is copied when it can be read; one that can't be is reported, and the next start tries again.
/// </summary>
public static class HelmDataMigration
{
    /// <summary>The marker's file name in <see cref="HelmNames.LocalData"/>.</summary>
    public const string MarkerName = "migrated-from-orchestrator";

    private const string MutexName = "MindAttic.Helm.DataMigration";

    /// <summary>Moves every <see cref="HelmNames.LegacyFolders"/> unless the marker says it's done. Returns what couldn't be moved
    /// (nothing when it finished, or had nothing to do); never throws for a file it couldn't reach.</summary>
    public static IReadOnlyList<string> RunOnce()
    {
        var marker = Path.Combine(HelmNames.LocalData, MarkerName);
        if (File.Exists(marker)) return [];
        using var mutex = new Mutex(false, MutexName);
        try
        {
            if (!mutex.WaitOne(TimeSpan.FromSeconds(30))) return ["another Helm process is still moving the Orchestrator's data folders"];
        }
        catch (AbandonedMutexException) { }
        try
        {
            if (File.Exists(marker)) return [];
            var problems = new List<string>();
            foreach (var (from, to, stays) in HelmNames.LegacyFolders()) Move(from, to, stays, problems);
            if (problems.Count == 0)
            {
                Directory.CreateDirectory(HelmNames.LocalData);
                File.WriteAllText(marker, DateTime.UtcNow.ToString("o"));
            }
            return problems;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return [ex.Message]; }
        finally { mutex.ReleaseMutex(); }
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
