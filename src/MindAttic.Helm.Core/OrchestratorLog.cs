using Microsoft.Data.Sqlite;
using MindAttic.Log;
using MindAttic.Log.Extensions;
using MindAttic.Log.Migration;
using MindAttic.Log.Schema;
using MindAttic.Helm.Settings;
using MindAttic.Vault.Paths;
using Serilog;
using Serilog.Core;

namespace MindAttic.Helm;

/// <summary>
/// Wires MindAttic.Log, the workspace's one logging schema, for every orchestrator process: its own
/// standalone <c>MindAttic.Log.db</c> under Vault's shared roaming root (Phase 2, MindAttic.Log
/// 3.0.0 — see its docs/BIBLE.md §1.1), since the orchestrator has no database of its own. The
/// daemon, the dashboard and one-off CLI runs share the file (the sink waits out other writers'
/// locks), and each entry is tagged with its <c>Component</c>. Browse it with MindAttic.Log.Reader.
/// </summary>
public static class OrchestratorLog
{
    /// <summary>The application name the log entries are written under and the log database is named for.</summary>
    public const string Application = "MindAttic.Orchestrator";

    /// <summary>Phase 1's rolled-file directory — kept only so <see cref="Start"/> can migrate any
    /// history left there into the new standalone database.</summary>
    public static string Directory { get; } = Path.Combine(Platform.Paths.PlatformPaths.Current.LocalFolder, "logs");

    /// <summary>The log database every orchestrator process writes (open it with MindAttic.Log.Reader).</summary>
    public static string DbPath => VaultPaths.LoggingDbPath(Application);

    /// <summary>Points the static <see cref="Serilog.Log"/> at MindAttic.Log, tagging entries with <paramref name="component"/>, after moving any Phase 1 rolled files into the database. Call once, at the entry point.
    /// Its entries go under the Orchestrator's name, the engine's for good (M.ORCH-T4969).</summary>
    public static void Start(string component)
    {
        var dbPath = DbPath;
        StartWith(component, () => MigrateRolled(dbPath), config => config.WriteToMindAtticLog(new MindAtticLogOptions
        {
            Application = Application,
            DbPath = dbPath,
        }), Console.Error);
    }

    /// <summary>Whether the log database could be opened at <see cref="Start"/>; false while the process runs on the silent fallback.</summary>
    public static bool Available { get; private set; } = true;

    /// <summary><see cref="Start"/>'s body, its migration and sink passed in: a sink that can't load (e_sqlite3 missing or locked while a
    /// deploy replaces the files, a locked or unreadable database) leaves the process on a silent logger with one line on
    /// <paramref name="error"/>, never kills it (M.ORCH-T3544: the gateway's ui follow crashed in a loop mid-deploy). Returns
    /// <see cref="Available"/>.</summary>
    internal static bool StartWith(string component, Action migrate, Func<LoggerConfiguration, LoggerConfiguration> sink, TextWriter error)
    {
        try
        {
            migrate();
            // M.ORCH-T3716: every entry passes RedactingLogSink before the sink, so no secret reaches the database.
            var inner = sink(new LoggerConfiguration().MinimumLevel.Information()).CreateLogger();
            // Fully qualified: inside MindAttic.Orchestrator, a bare "Log" means the MindAttic.Log namespace.
            Serilog.Log.Logger = new LoggerConfiguration().MinimumLevel.Information().Enrich.WithProperty("Component", component)
                .WriteTo.Sink(new RedactingLogSink(inner)).CreateLogger();
            return Available = true;
        }
        catch (Exception ex) when (CantLog(ex))
        {
            Serilog.Log.Logger = new LoggerConfiguration().Enrich.WithProperty("Component", component).CreateLogger();
            try { error.WriteLine($"MindAttic.Orchestrator: logging is off for this run, the log database can't be opened ({ex.GetBaseException().Message})"); }
            catch (IOException) { }
            return Available = false;
        }
    }

    /// <summary>A failure opening the log database that the process should outlive.</summary>
    internal static bool CantLog(Exception ex) =>
        ex is TypeInitializationException or DllNotFoundException or BadImageFormatException or SqliteException or IOException or UnauthorizedAccessException
        || (ex is System.Reflection.TargetInvocationException { InnerException: { } inner } && CantLog(inner));

