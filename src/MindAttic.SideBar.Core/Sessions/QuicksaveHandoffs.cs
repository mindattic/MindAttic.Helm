using System.Text.Json;
using MindAttic.SideBar.Ui.Contract;

namespace MindAttic.SideBar.Sessions;

/// <summary>
/// The pending <c>/quicksave</c> handoffs in this machine's shared registry (M.ORCH-T5385), as the shared runner's
/// <c>prose-agent.ps1 quicksaves</c> lists them: every <c>adjective-animal.json</c> in the registry's root, newest first (a
/// loaded one has moved to <c>consumed</c>). Read for the sidebar's Quicksaves section.
/// </summary>
public static class QuicksaveHandoffs
{
    /// <summary>How many the sidebar lists when the call names no limit.</summary>
    public const int DefaultLimit = 10;

    /// <summary>The longest description shown, as /quicksaves's brochure keeps it.</summary>
    public const int DescriptionLength = 255;

    /// <summary>The registry every login on this machine saves to: <c>MINDATTIC_HANDOFF_REGISTRY</c>, else
    /// <c>%LOCALAPPDATA%\MindAttic\handoffs</c>.</summary>
    public static string Registry =>
        Environment.GetEnvironmentVariable("MINDATTIC_HANDOFF_REGISTRY") is { Length: > 0 } r ? r
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MindAttic", "handoffs");

    /// <summary>The newest <paramref name="limit"/> pending handoffs in <paramref name="registry"/> (this machine's by default);
    /// an unreadable file is skipped.</summary>
    public static IReadOnlyList<QuicksaveHandoff> Pending(int limit = DefaultLimit, string? registry = null)
    {
        registry ??= Registry;
        string[] files;
        try { files = Directory.Exists(registry) ? Directory.GetFiles(registry, "*.json") : []; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return []; }
        var found = new List<(DateTimeOffset At, QuicksaveHandoff Row)>();
        foreach (var file in files)
            if (Read(file) is { } row) found.Add(row);
        return [.. found.OrderByDescending(f => f.At).Take(Math.Max(0, limit)).Select(f => f.Row)];
    }

    /// <summary>Retires the pending handoff <paramref name="code"/> as the shared runner consumes one: moved to
    /// <c>consumed\&lt;code&gt;.&lt;UTC stamp&gt;.json</c> with <c>consumedAt</c> stamped (archived, never deleted), which frees the code.
    /// False when no such handoff is pending (already consumed, or a code that isn't one).</summary>
    public static bool Retire(string code, string? registry = null)
    {
        if (!CodePattern.IsMatch(code)) return false;
        registry ??= Registry;
        var path = Path.Combine(registry, code + ".json");
        if (!File.Exists(path)) return false;
        var consumed = Path.Combine(registry, "consumed");
        Directory.CreateDirectory(consumed);
        var dest = Path.Combine(consumed, $"{code}.{DateTime.UtcNow:yyyyMMdd'T'HHmmssfff'Z'}.json");
        try { File.Move(path, dest); }
        catch (FileNotFoundException) { return false; }
        catch (IOException) when (!File.Exists(path)) { return false; }
        try
        {
            var node = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(dest)) as System.Text.Json.Nodes.JsonObject;
            if (node is not null)
            {
                node["consumedAt"] = DateTime.UtcNow.ToString("o");
                File.WriteAllText(dest, node.ToJsonString(new JsonSerializerOptions { WriteIndented = true }), new System.Text.UTF8Encoding(false));
            }
        }
        catch (Exception ex) when (ex is IOException or JsonException) { }
        return true;
    }

    private static readonly System.Text.RegularExpressions.Regex CodePattern = new("^[a-z]+-[a-z]+$");

    private static (DateTimeOffset, QuicksaveHandoff)? Read(string path)
    {
        try
        {
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var doc = JsonDocument.Parse(stream);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object || Text(root, "code") is not { } code
                || !string.Equals(code, Path.GetFileNameWithoutExtension(path), StringComparison.OrdinalIgnoreCase))
                return null;
            var repo = root.TryGetProperty("repo", out var r) && r.ValueKind == JsonValueKind.Object ? r : default;
            var path0 = repo.ValueKind == JsonValueKind.Object ? Text(repo, "mainRepo") ?? Text(repo, "path") : null;
            if (path0 is null) return null;
            var name = (repo.ValueKind == JsonValueKind.Object ? Text(repo, "name") : null) ?? Path.GetFileName(path0.TrimEnd('\\', '/'));
            var updated = Text(root, "updatedAt") ?? "";
            var at = DateTimeOffset.TryParse(updated, out var parsed) ? parsed : File.GetLastWriteTimeUtc(path);
            var alias = Text(root, "alias");
            return (at, new QuicksaveHandoff(code, name, path0, Describe(Text(root, "description") ?? Text(root, "task") ?? ""),
                Path.GetFullPath(path), at.ToUniversalTime().ToString("o"), alias));
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }

    /// <summary><paramref name="text"/> on one line, cut at a word to <see cref="DescriptionLength"/> characters or fewer.</summary>
    internal static string Describe(string text)
    {
        var line = string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (line.Length <= DescriptionLength) return line;
        var cut = line.LastIndexOf(' ', DescriptionLength - 1);
        return line[..(cut > 0 ? cut : DescriptionLength - 1)].TrimEnd(',', ';', ':') + "…";
    }

    private static string? Text(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s.Trim() : null;
}
