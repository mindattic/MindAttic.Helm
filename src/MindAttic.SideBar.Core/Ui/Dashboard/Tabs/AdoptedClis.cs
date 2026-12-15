using System.Collections.Concurrent;
using System.Text.Json;
using MindAttic.SideBar.Platform;
using MindAttic.SideBar.Platform.Processes;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Term;

namespace MindAttic.SideBar.Ui.Dashboard.Tabs;

/// <summary>
/// CLIs opened by hand (M.ORCH-T5266): a Claude CLI SideBar didn't start, say <c>claude</c> typed in a repo's folder, shows in
/// the tree under the login it runs on, so every CLI here is linked to SideBar both ways. Claude Code keeps a file for each CLI it
/// runs, <c>&lt;config dir&gt;\sessions\&lt;pid&gt;.json</c> (its folder, its name, whether it's busy): the config dir says the
/// login (<c>~/.claude</c> the global one, <c>~/.claude-accounts\&lt;email&gt;</c> that login's), and a CLI whose pid is already a
/// hosted tab's (<see cref="TermActivityEntry.CliPid"/>) or that runs under a TermHost is SideBar's own and left alone.
/// <para>An adopted CLI is never written to TermHost's registry, so the engine's automatic moves and relaunches never touch it:
/// it is a tab of its own (<see cref="IdPrefix"/> and its pid) for as long as its process runs, and gone the pass after it ends.
/// Its node brings its own window forward, found by its title, and closing the node ends it.</para>
/// </summary>
public static class AdoptedClis
{
    /// <summary>What an adopted CLI's tab id starts with; its pid follows.</summary>
    public const string IdPrefix = "adopt-";

    /// <summary>The name (Claude's session name) each adopted tab's window is found by, as of the last pass.</summary>
    private static readonly ConcurrentDictionary<string, string> Names = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Whether <paramref name="tabId"/> is an adopted CLI's.</summary>
    public static bool IsAdopted(string? tabId) => tabId?.StartsWith(IdPrefix, StringComparison.OrdinalIgnoreCase) == true;

    /// <summary>The pid of adopted tab <paramref name="tabId"/>'s CLI; null for any other tab.</summary>
    public static int? PidOf(string? tabId) =>
        IsAdopted(tabId) && int.TryParse(tabId![IdPrefix.Length..], out var pid) && pid > 0 ? pid : null;

    /// <summary>The name adopted tab <paramref name="tabId"/>'s CLI had at the last pass; null when unknown.</summary>
    public static string? NameOf(string tabId) => Names.TryGetValue(tabId, out var name) ? name : null;

    /// <summary>One CLI's file as Claude Code writes it, the parts read here.</summary>
    internal sealed record SessionFile(int Pid, string? Cwd, string? Name, string? Status, string? Kind, long? StartedAt, string? ProcStart);

    /// <summary>
    /// Every Claude CLI running here that SideBar doesn't host, as a session record (never written anywhere): each config dir's
    /// <c>sessions\*.json</c> whose pid is a running <c>claude</c> process started when the file says (a reused pid isn't), not in
    /// <paramref name="hostedPids"/> and not under a TermHost. Never throws.
    /// </summary>
    public static IReadOnlyList<TermSessionRecord> Find(IEnumerable<int> hostedPids, AccountDirs? dirs = null, IProcessPlatform? processes = null)
    {
        try
        {
            dirs ??= new AccountDirs();
            var hosted = hostedPids.ToHashSet();
            var snapshot = (processes ?? ProcessPlatform.Current).Snapshot();
            var folders = new List<(string? Email, string Dir)> { (null, dirs.ClaudeDir) };
            folders.AddRange(dirs.All().Select(a => ((string?)a.Email, a.Directory)));
            var found = new List<TermSessionRecord>();
            var seen = new HashSet<int>();
            foreach (var (email, dir) in folders)
                foreach (var file in Files(Path.Combine(dir, "sessions")))
                {
                    if (Read(file) is not { } s || !seen.Add(s.Pid)) continue;
                    if (s.Kind is { Length: > 0 } kind && !kind.Equals("interactive", StringComparison.OrdinalIgnoreCase)) continue;
                    if (hosted.Contains(s.Pid) || !snapshot.TryGetValue(s.Pid, out var entry) || !IsClaude(entry.Name)) continue;
                    if (UnderOurs(snapshot, s.Pid)) continue;
                    if (TermSessions.HostStartOf(s.Pid) is not { } started || !SameStart(started, s.ProcStart)) continue;
                    found.Add(RecordOf(s, email, email is null ? null : dir, started));
                }
            foreach (var gone in Names.Keys.Except(found.Select(f => f.Id), StringComparer.OrdinalIgnoreCase)) Names.TryRemove(gone, out _);
            foreach (var r in found) Names[r.Id] = r.Title ?? "";
            return found;
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            OrchestratorLog.For("Dashboard").Warning(ex, "CLIs opened by hand couldn't be read");
            return [];
        }
    }

