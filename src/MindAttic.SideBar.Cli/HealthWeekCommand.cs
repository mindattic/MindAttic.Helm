using System.ComponentModel;
using System.Data.Common;
using System.Globalization;
using Microsoft.Data.SqlClient;
using Microsoft.Data.Sqlite;
using MindAttic.SideBar;
using MindAttic.SideBar.Activity;
using MindAttic.SideBar.Health;
using MindAttic.SideBar.Settings;
using Spectre.Console;
using Spectre.Console.Cli;

/// <summary>
/// <c>orchestrator health --week</c> (M.ORCH-T2367, week-run evidence): for the last 7 days, read from the MindAttic.Log table the
/// Orchestrator already writes, how often the headless daemon started, how often its loop died, and how often the dashboard crashed
/// (and how often it contained a UI-thread exception). Reads only. Since M.ORCH-T2826 also this machine's unexpected daemon exits (a
/// start with no clean-stop marker after the one before it) and, from the daemon's kept health rows, the peak working set of the daemon
/// and the dashboard, the peak commit charge and the lowest free RAM. Since M.ORCH-T5036 the table is the engine store's in SQL Server
/// when one is configured (<see cref="OrchestratorLog.ServerConnection"/>), else the standalone file.
/// </summary>
internal sealed class HealthWeekCommand : Command<HealthWeekCommand.Settings>
{
    public sealed class Settings : CommandSettings
    {
        [CommandOption("--week")]
        [Description("Report the last 7 days (the only window there is so far).")]
        public bool Week { get; init; }

        [CommandOption("--days <DAYS>")]
        [Description("Days to look back (default 7).")]
        public int? Days { get; init; }
    }

    /// <summary>One figure: its name, its count (null when there is no source) and where it was read from.</summary>
    internal sealed record Figure(string Name, string? Value, string Source)
    {
        public Figure(string name, long? count, string source) : this(name, count?.ToString(CultureInfo.InvariantCulture), source) { }
    }

    public override int Execute(CommandContext context, Settings settings)
    {
        var days = Math.Clamp(settings.Days ?? 7, 1, 365);
        var since = DateTime.UtcNow.AddDays(-days);
        var limits = new JsonStore().TryLoadSettings(out var loaded) ? loaded : new OrchestratorSettings();
        var figures = OrchestratorLog.ServerConnection is { } server
            ? ReadServer(server, since, limits.LeakGrowthMbPerDay, limits.LeakGrowthHandlesPerDay)
            : Read(OrchestratorLog.DbPath, since, limits.LeakGrowthMbPerDay, limits.LeakGrowthHandlesPerDay);
        var table = new Table().AddColumn("Last " + days + " days").AddColumn("Value").AddColumn("Source");
        foreach (var f in figures)
            table.AddRow(Markup.Escape(f.Name), f.Value is null ? "[grey]no source[/]" : Markup.Escape(f.Value), Markup.Escape(f.Source));
        AnsiConsole.Write(table);
        return 0;
    }

    /// <summary>Message templates counted, by figure (as Daemon/DaemonHost and the dashboard's App write them).</summary>
    internal static readonly (string Name, string Template)[] Counted =
    [
        ("Daemon starts", HealthRecord.StartTemplate),
        ("Daemon loop deaths (restarted in-process)", HealthEvents.LoopDeathTemplate),
        ("Dashboard crashes", HealthEvents.DashboardCrashTemplate),
        ("Dashboard UI exceptions contained", HealthEvents.UiExceptionTemplate),
        ("CLI command crashes", HealthEvents.CliCrashTemplate),
    ];

    internal static IReadOnlyList<Figure> Read(string dbPath, DateTime sinceUtc) => Read(dbPath, sinceUtc, 200, 5000);

    internal static IReadOnlyList<Figure> Read(string dbPath, DateTime sinceUtc, double leakMbPerDay, double leakHandlesPerDay) =>
        Read(File.Exists(dbPath) ? new SqliteConnection($"Data Source={dbPath};Mode=ReadOnly;Pooling=False") : null, sinceUtc, leakMbPerDay, leakHandlesPerDay);

