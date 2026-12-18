using System.Collections.Concurrent;
using System.Diagnostics;
using Serilog.Events;

namespace MindAttic.SideBar.Sessions;

/// <summary>
/// M.ORCH-T5428: records how every Claude CLI on this machine ends. CLIs were seen ending with exit code 0xffffffff (-1), what a
/// forced kill (.NET's Process.Kill, TerminateProcess) leaves, with nothing in the log saying who did it. Each daemon tick takes a
/// handle on every claude.exe it hasn't seen, so the exit code can still be read once the process is gone, and logs each exit:
/// pid, exit code, how long it ran, its parent and its command line. A non-zero exit is a warning, so the next one can be lined up
/// against everything else the log says at that moment.
/// </summary>
public static class CliExitWatch
{
    private sealed record Watched(Process Process, DateTime StartUtc, int ParentPid, string? CommandLine);

    private static readonly ConcurrentDictionary<int, Watched> watched = new();

    /// <summary>Starts watching every claude.exe not watched yet; <paramref name="say"/> gets one line per exit.</summary>
    public static void Track(Action<LogEventLevel, string> say)
    {
        Process[] all;
        IReadOnlyDictionary<int, (int ParentPid, string Name)>? tree = null;
        try { all = Process.GetProcesses(); }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception) { return; }
        foreach (var p in all)
        {
            var keep = false;
            try
            {
                if (watched.ContainsKey(p.Id) || !Providers.IsClaudeProcess(p.ProcessName)) continue;
                tree ??= Tree();
                var parent = tree.TryGetValue(p.Id, out var node) ? node.ParentPid : 0;
                var entry = new Watched(p, SafeStart(p), parent, ProcessReaper.CommandLineOf(p.Id));
                if (!watched.TryAdd(p.Id, entry)) continue;
                p.EnableRaisingEvents = true;
                p.Exited += (_, _) => Ended(p.Id, say);
                keep = true;
                if (p.HasExited) Ended(p.Id, say);
            }
            catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
            {
                watched.TryRemove(p.Id, out _);
            }
            finally
            {
                if (!keep) p.Dispose();
            }
        }
    }

    private static void Ended(int pid, Action<LogEventLevel, string> say)
    {
        if (!watched.TryRemove(pid, out var w)) return;
        using var p = w.Process;
        int? code = null;
        try { code = p.ExitCode; } catch (InvalidOperationException) { }
        var ran = w.StartUtc == DateTime.MinValue ? "" : $", ran {Formatting.Ago(w.StartUtc, DateTime.UtcNow).Replace(" ago", "")}";
        var codeText = code is { } c ? $"{c} (0x{unchecked((uint)c):x8})" : "unknown";
        var line = $"Claude CLI pid {pid} exited with code {codeText}{ran}, parent {w.ParentPid}" +
            (string.IsNullOrWhiteSpace(w.CommandLine) ? "" : $": {w.CommandLine}");
        say(code is 0 ? LogEventLevel.Information : LogEventLevel.Warning, line);
    }

    private static IReadOnlyDictionary<int, (int ParentPid, string Name)> Tree()
    {
        var map = new Dictionary<int, (int, string)>();
        foreach (var (pid, node) in ProcessTree.Snapshot()) map[pid] = node;
        return map;
    }

    private static DateTime SafeStart(Process p)
    {
        try { return p.StartTime.ToUniversalTime(); }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException) { return DateTime.MinValue; }
    }
}
