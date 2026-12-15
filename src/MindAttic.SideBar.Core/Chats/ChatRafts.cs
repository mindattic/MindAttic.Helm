using System.Diagnostics;
using System.Text.Json;
using System.Text.Json.Nodes;
using MindAttic.SideBar.Sessions;
using Serilog.Events;

namespace MindAttic.SideBar.Chats;

/// <summary>An open Claude chat as a life raft needs it from <c>chats.json</c>: where it runs, on which login, and its session.</summary>
public sealed record RaftableChat(string ChatId, string Cwd, string Title, string Login, string SessionId, string? AgentId);

/// <summary>
/// Chat life rafts (M.ORCH-T4894): when the Orchestrator crashes (<see cref="UiHostAlive"/>), the daemon's life rafts open a
/// TermViewer for each hosted CLI, but a chat has no console. So each open Claude chat that has a session becomes a hosted CLI
/// first: the chat is closed in ChatHost (or, with ChatHost gone too, marked closed in its index, so a restarted ChatHost doesn't
/// bring it back beside the raft), and its Claude session resumes in a TermHost on the same login and folder, which the life
/// rafts then show. Once a UI is back, <see cref="Ui.Dashboard.CliToChat.KeepAsChats"/> turns it into a chat again. A Codex,
/// Antigravity or Kimi chat, an elevated one (a raft can't answer a UAC prompt unseen) and one that never started a session
/// stay as they are.
/// </summary>
public static class ChatRafts
{
    /// <summary>Rafts every open Claude chat; how many became hosted CLIs.</summary>
    public static int Raft(SessionControl control, Action<LogEventLevel, string> say, string? dataFolder = null)
    {
        var rafted = 0;
        foreach (var chat in Raftable(dataFolder))
        {
            try
            {
                if (!Close(chat.ChatId, dataFolder))
                {
                    say(LogEventLevel.Warning, $"chat rafts: {chat.Title} ({chat.ChatId}) stays a chat: ChatHost runs but wouldn't close it");
                    continue;
                }
                var login = chat.Login.Length == 0 ? new Scheduling.Dispatcher.TabLogin(null, null)
                    : Scheduling.Dispatcher.LoginOf(chat.Login);
                if (login is null)
                {
                    say(LogEventLevel.Warning, $"chat rafts: {chat.Title} ({chat.ChatId}) closed but not resumed: {chat.Login} isn't signed in here");
                    continue;
                }
                var name = Path.GetFileName(Path.TrimEndingDirectorySeparator(chat.Cwd)) is { Length: > 0 } folder ? folder : chat.Title;
                var request = control.RepoPaneRequest(name, chat.Cwd, Providers.Claude, null, login.ConfigDir, login.Email, chat.AgentId,
                    resumeSession: chat.SessionId);
                var id = Term.TermProtocol.NewSessionId();
                TermPaneFile.Write(id, request);
                try { TermLauncher.Start(TermLaunchSpec.From(request) with { Id = id }); }
                catch (InvalidOperationException)
                {
                    TermPaneFile.Delete(id);
                    throw;
                }
                rafted++;
                say(LogEventLevel.Information, $"chat rafts: {chat.Title} ({chat.ChatId}) resumes its session as hosted CLI {id}");
            }
            catch (Exception ex) when (ex is not OutOfMemoryException)
            {
                say(LogEventLevel.Warning, $"chat rafts: {chat.Title} ({chat.ChatId}) not rafted: {ex.Message}");
            }
        }
        return rafted;
    }

    /// <summary>Every open Claude chat in <c>chats.json</c> with a session to resume, not elevated.</summary>
    public static IReadOnlyList<RaftableChat> Raftable(string? dataFolder = null)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllBytes(ChatIndexFile.PathOf(dataFolder)));
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return [];
            List<RaftableChat> chats = [];
            foreach (var e in doc.RootElement.EnumerateArray())
            {
                if (e.ValueKind != JsonValueKind.Object) continue;
                if (Str(e, "closedAt") is not null || Str(e, "provider") is { Length: > 0 }) continue;
                if (e.TryGetProperty("elevated", out var elevated) && elevated.ValueKind == JsonValueKind.True) continue;
                if (Str(e, "chatId") is not { Length: > 0 } id || Str(e, "cwd") is not { Length: > 0 } cwd) continue;
                if (Str(e, "sdkSessionId") is not { Length: > 0 } session || !Guid.TryParse(session, out _)) continue;
                chats.Add(new(id, cwd, Str(e, "title") ?? id, Str(e, "login") ?? "", session, Str(e, "agentId")));
            }
            return chats;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { return []; }
    }

    /// <summary>Closes chat <paramref name="chatId"/> in ChatHost; with no ChatHost running, marks it closed in the index instead.
    /// False when ChatHost runs but couldn't be asked.</summary>
    private static bool Close(string chatId, string? dataFolder)
    {
        try
        {
            Task.Run(() => ChatHostDirect.CloseAsync(chatId)).GetAwaiter().GetResult();
            return true;
        }
        catch (Exception ex) when (ex is IOException or InvalidOperationException or System.Net.WebSockets.WebSocketException
            or OperationCanceledException or InvalidDataException or UnauthorizedAccessException)
        {
            if (ChatHostRunning()) return false;
            return MarkClosed(chatId, dataFolder);
        }
    }

    private static bool ChatHostRunning()
    {
        var processes = MindAttic.SideBar.Platform.SideBarNames.Both(Path.GetFileNameWithoutExtension(ChatHostLaunches.ExeName)).SelectMany(Process.GetProcessesByName).ToArray();
        foreach (var p in processes) p.Dispose();
        return processes.Length > 0;
    }

    /// <summary>Sets <c>closedAt</c> on <paramref name="chatId"/> in a ChatHost-less index, written whole and swapped in as
    /// ChatHost writes it.</summary>
    internal static bool MarkClosed(string chatId, string? dataFolder = null)
    {
        var file = ChatIndexFile.PathOf(dataFolder);
        try
        {
            if (JsonNode.Parse(File.ReadAllText(file)) is not JsonArray chats) return false;
            var hit = false;
            foreach (var chat in chats.OfType<JsonObject>())
            {
                if (chat["chatId"]?.GetValue<string>() != chatId) continue;
                chat["closedAt"] = DateTime.UtcNow.ToString("O", System.Globalization.CultureInfo.InvariantCulture);
                hit = true;
            }
            if (!hit) return false;
            var temp = file + ".raft.tmp";
            File.WriteAllText(temp, chats.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
            File.Move(temp, file, overwrite: true);
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException) { return false; }
    }

    private static string? Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
}
