using System.Diagnostics;
using System.Management;
using System.Runtime.InteropServices;
using System.Text.Json;
using MindAttic.SideBar.Sessions;
using MindAttic.SideBar.Term;

namespace MindAttic.SideBar.Status;

/// <summary>
/// The daemon's side of the <see cref="AppBus.Clis"/> kind (M.ORCH-T4979): every CLI running on this machine (each live TermHost
/// session in <see cref="TermSessions.Enumerate()"/>), with whether its own window is shown (a viewer holds the session's
/// <see cref="TermViewerSlot"/>) and that window's pid, and its badge (<see cref="TermActivity"/>: busy, idle or asking). It looks
/// every <see cref="Every"/>, and at once when poked (<see cref="Poke"/>: the hub's TermSessionChanged, a CLI started or ended),
/// and publishes the list when it differs from the last one sent, so a CLI appearing, its window opening or closing, its turn
/// starting or ending and the CLI ending each reach every subscriber within a second. The hub keeps the latest for apps that
/// connect later. Never throws.
/// </summary>
public sealed class CliBusPublisher(Action<CliList> publish)
{
    private static readonly Serilog.ILogger log = OrchestratorLog.For("ClisBus");

    /// <summary>How often it looks with nothing poking it: a window shown or hidden from another process has no event here.</summary>
    public static readonly TimeSpan Every = TimeSpan.FromSeconds(1);

    /// <summary>How long a held slot whose window couldn't be found waits before the processes are searched again.</summary>
    public static readonly TimeSpan WindowRetry = TimeSpan.FromSeconds(10);

    /// <summary>The hosted sessions on this machine (seam; <see cref="TermSessions.Enumerate()"/>).</summary>
    public Func<IReadOnlyList<TermSessionRecord>> Sessions { get; init; } = TermSessions.Enumerate;

    /// <summary>Whether a viewer holds a session's slot, so its window is shown (seam; <see cref="TermViewerSlot.IsHeld"/>).</summary>
    public Func<string, bool> HasWindow { get; init; } = TermViewerSlot.IsHeld;

    /// <summary>Each hosted CLI's badge by session id (seam; <see cref="TermActivity.Read"/>).</summary>
    public Func<DateTime, IReadOnlyDictionary<string, TermActivityEntry>> Badges { get; init; } = now => TermActivity.Read(now);

    /// <summary>The window process showing a session, searched only while its slot is held (seam; <see cref="FindWindow"/>).</summary>
    public Func<TermSessionRecord, int?> WindowOf { get; init; } = FindWindow;

    /// <summary>Whether a process still runs (seam).</summary>
    public Func<int, bool> Alive { get; init; } = IsAlive;

    private readonly object gate = new();
    private readonly SemaphoreSlim wake = new(0, 1);
    private readonly Dictionary<string, int> windows = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, DateTime> windowMissed = new(StringComparer.OrdinalIgnoreCase);
    private string? lastSent;

    /// <summary>Has <see cref="RunAsync"/> look now rather than at its next <see cref="Every"/>; pokes while one is pending are one.</summary>
    public void Poke()
    {
        try { wake.Release(); }
        catch (SemaphoreFullException) { }
    }

