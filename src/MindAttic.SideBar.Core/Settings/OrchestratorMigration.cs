using System.Data.Common;

namespace MindAttic.SideBar.Settings;

/// <summary>
/// Moves the orchestrator's data between <c>data/orchestrator.db</c> and its SQL Server database (M.ORCH-T658):
/// <see cref="ToServer"/> copies every table SQL Server keeps (<see cref="OrchestratorServer.Tables"/>; the saved state but its
/// volatile rows, which stay in the file), checks each table's row count matches, and only then turns SQL Server on for this
/// machine. <see cref="ToSqlite"/> copies it all back and turns it off, so SQLite always remains a working store: the owner's
/// rollback, the files <see cref="RetireFiles"/> renamed aside at the daemon's start (M.ORCH-T5097) being made afresh by it.
/// </summary>
public static class OrchestratorMigration
{
    /// <summary>One table a migration copied, and how many rows it held.</summary>
    public sealed record Copied(string Table, long Rows);

    /// <summary>
    /// Copies <paramref name="local"/>'s data into the SQL Server database <paramref name="connection"/> names (created when it
    /// isn't there), in one transaction holding the server's write lock, then configures this machine to use it. A server that
    /// already holds data is left alone unless <paramref name="replace"/>, so a second run can't copy an older file over it.
    /// Once switched (<paramref name="configure"/>), the file's own copy of what the server now alone keeps (everything but
    /// <see cref="OrchestratorDb.Mirrored"/>) is cleared (M.ORCH-T812): left as it stood at the cutover, pace_ledger and
    /// usage_samples looked like real, if stale, data rather than a stopped clock, and a plain read of the file (not
    /// <c>orchestrator db status</c>, the live <c>data/orchestrator.sql</c>, or <c>orchestrator ledger</c>) wrongly concluded
    /// the ledger itself had stopped recording windows (M.ORCH-T802), when every window since had been landing on the server
    /// the whole time. An empty table now says plainly "the server keeps this," not "nothing happened since."
    /// </summary>
    public static IReadOnlyList<Copied> ToServer(OrchestratorDb local, string connection, bool replace = false, bool configure = true)
    {
        OrchestratorServer.CreateDatabase(connection);
        var server = new OrchestratorServer(connection);
        var copied = new List<Copied>();
        using (var source = local.Open())
        using (var target = server.Open())
        {
            using var tx = target.BeginTransaction();
            OrchestratorServer.Lock(target, tx);
            var held = OrchestratorServer.Tables.Sum(t => Count(target, tx, t.Table, null));
            if (held > 0 && !replace)
                throw new InvalidOperationException($"{server.Describe()} already holds {held} rows; pass --replace to copy {local.Path} over them.");
            foreach (var (table, _, _) in OrchestratorServer.Tables)
            {
                Sql.Run(target, tx, $"DELETE FROM {table};");
                var where = table == "state" ? NotVolatile : null;
                var rows = Rows(source, null, table, where);
                foreach (var row in rows) Insert(target, tx, table, row);
                var there = Count(target, tx, table, null);
                if (there != rows.Count)
                    throw new InvalidOperationException($"{table}: {rows.Count} rows read from {local.Path} but {there} written to {server.Describe()}; nothing was changed.");
                copied.Add(new Copied(table, rows.Count));
            }
            tx.Commit();
        }
        if (configure)
        {
            OrchestratorServer.Configure(connection);
            ClearServerOwned(local);
        }
        return copied;
    }

    /// <summary>Clears <paramref name="local"/>'s own copy of every table the server now alone keeps current (all of them, the
    /// hooks reading SQL Server too and <see cref="OrchestratorDb.Mirrored"/> empty, M.ORCH-T5096), once this machine is actually
    /// switched to it; the daemon's next start retires the file (<see cref="RetireFiles"/>, M.ORCH-T5097).
    /// Public so <c>orchestrator db migrate</c> can run it after letting go of its write hold, and a test can check it without
    /// going through <see cref="OrchestratorServer.Configure"/> (which would flip this real machine's database.json).</summary>
    public static void ClearServerOwned(OrchestratorDb local)
    {
        var serverOwned = OrchestratorServer.Tables.Select(t => t.Table).Except(OrchestratorDb.Mirrored, StringComparer.Ordinal);
        local.Write((c, tx) => { foreach (var table in serverOwned) Sql.Run(c, tx, $"DELETE FROM {table};"); }, dump: false);
    }