    /// <summary><see cref="Read(string, DateTime, double, double)"/> from the engine store's log table in SQL Server.</summary>
    internal static IReadOnlyList<Figure> ReadServer(string connectionString, DateTime sinceUtc, double leakMbPerDay, double leakHandlesPerDay) =>
        Read(new SqlConnection(connectionString), sinceUtc, leakMbPerDay, leakHandlesPerDay);

    private static IReadOnlyList<Figure> Read(DbConnection? connection, DateTime sinceUtc, double leakMbPerDay, double leakHandlesPerDay)
    {
        var figures = new List<Figure>();
        try
        {
            connection?.Open();
            var src = connection is null ? null : Source.For(connection, sinceUtc);
            var counts = new Dictionary<string, long>();
            if (connection is not null)
            {
                using var cmd = connection.CreateCommand();
                cmd.CommandTimeout = QuerySeconds;
                var names = Counted.Select((c, i) => "@t" + i).ToArray();
                cmd.CommandText = $"SELECT MessageTemplate, COUNT(*) FROM {src!.Sql} WHERE TimestampUtc >= @cut AND MessageTemplate IN ({string.Join(", ", names)}) GROUP BY MessageTemplate;";
                Add(cmd, "@cut", Cut(connection, sinceUtc));
                src.Bind(cmd);
                for (var i = 0; i < Counted.Length; i++) Add(cmd, names[i], Counted[i].Template);
                using var r = cmd.ExecuteReader();
                while (r.Read()) counts[r.GetString(0)] = Convert.ToInt64(r.GetValue(1), CultureInfo.InvariantCulture);
            }
            foreach (var (name, template) in Counted)
                figures.Add(connection is null
                    ? new Figure(name, (string?)null, "MindAttic.Log database not found")
                    : new Figure(name, counts.GetValueOrDefault(template), "MindAttic.Log"));
            if (connection is not null) figures.AddRange(Kept(connection, src!, sinceUtc, leakMbPerDay, leakHandlesPerDay));
        }
        catch (DbException ex)
        {
            figures.Add(new Figure("Log read failed: " + ex.Message, (string?)null, "MindAttic.Log"));
        }
        catch (InvalidOperationException ex)
        {
            figures.Add(new Figure("Log read failed: " + ex.Message, (string?)null, "MindAttic.Log"));
        }
        finally { connection?.Dispose(); }

        return figures;
    }

    /// <summary>Where the figures are read from. On SQL Server, <see cref="HealthEvents"/>' small table, plus the shared log table only for
    /// the stretch before that table existed, bounded on both ends by the indexed <c>TimestampUtc</c> and at most <see cref="LegacyDays"/>
    /// long, so no read scans the whole log (M.ORCH-T5376). In the standalone SQLite file, the log table.</summary>
    internal sealed class Source
    {
        public string Sql { get; private init; } = "MindAttic_Log";
        private DateTime? legacyFrom, tableStart;

        public void Bind(DbCommand cmd)
        {
            if (legacyFrom is null) return;
            Add(cmd, "@legacyFrom", legacyFrom.Value);
            Add(cmd, "@tableStart", tableStart!.Value);
        }

        public static Source For(DbConnection connection, DateTime cut)
        {
            if (connection is not SqlConnection server) return new Source();
            HealthEvents.Ensure(server);
            DateTime? first;
            using (var cmd = server.CreateCommand())
            {
                cmd.CommandText = $"SELECT MIN(TimestampUtc) FROM dbo.{HealthEvents.TableName};";
                first = cmd.ExecuteScalar() is DateTime t ? t : null;
            }
            var start = first ?? DateTime.UtcNow;
            var from = start.AddDays(-LegacyDays) > cut ? start.AddDays(-LegacyDays) : cut;
            var legacy = from < start;
            var table = $"SELECT TimestampUtc, MachineName, MessageTemplate, PropertiesJson FROM dbo.{HealthEvents.TableName} WHERE TimestampUtc >= @cut";
            var old = $"SELECT TimestampUtc, MachineName, MessageTemplate, PropertiesJson FROM MindAttic_Log WHERE TimestampUtc >= @legacyFrom AND TimestampUtc < @tableStart";
            return new Source
            {
                Sql = legacy ? $"({table} UNION ALL {old}) AS L" : $"({table}) AS L",
                legacyFrom = legacy ? from : null,
                tableStart = legacy ? start : null,
            };
        }
    }

