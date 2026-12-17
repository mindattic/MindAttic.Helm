using System.Data;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Microsoft.Data.SqlClient;
using Serilog.Core;
using Serilog.Events;

namespace MindAttic.SideBar.Activity;

/// <summary>
/// The small table <c>orchestrator health --week</c> reads instead of the shared <c>MindAttic_Log</c> table (M.ORCH-T5376): that
/// table is tens of GB with <c>MessageTemplate</c> as <c>nvarchar(max)</c>, so no read keyed on a template can use an index and the
/// library's schema is not ours to change. As the engine logs one of the few health events (a daemon start or clean stop, a loop
/// death, a crash, a contained UI exception, a health sample) <see cref="Sink"/> also writes it here, in the engine store's own
/// database, with its time, machine and (for a sample) its numeric properties; it is pruned with the log.
/// </summary>
public static class HealthEvents
{
    public const string TableName = "OrchestratorHealthEvents";

    public const string LoopDeathTemplate = "The daemon loop died; starting it again in {Seconds:0}s";
    public const string DashboardCrashTemplate = "Dashboard crashed";
    public const string UiExceptionTemplate = "Dashboard hit an unhandled exception on the UI thread; contained, not crashing the window or its terminals";
    public const string CliCrashTemplate = "orchestrator {Command:l} crashed";

    private static readonly HashSet<string> Tracked =
    [
        HealthRecord.StartTemplate, HealthRecord.CleanStopTemplate, HealthRecord.SampleTemplate,
        LoopDeathTemplate, DashboardCrashTemplate, UiExceptionTemplate, CliCrashTemplate,
    ];

    internal static bool IsTracked(string template) => Tracked.Contains(template);

    /// <summary>Creates the table and its index when missing. Idempotent.</summary>
    public static void Ensure(SqlConnection connection)
    {
        using var cmd = connection.CreateCommand();
        cmd.CommandText = $"""
            IF OBJECT_ID(N'dbo.{TableName}') IS NULL
            BEGIN
                CREATE TABLE dbo.{TableName} (
                    Id bigint IDENTITY(1,1) NOT NULL,
                    TimestampUtc datetime2(3) NOT NULL,
                    MachineName nvarchar(128) NOT NULL,
                    MessageTemplate nvarchar(450) NOT NULL,
                    PropertiesJson nvarchar(max) NULL,
                    CONSTRAINT PK_{TableName} PRIMARY KEY CLUSTERED (TimestampUtc, Id));
                CREATE INDEX IX_{TableName}_Template ON dbo.{TableName} (MessageTemplate, MachineName, TimestampUtc);
            END
            """;
        cmd.ExecuteNonQuery();
    }

    /// <summary>The numeric scalar properties of <paramref name="e"/> as a JSON object, or null when it has none.</summary>
    internal static string? NumbersJson(LogEvent e)
    {
        var buffer = new MemoryStream();
        var any = false;
        using (var w = new Utf8JsonWriter(buffer))
        {
            w.WriteStartObject();
            foreach (var (key, value) in e.Properties)
                if (value is ScalarValue { Value: { } v } && v is int or long or short or byte or uint or ulong or ushort or sbyte or double or float or decimal)
                {
                    w.WriteNumber(key, Convert.ToDouble(v, CultureInfo.InvariantCulture));
                    any = true;
                }
            w.WriteEndObject();
        }
        return any ? Encoding.UTF8.GetString(buffer.ToArray()) : null;
    }

    /// <summary>Passes every event to <paramref name="inner"/> and also keeps the tracked ones in <see cref="TableName"/>. A store that
    /// can't be written never fails the caller.</summary>
    public sealed class Sink(string connectionString, ILogEventSink inner) : ILogEventSink, IDisposable
    {
        private volatile bool ready;

        public void Emit(LogEvent e)
        {
            inner.Emit(e);
            var template = e.MessageTemplate.Text;
            if (!IsTracked(template)) return;
            try
            {
                using var connection = new SqlConnection(connectionString);
                connection.Open();
                if (!ready) { Ensure(connection); ready = true; }
                using var cmd = connection.CreateCommand();
                cmd.CommandText = $"INSERT INTO dbo.{TableName} (TimestampUtc, MachineName, MessageTemplate, PropertiesJson) VALUES (@at, @m, @t, @p);";
                cmd.Parameters.Add("@at", SqlDbType.DateTime2).Value = e.Timestamp.UtcDateTime;
                cmd.Parameters.Add("@m", SqlDbType.NVarChar, 128).Value = Environment.MachineName;
                cmd.Parameters.Add("@t", SqlDbType.NVarChar, 450).Value = template;
                cmd.Parameters.Add("@p", SqlDbType.NVarChar, -1).Value = template == HealthRecord.SampleTemplate && NumbersJson(e) is { } json ? json : DBNull.Value;
                cmd.ExecuteNonQuery();
            }
            catch (Exception ex) when (ex is SqlException or InvalidOperationException) { }
        }

        public void Dispose() => (inner as IDisposable)?.Dispose();
    }
}