    /// <summary>Copies the SQL Server database's data back into <paramref name="local"/> (its volatile state rows kept as they
    /// are) and turns SQL Server off for this machine: everything is SQLite again.</summary>
    public static IReadOnlyList<Copied> ToSqlite(OrchestratorDb local, string connection, bool configure = true)
    {
        var server = new OrchestratorServer(connection);
        var copied = new List<Copied>();
        using (var source = server.Open())
        {
            // The server's write lock held from the read through the switch, so no write lands there unseen (M.ORCH-T2301).
            using var held = source.BeginTransaction();
            OrchestratorServer.Lock(source, held);
            var tables = OrchestratorServer.Tables.Select(t => (t.Table, Rows: Rows(source, held, t.Table, t.Table == "state" ? NotVolatile : null))).ToList();
            local.Write((target, tx) =>
            {
                foreach (var (table, rows) in tables)
                {
                    Sql.Run(target, tx, table == "state" ? $"DELETE FROM state WHERE {NotVolatile};" : $"DELETE FROM {table};");
                    foreach (var row in rows) Insert(target, tx, table, row);
                    copied.Add(new Copied(table, rows.Count));
                }
            }, dump: false);
            if (configure) OrchestratorServer.Configure(null);
            held.Rollback();
        }
        try { local.WriteDump(local.Dump()); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        return copied;
    }

    /// <summary>Each table's row count on SQL Server and in the file (0 for a file retired or never made, which this doesn't
    /// create), for <c>orchestrator db status</c>.</summary>
    public static IReadOnlyList<(string Table, long? Server, long Local)> Counts(OrchestratorDb local, string? connection)
    {
        using var file = File.Exists(local.Path) ? local.Open() : null;
        using DbConnection? server = connection is null ? null : new OrchestratorServer(connection).Open();
        return [.. OrchestratorServer.Tables.Select(t => (t.Table,
            server is null ? (long?)null : Count(server, null, t.Table, t.Table == "state" ? NotVolatile : null),
            file is null ? 0 : Count(file, null, t.Table, t.Table == "state" ? NotVolatile : null)))];
    }

    // ---- retiring the SQLite files once SQL Server is the store (M.ORCH-T5097) ----

    /// <summary>One table's rows moved from a SQLite file into SQL Server: from <paramref name="Source"/> (its rows matching
    /// <paramref name="Where"/>) into <paramref name="Target"/>, under this machine's key when <paramref name="AddMachine"/>
    /// (the file's table has no <c>machine</c> column). A row with the same <paramref name="Keys"/> already on the server is kept
    /// unless the file's is newer by <paramref name="Newer"/> (an expression over the columns, <c>{0}</c> their prefix: none for
    /// the server's row, <c>@</c> for the file's); null keeps the server's. No keys (an identity id the file's own) matches a row
    /// on every column but the id, so a second run adds none twice.</summary>
    private sealed record Move(string Source, string Target, string[]? Keys, string? Newer, string? Where = null, bool AddMachine = true);

    /// <summary>Every row only a SQLite file holds once SQL Server is configured: the machine's own tables
    /// (<see cref="OrchestratorServer.MachineTables"/>), its <see cref="OrchestratorDb.Local"/> state rows (machine_state), and
    /// <c>term_audit</c>, the local file's until then. The settings, assignments and saved state in the file are the server's
    /// copies (<see cref="OrchestratorDb.Mirrored"/> until M.ORCH-T5096), never moved back: one gone from the server was deleted.</summary>
    private static Move[] Moves =>
    [
        new("state", "machine_state", ["machine", "name"], "{0}written_at", "name IN (" + string.Join(", ", OrchestratorDb.Local.Select(n => "'" + n.Replace("'", "''", StringComparison.Ordinal) + "'")) + ")"),
        new("leases", "leases", ["machine", "name"], "{0}taken_at"),
        new("gate_events", "gate_events", null, null),
        new("subagent_slots", "subagent_slots", null, null),
        new("subagent_wants", "subagent_wants", ["machine", "cli", "gate_pid"], "{0}touched_at"),
        new("cli_marks", "cli_marks", ["machine", "kind", "pid"], "{0}written_at"),
        new("session_states", "session_states", ["machine", "session_id"], "{0}written_at"),
        new("resources", "resources", ["machine", "kind", "path"], "COALESCE({0}released_utc, {0}created_utc)", AddMachine: false),
        new("agent_messages", "agent_messages", ["id"], "COALESCE({0}read_utc, '')"),
        new("term_audit", "term_audit", ["id"], null, AddMachine: false),
    ];

    /// <summary>
    /// With SQL Server configured for the live database, moves every row still only in <c>data/orchestrator.db</c> and
    /// <c>orchestrator.local.db</c> (<see cref="Moves"/>) into it under this machine's key, in one transaction holding the
    /// server's write lock, then renames each file aside to <c>*.retired-&lt;stamp&gt;</c> (never deleted; <c>orchestrator db back</c>
    /// is the rollback). Re-runnable: a row already there is matched by its key (or, keyless, by its columns), the newer copy
    /// kept. Past <paramref name="limit"/> it throws <see cref="TimeoutException"/> with nothing changed. Returns a line per file
    /// saying what it moved; none when there's no server or no file.
    /// </summary>
    public static IReadOnlyList<string> RetireFiles(OrchestratorDb live, TimeSpan limit)
    {
        if (live.Server is not { } server) return [];
        string[] files = [.. new[] { live.Path, live.LocalPath }.Where(File.Exists)];
        if (files.Length == 0) return [];
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var moved = files.ToDictionary(f => f, _ => new SortedDictionary<string, (long Read, long Written)>(StringComparer.Ordinal));
        // Opened first: its schema brought up to date (the machine-keyed tables made, M.ORCH-T5094) before a row goes in.
        using (var target = server.Open())
        {
            using var tx = target.BeginTransaction();
            OrchestratorServer.Lock(target, tx);
            foreach (var path in files)
            {
                using var source = new OrchestratorDb(path).Open();
                foreach (var move in Moves)
                {
                    var rows = Rows(source, null, move.Source, move.Where);
                    long written = 0;
                    foreach (var row in rows)
                    {
                        if (clock.Elapsed > limit)
                            throw new TimeoutException($"moving {path}'s rows into {server.Describe()} took over {limit.TotalSeconds:0}s; nothing was changed.");
                        written += MoveRow(target, tx, move, row);
                    }
                    if (rows.Count > 0) moved[path][move.Target] = (rows.Count, written);
                }
            }
            tx.Commit();
        }
        var stamp = DateTime.UtcNow.ToString("yyyyMMdd'T'HHmmss'Z'", System.Globalization.CultureInfo.InvariantCulture);
        var lines = new List<string>();
        foreach (var path in files)
        {
            File.Move(path, $"{path}.retired-{stamp}");
            var counts = moved[path].Count == 0 ? "no rows of its own"
                : string.Join(", ", moved[path].Select(m => $"{m.Key} {m.Value.Written} of {m.Value.Read}"));
            lines.Add($"{Path.GetFileName(path)} retired to {Path.GetFileName(path)}.retired-{stamp} after moving into {server.Describe()}: {counts}");
        }
        return lines;
    }

    /// <summary>Puts one file row in the server per <paramref name="move"/>; 1 when it added or replaced a row, else 0.</summary>
    private static int MoveRow(DbConnection target, DbTransaction tx, Move move, (string Column, object? Value)[] row)
    {
        var columns = row.Where(c => move.Keys is not null || c.Column != "id").ToList();
        if (move.AddMachine) columns.Insert(0, ("machine", OrchestratorDb.MachineKey));
        var parameters = columns.Select(c => ("@" + c.Column, c.Value)).ToArray();
        var insert = $"INSERT INTO {move.Target} ({string.Join(", ", columns.Select(c => Sql.Quote(c.Column)))}) " +
            $"VALUES ({string.Join(", ", columns.Select(c => "@" + c.Column))})";
        static string Same(string column) => $"({Sql.Quote(column)} = @{column} OR ({Sql.Quote(column)} IS NULL AND @{column} IS NULL))";
        if (move.Keys is null)
            return Sql.Run(target, tx, $"IF NOT EXISTS (SELECT 1 FROM {move.Target} WHERE {string.Join(" AND ", columns.Select(c => Same(c.Column)))}) {insert};", parameters) > 0 ? 1 : 0;
        var key = string.Join(" AND ", move.Keys.Select(k => $"{Sql.Quote(k)} = @{k}"));
        var update = move.Newer is null ? "" :
            $"UPDATE {move.Target} SET {string.Join(", ", columns.Where(c => !move.Keys.Contains(c.Column)).Select(c => $"{Sql.Quote(c.Column)} = @{c.Column}"))} " +
            $"WHERE {key} AND {string.Format(System.Globalization.CultureInfo.InvariantCulture, move.Newer, "")} < {string.Format(System.Globalization.CultureInfo.InvariantCulture, move.Newer, "@")};";
        var missing = $"IF NOT EXISTS (SELECT 1 FROM {move.Target} WHERE {key}) BEGIN {insert}; END";
        return Sql.Run(target, tx, update.Length == 0 ? missing : $"{missing} ELSE BEGIN {update} END", parameters) > 0 ? 1 : 0;
    }

    private static string NotVolatile => "name NOT IN (" + string.Join(", ", OrchestratorDb.Volatile.Select(v => "'" + v.Replace("'", "''", StringComparison.Ordinal) + "'")) + ")";

    private static long Count(DbConnection connection, DbTransaction? tx, string table, string? where) =>
        Convert.ToInt64(Sql.Scalar(connection, tx, $"SELECT COUNT(*) FROM {table}{(where is null ? "" : " WHERE " + where)};"), System.Globalization.CultureInfo.InvariantCulture);

    private static List<(string Column, object? Value)[]> Rows(DbConnection connection, DbTransaction? tx, string table, string? where) =>
        Sql.Read(connection, tx, $"SELECT * FROM {table}{(where is null ? "" : " WHERE " + where)};",
            r => Enumerable.Range(0, r.FieldCount).Select(i => (r.GetName(i), r.IsDBNull(i) ? null : r.GetValue(i))).ToArray());

    private static void Insert(DbConnection connection, DbTransaction tx, string table, (string Column, object? Value)[] row) =>
        Sql.Run(connection, tx,
            $"INSERT INTO {table} ({string.Join(", ", row.Select(c => Sql.Quote(c.Column)))}) VALUES ({string.Join(", ", row.Select((_, i) => "@p" + i))});",
            [.. row.Select((c, i) => ("@p" + i, c.Value))]);
}