    /// <summary>The most days before <see cref="HealthEvents"/>' table began that the shared log table is read for.</summary>
    private const int LegacyDays = 1;

    /// <summary>How long one read of the log may run: the table holds millions of rows.</summary>
    private const int QuerySeconds = 600;

    private static bool IsServer(DbConnection connection) => connection is SqlConnection;

    /// <summary>The cutoff as the table keeps its times: <c>datetime2</c> on SQL Server, ISO-8601 text in the SQLite file.</summary>
    private static object Cut(DbConnection connection, DateTime sinceUtc) =>
        IsServer(connection) ? sinceUtc : sinceUtc.ToString("o", CultureInfo.InvariantCulture);

    /// <summary>A row's <c>TimestampUtc</c> as a UTC time, or null when it doesn't parse.</summary>
    private static DateTime? Time(DbDataReader r, int i) =>
        r.GetValue(i) is DateTime t ? DateTime.SpecifyKind(t, DateTimeKind.Utc)
        : DateTime.TryParse(r.GetString(i), CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var at) ? at.ToUniversalTime() : null;

    /// <summary>A JSON property of <c>PropertiesJson</c> as a whole number, in the connection's own SQL.</summary>
    private static string Json(DbConnection connection, string key) =>
        IsServer(connection) ? $"TRY_CAST(JSON_VALUE(PropertiesJson, '$.{key}') AS FLOAT)" : $"CAST(json_extract(PropertiesJson, '$.{key}') AS INTEGER)";

    private static void Add(DbCommand cmd, string name, object value)
    {
        var p = cmd.CreateParameter();
        p.ParameterName = name;
        p.Value = value;
        cmd.Parameters.Add(p);
    }

    /// <summary>This machine's figures from the daemon's kept rows (M.ORCH-T2826): unexpected daemon exits and the health rows' peaks
    /// and lows since <paramref name="cut"/>.</summary>
    private static IEnumerable<Figure> Kept(DbConnection connection, Source src, DateTime cut, double leakMbPerDay, double leakHandlesPerDay)
    {
        const string source = "MindAttic.Log, this machine";
        // A start whose previous start had no clean stop after it. Only starts after the first clean stop on record count, so the
        // history from before the marker existed doesn't read as crashes.
        var exits = 0L;
        string? last = null;
        var server = IsServer(connection);
        var marked = false;
        using (var cmd = connection.CreateCommand())
        {
            cmd.CommandTimeout = QuerySeconds;
            cmd.CommandText = $"SELECT TimestampUtc, MessageTemplate FROM {src.Sql} WHERE MachineName = @m AND MessageTemplate IN (@start, @stop) ORDER BY TimestampUtc;";
            src.Bind(cmd);
            if (server) Add(cmd, "@cut", new DateTime(2000, 1, 1)); // the stops' history before the window still decides whether the marker exists
            Add(cmd, "@m", Environment.MachineName);
            Add(cmd, "@start", HealthRecord.StartTemplate);
            Add(cmd, "@stop", HealthRecord.CleanStopTemplate);
            using var r = cmd.ExecuteReader();
            while (r.Read())
            {
                var (at, template) = (Time(r, 0), r.GetString(1));
                if (template == HealthRecord.StartTemplate && last == HealthRecord.StartTemplate && marked && at >= cut) exits++;
                if (template == HealthRecord.CleanStopTemplate) marked = true;
                last = template;
            }
        }
        yield return new Figure("Daemon unexpected exits", marked ? exits : (long?)null, marked ? source : "no clean-stop marker logged yet");

        using var peaks = connection.CreateCommand();
        peaks.CommandTimeout = QuerySeconds;
        peaks.CommandText = $"""
            SELECT COUNT(*),
                   MAX({Json(connection, "DaemonMb")}),
                   MAX({Json(connection, "DashboardMb")}),
                   MAX({Json(connection, "CommitPercent")}),
                   MIN({Json(connection, "FreeRamMb")})
            FROM {src.Sql} WHERE TimestampUtc >= @cut AND MachineName = @m AND MessageTemplate = @t;
            """;
        src.Bind(peaks);
        Add(peaks, "@cut", Cut(connection, cut));
        Add(peaks, "@m", Environment.MachineName);
        Add(peaks, "@t", HealthRecord.SampleTemplate);
        using var p = peaks.ExecuteReader();
        p.Read();
        var samples = Convert.ToInt64(p.GetValue(0), CultureInfo.InvariantCulture);
        string? At(int i, Func<long, string> say) => samples == 0 || p.IsDBNull(i) ? null : say(Convert.ToInt64(p.GetValue(i), CultureInfo.InvariantCulture));
        var from = samples == 0 ? "no health samples kept yet" : $"{source}, {samples:N0} health samples";
        var daemon = At(1, v => $"{v:N0} MB");
        var dashboard = At(2, v => $"{v:N0} MB");
        yield return new Figure("Peak working set, daemon / dashboard", daemon is null ? null : $"{daemon} / {dashboard ?? "-"}", from);
        yield return new Figure("Peak commit charge", At(3, v => $"{v}%"), from);
        yield return new Figure("Lowest free RAM", At(4, v => $"{v / 1024.0:0.0} GB"), from);
        p.Close();

        foreach (var f in Growth(connection, src, cut, leakMbPerDay, leakHandlesPerDay)) yield return f;
    }