    /// <summary>Each adopted CLI's badge, from what its file says it is doing.</summary>
    public static IReadOnlyDictionary<string, TermActivityEntry> Badges(IEnumerable<TermSessionRecord> adopted) =>
        adopted.ToDictionary(a => a.Id, a => new TermActivityEntry(
            LastStatus.GetValueOrDefault(a.HostPid) is { } s && s.Equals("busy", StringComparison.OrdinalIgnoreCase) ? TermActivity.Busy : TermActivity.Idle, 0)
        { CliPid = a.HostPid }, StringComparer.OrdinalIgnoreCase);

    /// <summary>The status each adopted CLI's file gave, by pid, as of <see cref="Find"/>'s last read.</summary>
    internal static readonly ConcurrentDictionary<int, string?> LastStatus = new();

    internal static TermSessionRecord RecordOf(SessionFile s, string? email, string? configDir, DateTime started)
    {
        LastStatus[s.Pid] = s.Status;
        var cwd = s.Cwd is { Length: > 0 } c ? c : null;
        return new TermSessionRecord
        {
            Id = IdPrefix + s.Pid,
            HostPid = s.Pid,
            HostStartUtc = started,
            Title = string.IsNullOrWhiteSpace(s.Name) ? null : s.Name.Trim(),
            Login = email,
            ConfigDir = configDir,
            Repo = cwd is null ? null : Path.GetFileName(Path.TrimEndingDirectorySeparator(cwd)),
            Cwd = cwd,
            CommandLine = "claude",
            StartedUtc = s.StartedAt is { } ms ? DateTimeOffset.FromUnixTimeMilliseconds(ms).UtcDateTime : started,
        };
    }

    /// <summary>Whether a process started at <paramref name="started"/> is the one whose file gives <paramref name="procStart"/>
    /// (a FILETIME); no FILETIME in the file is taken as a match.</summary>
    internal static bool SameStart(DateTime started, string? procStart) =>
        !long.TryParse(procStart, out var ft) || ft <= 0 || (DateTime.FromFileTimeUtc(ft) - started.ToUniversalTime()).Duration() <= TimeSpan.FromSeconds(2);

    /// <summary>Whether <paramref name="name"/> is Claude Code's own process (<c>claude.exe</c>, or <c>claude</c> off Windows).</summary>
    internal static bool IsClaude(string name) =>
        name.Equals("claude.exe", StringComparison.OrdinalIgnoreCase) || name.Equals("claude", StringComparison.OrdinalIgnoreCase);

    /// <summary>Whether one of <paramref name="pid"/>'s ancestors is a SideBar or Orchestrator process (a TermHost): a CLI
    /// SideBar started.</summary>
    internal static bool UnderOurs(IReadOnlyDictionary<int, ProcessEntry> snapshot, int pid)
    {
        var at = pid;
        for (var depth = 0; depth < 16 && snapshot.TryGetValue(at, out var entry); depth++)
        {
            var parent = entry.Parent;
            if (parent <= 0 || parent == at || !snapshot.TryGetValue(parent, out var up)) return false;
            if (SideBarNames.IsOurs(up.Name)) return true;
            at = parent;
        }
        return false;
    }

    internal static SessionFile? Read(string path)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(path));
            var root = doc.RootElement;
            if (!root.TryGetProperty("pid", out var p) || !p.TryGetInt32(out var pid) || pid <= 0) return null;
            string? Text(string name) => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            long? started = root.TryGetProperty("startedAt", out var a) && a.TryGetInt64(out var ms) ? ms : null;
            return new SessionFile(pid, Text("cwd"), Text("name"), Text("status"), Text("kind"), started, Text("procStart"));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException) { return null; }
    }

    private static IEnumerable<string> Files(string folder)
    {
        try { return Directory.Exists(folder) ? Directory.GetFiles(folder, "*.json") : []; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return []; }
    }
}