    // Phase 2: carry forward any rows left in Phase 1's rolled MindAttic.Log.<yyyy-MM>.db
    // files (LogFileRoller is retired), then remove the now-empty rolled files. Idempotent and
    // a clean no-op on every later run.
    private static void MigrateRolled(string dbPath)
    {
        if (!System.IO.Directory.Exists(Directory)) return;
        foreach (var rolledFile in System.IO.Directory.GetFiles(Directory, "MindAttic.Log.*.db"))
        {
            MindAtticLogMigrator.MigrateFromSqliteAsync(rolledFile, dbPath, dropSource: true)
                .GetAwaiter().GetResult();
            SqliteConnection.ClearAllPools();
            try { File.Delete(rolledFile); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
    }

    /// <summary>A logger whose entries land in the log's Category column as <paramref name="category"/>.</summary>
    public static ILogger For(string category) => Serilog.Log.ForContext(Constants.SourceContextPropertyName, category);

    /// <summary>Deletes log entries older than <paramref name="keepDays"/> (the library's own retention is a fixed 365 days, so
    /// the Vault setting <c>LogKeepDays</c> trims it shorter; M.ORCH-T1611). Returns rows deleted; 0 when keepDays is 0 or the
    /// database is busy or missing. Freed pages are reused by later inserts, so the file stops growing.
    /// M.ORCH-T5026: it deletes in batches of <c>LogPruneBatchRows</c>, each its own transaction, for at most
    /// <c>LogPruneMaxSeconds</c> (the rest waits for the next prune), so one huge DELETE no longer fills the WAL or holds the write
    /// lock; it makes sure the TimestampUtc index exists, waits <c>LogBusyTimeoutMs</c> for other writers, caps the WAL kept after
    /// a checkpoint at <c>LogWalLimitMb</c> and ends with <c>wal_checkpoint(TRUNCATE)</c>, so the WAL file shrinks back.</summary>
    public static int Prune(int keepDays, DateTime nowUtc, OrchestratorSettings? s = null)
    {
        s ??= new OrchestratorSettings();
        if (!Available || !File.Exists(DbPath)) return 0;
        try
        {
            using var connection = new SqliteConnection(new SqliteConnectionStringBuilder
            {
                DataSource = DbPath,
                Pooling = false,
                DefaultTimeout = Math.Max(1, (s.LogBusyTimeoutMs + 999) / 1000),
            }.ToString());
            connection.Open();
            Execute(connection, $"PRAGMA busy_timeout = {Math.Max(0, s.LogBusyTimeoutMs)}; PRAGMA journal_size_limit = {Math.Max(0L, s.LogWalLimitMb) * 1024 * 1024};");
            Execute(connection, $"CREATE INDEX IF NOT EXISTS IX_{LogSchema.TableName}_TimestampUtc ON {LogSchema.TableName}(TimestampUtc);");
            var deleted = 0;
            if (keepDays > 0)
            {
                using var cmd = connection.CreateCommand();
                cmd.CommandText = $"DELETE FROM {LogSchema.TableName} WHERE rowid IN (SELECT rowid FROM {LogSchema.TableName} WHERE TimestampUtc < $cut LIMIT $batch);";
                cmd.Parameters.AddWithValue("$cut", nowUtc.AddDays(-Math.Min(keepDays, 36500)).ToString("o", System.Globalization.CultureInfo.InvariantCulture));
                cmd.Parameters.AddWithValue("$batch", Math.Max(1, s.LogPruneBatchRows));
                var clock = System.Diagnostics.Stopwatch.StartNew();
                int rows;
                do
                {
                    rows = cmd.ExecuteNonQuery();
                    deleted += rows;
                }
                while (rows >= Math.Max(1, s.LogPruneBatchRows) && clock.Elapsed < OrchestratorSettings.SecondsSpan(s.LogPruneMaxSeconds));
            }
            try { Execute(connection, "PRAGMA wal_checkpoint(TRUNCATE);"); }
            catch (SqliteException) { }
            return deleted;
        }
        catch (Exception ex) when (ex is SqliteException or IOException or UnauthorizedAccessException) { return 0; }
    }

    private static void Execute(SqliteConnection connection, string sql)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        cmd.ExecuteNonQuery();
    }

    /// <summary>Flushes and closes the log; call once, at exit.</summary>
    public static void Stop() => Serilog.Log.CloseAndFlush();
}