    /// <summary>The process groups whose sample properties carry per-process figures (M.ORCH-T3187), as HealthRecord names them.</summary>
    private static readonly string[] Groups = ["Daemon", "Dashboard", "Gateway", "TermHost"]; // legacy runtime name, kept so live CLIs and v163 peers keep working

    /// <summary>Per process group, the growth per day (<see cref="LeakTrend.SlopePerDay"/>) of its largest process's private MB and
    /// handles over the health rows since <paramref name="cut"/> (M.ORCH-T3189), flagged when it reaches the settings' leak thresholds.
    /// A row without the group's properties (an old row) is skipped; a group with no slope (under a day of rows) shows "-".</summary>
    internal static IEnumerable<Figure> Growth(DbConnection connection, Source src, DateTime cut, double leakMbPerDay, double leakHandlesPerDay)
    {
        const string source = "MindAttic.Log, this machine, health samples";
        var rows = new List<(DateTime Time, string Json)>();
        using (var cmd = connection.CreateCommand())
        {
            cmd.CommandTimeout = QuerySeconds;
            cmd.CommandText = $"SELECT TimestampUtc, PropertiesJson FROM {src.Sql} WHERE TimestampUtc >= @cut AND MachineName = @m AND MessageTemplate = @t ORDER BY TimestampUtc;";
            src.Bind(cmd);
            Add(cmd, "@cut", Cut(connection, cut));
            Add(cmd, "@m", Environment.MachineName);
            Add(cmd, "@t", HealthRecord.SampleTemplate);
            using var r = cmd.ExecuteReader();
            while (r.Read())
                if (!r.IsDBNull(1) && Time(r, 0) is { } at)
                    rows.Add((at, r.GetString(1)));
        }

        foreach (var group in Groups)
            foreach (var (suffix, unit, label, threshold) in new[] { ("PrivateMbMax", "MB/day", "private MB", leakMbPerDay), ("HandlesMax", "handles/day", "handles", leakHandlesPerDay) })
            {
                var points = new List<(DateTime Time, double Value)>();
                foreach (var (at, json) in rows)
                    if (Number(json, group + suffix) is { } v) points.Add((at, v));
                var name = $"Growth per day, {group} {label} (largest process)";
                if (points.Count == 0) { yield return new Figure(name, (string?)null, "no samples with the per-process figures yet"); continue; }
                var slope = LeakTrend.SlopePerDay(points);
                if (slope is null) { yield return new Figure(name, "-", $"{source}, {points.Count:N0} rows, under a day of them"); continue; }
                var flag = LeakTrend.IsLeaking(points, threshold) ? $" LEAK (past {threshold:N0} {unit})" : "";
                yield return new Figure(name, $"{slope.Value:+0.#;-0.#;0} {unit}{flag}", $"{source}, {points.Count:N0} rows");
            }
    }

    private static double? Number(string json, string key)
    {
        try
        {
            using var doc = System.Text.Json.JsonDocument.Parse(json);
            return doc.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object
                && doc.RootElement.TryGetProperty(key, out var e) && e.ValueKind == System.Text.Json.JsonValueKind.Number && e.TryGetDouble(out var d) ? d : null;
        }
        catch (System.Text.Json.JsonException) { return null; }
    }
}
