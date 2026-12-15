using System.Data.Common;
using MindAttic.SideBar.Settings;

namespace MindAttic.SideBar.Sessions;

/// <summary>
/// Each session's state as the context gate keeps it (M.ORCH-T528): rows of the orchestrator database's <c>session_states</c>
/// (schema step 7), SQL Server's, keyed by machine, once it is configured, else the machine-local file's
/// (<see cref="OrchestratorDb.OpenMachine"/>, M.ORCH-T5096), still exported as <c>&lt;session&gt;.state.json</c>, which the Launcher's ClaudeRestartGate and
/// <see cref="ContextCycler"/> read. The context gate writes the row and then the file, and the file alone while the
/// database is held, so the file is never older than the row; the daemon reads in a file whose row is missing or older
/// (<see cref="ReadIn"/>), the first time keeping a copy as .bak.
/// </summary>
public static class SessionStates
{
    /// <summary>The exported state file's suffix, after the session id.</summary>
    public const string Suffix = ".state.json";

    /// <summary>The database the states are kept in; replaceable for tests.</summary>
    internal static Func<OrchestratorDb> Db { get; set; } = () => new OrchestratorDb(OrchestratorDb.StatePath(JsonStore.LiveDirectory));

    /// <summary>The rows: each session's state and when it was written.</summary>
    public static IReadOnlyDictionary<string, (string Value, DateTime WrittenUtc)> Rows()
    {
        var rows = new Dictionary<string, (string, DateTime)>(StringComparer.Ordinal);
        try
        {
            var db = Db();
            if (db.Server is null && !File.Exists(db.Path)) return rows;
            using var connection = db.OpenMachine();
            foreach (var (session, value, at) in Sql.Read(connection, null,
                    $"SELECT session_id, value, written_at FROM session_states WHERE {OrchestratorDb.Mine(connection)}1 = 1;",
                    r => (r.GetString(0), r.GetString(1), Sql.Real(r, 2)), OrchestratorDb.MachineParameter))
                rows[session] = (value, DateTime.UnixEpoch.AddTicks((long)(at * TimeSpan.TicksPerSecond)));
        }
        catch (Exception ex) when (ex is DbException or IOException or AggregateException) { }
        return rows;
    }

    /// <summary>Reads every <c>.state.json</c> in <paramref name="directory"/> whose row is missing or older into its row (one
    /// write transaction), a copy of a file read in for the first time kept as .bak. Nothing happens without a database.</summary>
    public static void ReadIn(string directory)
    {
        if (!Directory.Exists(directory)) return;
        var db = Db();
        if (db.Server is null && !File.Exists(db.Path)) return;
        var rows = Rows();
        var due = new List<(string Session, string Text, DateTime At, bool First)>();
        foreach (var f in Directory.EnumerateFiles(directory, "*" + Suffix))
        {
            var session = Path.GetFileName(f)[..^Suffix.Length];
            try
            {
                var at = File.GetLastWriteTimeUtc(f);
                var had = rows.TryGetValue(session, out var row);
                if (had && row.WrittenUtc >= at) continue;
                // The gate's export, a moment after its row: the same state, nothing to read in.
                var text = File.ReadAllText(f);
                if (had && row.Value == text) continue;
                due.Add((session, text, at, !had));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
        if (due.Count == 0) return;
        try
        {
            db.WriteMachine((connection, tx) =>
            {
                var server = Sql.IsServer(connection);
                foreach (var (session, text, at, _) in due)
                    Sql.Upsert(connection, tx, "session_states", server ? ["machine", "session_id"] : ["session_id"],
                        [.. server ? [("machine", (object?)OrchestratorDb.MachineKey)] : Array.Empty<(string, object?)>(),
                         ("session_id", session), ("value", text), ("written_at", (at - DateTime.UnixEpoch).TotalSeconds)]);
            });
        }
        catch (Exception ex) when (ex is DbException or IOException or AggregateException) { return; } // held: the next tick
        foreach (var (session, _, _, first) in due.Where(d => d.First))
        {
            var f = Path.Combine(directory, session + Suffix);
            try { if (!File.Exists(f + ".bak")) File.Copy(f, f + ".bak"); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
    }

    /// <summary>Drops the rows of sessions not heard from since <paramref name="beforeUtc"/>, as their files are.</summary>
    public static void Prune(DateTime beforeUtc)
    {
        try
        {
            var db = Db();
            if (db.Server is null && !File.Exists(db.Path)) return;
            db.WriteMachine((connection, tx) => Sql.Run(connection, tx,
                $"DELETE FROM session_states WHERE {OrchestratorDb.Mine(connection)}written_at < @before;",
                ("@before", (beforeUtc - DateTime.UnixEpoch).TotalSeconds), OrchestratorDb.MachineParameter));
        }
        catch (Exception ex) when (ex is DbException or IOException or AggregateException) { }
    }
}
