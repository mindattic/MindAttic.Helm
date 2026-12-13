using System.Globalization;

namespace MindAttic.Orchestrator.Ui.Dashboard;

/// <summary>An image pasted or dropped on CLI tab <paramref name="SessionId"/>'s bridge page (M.ORCH-T4900): its media type and
/// its bytes, base64; answers the full path it was saved at, or null.</summary>
public sealed record TermPasteImageCommand(string SessionId, string MediaType, string DataBase64)
{
    public const string Name = "cmd.term.pasteImage";
}

/// <summary>
/// Images for a terminal CLI (owner, 2026-12-12; M.ORCH-T4900). A chat takes a pasted image as an image block; a CLI on a
/// TermHost reads one from a file path typed in its prompt, as Claude Code does. So the bridge page hands the image here, it is
/// saved under <see cref="Folder"/>, and the page puts the path on its input line. Images only (PNG, JPEG, GIF, WebP), at most
/// <see cref="MaxBytes"/>; files older than a day are swept as new ones land.
/// </summary>
public static class TermPaste
{
    /// <summary>The largest image taken.</summary>
    public const int MaxBytes = 20 * 1024 * 1024;

    /// <summary>Where pasted images are kept: the temp folder's MindAttic\Pasted.</summary>
    public static string Folder => Path.Combine(Path.GetTempPath(), "MindAttic", "Pasted");

    private static readonly IReadOnlyDictionary<string, string> Extensions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        ["image/png"] = ".png", ["image/jpeg"] = ".jpg", ["image/gif"] = ".gif", ["image/webp"] = ".webp",
    };

    internal static void Add(DashboardCommands commands) =>
        commands.Handle<TermPasteImageCommand, string?>(TermPasteImageCommand.Name, p => Save(p.SessionId, p.MediaType, p.DataBase64));

    /// <summary>Why <paramref name="p"/> can't be taken, one line each; none when it can.</summary>
    internal static IEnumerable<string> Problems(TermPasteImageCommand p)
    {
        if (string.IsNullOrWhiteSpace(p.SessionId)) yield return "The session is blank.";
        if (!Extensions.ContainsKey(p.MediaType ?? "")) yield return $"Not an image type the CLI takes: \"{p.MediaType}\" (png, jpeg, gif or webp).";
        if (string.IsNullOrEmpty(p.DataBase64)) yield return "The image is empty.";
        else if (p.DataBase64.Length / 4L * 3 > MaxBytes) yield return $"The image is over {MaxBytes / (1024 * 1024)} MB.";
    }

    /// <summary>Saves the image and answers its full path; null, logged, when it isn't one or can't be written.</summary>
    public static string? Save(string sessionId, string mediaType, string dataBase64, string? folder = null)
    {
        var log = OrchestratorLog.For("Dashboard");
        if (!Extensions.TryGetValue(mediaType, out var extension)) return null;
        byte[] bytes;
        try { bytes = Convert.FromBase64String(dataBase64); }
        catch (FormatException) { log.Warning("Paste image for {Session:l}: not base64", sessionId); return null; }
        if (bytes.Length == 0 || bytes.Length > MaxBytes) return null;
        var dir = folder ?? Folder;
        try
        {
            Directory.CreateDirectory(dir);
            Sweep(dir);
            var safe = new string(sessionId.Where(char.IsAsciiLetterOrDigit).Take(32).ToArray());
            var path = Path.Combine(dir, $"{(safe.Length > 0 ? safe : "cli")}-{DateTime.UtcNow.ToString("yyyyMMdd-HHmmss-fff", CultureInfo.InvariantCulture)}{extension}");
            File.WriteAllBytes(path, bytes);
            log.Information("Paste image for {Session:l}: saved {Bytes} bytes as {Path:l}", sessionId, bytes.Length, path);
            return path;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            log.Warning(ex, "Paste image for {Session:l}: couldn't be saved", sessionId);
            return null;
        }
    }

    /// <summary>Deletes pasted images older than a day.</summary>
    private static void Sweep(string dir)
    {
        var cutoff = DateTime.UtcNow.AddDays(-1);
        foreach (var file in Directory.EnumerateFiles(dir))
        {
            try { if (File.GetLastWriteTimeUtc(file) < cutoff) File.Delete(file); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
    }
}