    /// <summary>Looks and publishes, as <see cref="Offer"/> does, until <paramref name="cancel"/>. Never throws.</summary>
    public async Task RunAsync(CancellationToken cancel)
    {
        while (!cancel.IsCancellationRequested)
        {
            Offer(DateTime.UtcNow);
            try { await wake.WaitAsync(Every, cancel).ConfigureAwait(false); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Works the list out now and publishes it when it changed (the first look always publishes); whether it was.</summary>
    public bool Offer(DateTime nowUtc)
    {
        try
        {
            lock (gate)
            {
                var clis = Build(nowUtc);
                var key = JsonSerializer.Serialize(clis);
                if (key == lastSent) return false;
                publish(new CliList { Machine = Environment.MachineName, AtUtc = nowUtc, Clis = clis });
                lastSent = key;
                return true;
            }
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            log.Warning(ex, "The running CLIs couldn't be read for the bus");
            return false;
        }
    }

    /// <summary>Each running hosted CLI's entry, by session id. An exited CLI (its host only lingers) is left out. The caller holds
    /// <see cref="gate"/>.</summary>
    private List<CliEntry> Build(DateTime nowUtc)
    {
        var sessions = Sessions().Where(s => s is { Id.Length: > 0, Exited: false })
            .GroupBy(s => s.Id, StringComparer.OrdinalIgnoreCase).Select(g => g.First())
            .OrderBy(s => s.Id, StringComparer.OrdinalIgnoreCase).ToList();
        var badges = sessions.Count == 0 ? new Dictionary<string, TermActivityEntry>() : Badges(nowUtc);
        var live = new HashSet<string>(sessions.Select(s => s.Id), StringComparer.OrdinalIgnoreCase);
        foreach (var gone in windows.Keys.Where(id => !live.Contains(id)).ToList()) windows.Remove(gone);
        foreach (var gone in windowMissed.Keys.Where(id => !live.Contains(id)).ToList()) windowMissed.Remove(gone);

        var entries = new List<CliEntry>(sessions.Count);
        foreach (var s in sessions)
        {
            var shown = Held(s.Id);
            badges.TryGetValue(s.Id, out var badge);
            entries.Add(new CliEntry
            {
                Session = s.Id,
                Login = string.IsNullOrWhiteSpace(s.Login) ? null : s.Login.Trim(),
                Repo = string.IsNullOrWhiteSpace(s.Repo) ? null : s.Repo.Trim(),
                Kind = KindOf(s),
                Pid = badge?.CliPid,
                HostPid = s.HostPid,
                Window = shown,
                WindowPid = shown ? WindowPid(s, nowUtc) : Forget(s.Id),
                State = TermActivity.OnWire(badge?.Activity),
                StartedUtc = s.StartedUtc,
            });
        }
        return entries;
    }

    private bool Held(string id)
    {
        try { return HasWindow(id); }
        catch (Exception) { return false; }
    }

    private int? Forget(string id)
    {
        windows.Remove(id);
        windowMissed.Remove(id);
        return null;
    }

    /// <summary>The pid of the window shown on <paramref name="session"/>: the one found before while it still runs, else searched
    /// for, at most once per <see cref="WindowRetry"/> while it can't be found.</summary>
    private int? WindowPid(TermSessionRecord session, DateTime nowUtc)
    {
        if (windows.TryGetValue(session.Id, out var known) && Alive(known)) return known;
        windows.Remove(session.Id);
        if (windowMissed.TryGetValue(session.Id, out var missed) && nowUtc - missed < WindowRetry && nowUtc >= missed) return null;
        int? found;
        try { found = WindowOf(session); }
        catch (Exception) { found = null; }
        if (found is { } pid)
        {
            windows[session.Id] = pid;
            windowMissed.Remove(session.Id);
            return pid;
        }
        windowMissed[session.Id] = nowUtc;
        return null;
    }

    /// <summary>What <paramref name="session"/> runs: <c>launcher</c> for a Launcher menu, else its command line's program name
    /// (<c>claude</c>, <c>codex</c>, ...), lower case, without folder or extension; <c>cli</c> when it can't be read.</summary>
    public static string KindOf(TermSessionRecord session)
    {
        if (session.IsMenu) return "launcher";
        var line = session.CommandLine?.Trim() ?? "";
        if (line.Length == 0) return "cli";
        var program = line[0] == '"' ? line[1..].Split('"')[0] : line.Split(' ', 2)[0];
        try { program = Path.GetFileNameWithoutExtension(program); }
        catch (ArgumentException) { }
        return string.IsNullOrWhiteSpace(program) ? "cli" : program.Trim().ToLowerInvariant();
    }

    /// <summary>
    /// The process whose window shows <paramref name="session"/>: one naming the session id on its command line (a TermViewer's
    /// <c>--session &lt;id&gt;</c>, an <c>attach &lt;id&gt;</c>) that isn't the session's host or a process under it (the CLI).
    /// A TermViewer or an attach is preferred over anything else that names it. Null when none is found or it can't be asked.
    /// </summary>
    public static int? FindWindow(TermSessionRecord session)
    {
        if (!OperatingSystem.IsWindows() || session.Id.Length == 0) return null;
        try
        {
            var like = session.Id.Replace("[", "[[]").Replace("_", "[_]").Replace("%", "[%]").Replace("'", "''");
            using var searcher = new ManagementObjectSearcher(
                $"SELECT ProcessId, Name, CommandLine FROM Win32_Process WHERE CommandLine LIKE '%{like}%'");
            using var found = searcher.Get();
            var candidates = new List<(int Pid, string Name, string Line)>();
            foreach (var o in found)
                using (o)
                {
                    if (o["ProcessId"] is not uint pid || pid == 0) continue;
                    candidates.Add(((int)pid, o["Name"] as string ?? "", o["CommandLine"] as string ?? ""));
                }
            if (candidates.Count == 0) return null;
            var parents = ProcessTree.ParentMap();
            var me = Environment.ProcessId;
            var windows = candidates.Where(c => c.Pid != me && c.Pid != session.HostPid
                && !(session.HostPid > 0 && ProcessTree.IsAncestor(session.HostPid, c.Pid, parents))).ToList();
            var best = windows.FirstOrDefault(c => c.Name.Contains("TermViewer", StringComparison.OrdinalIgnoreCase)
                || c.Line.Contains(" attach ", StringComparison.OrdinalIgnoreCase));
            return best.Pid > 0 ? best.Pid : windows.Count > 0 ? windows[0].Pid : null;
        }
        catch (Exception ex) when (ex is ManagementException or COMException or UnauthorizedAccessException or InvalidOperationException)
        {
            log.Debug(ex, "Couldn't search for {Id:l}'s window", session.Id);
            return null;
        }
    }

    private static bool IsAlive(int pid)
    {
        try
        {
            using var p = Process.GetProcessById(pid);
            return !p.HasExited;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { return false; }
    }
}
