namespace MindAttic.Helm.Ui.Dashboard.Chats;

/// <summary>
/// Which of ChatHost's open chats are dead weight (M.ORCH-T5146). A chat that a life raft turned into a hosted CLI and
/// <see cref="CliToChat"/> turned back into a chat is a new chat over the same Claude session; when the old one stayed open, the
/// sidebar listed both, idle, though only one is the CLI. So among open chats resuming the same Claude session
/// (<see cref="ChatInfo.SdkSessionId"/>), one is kept: a running or waiting one, else the one active last (its newest event),
/// else the one ChatHost lists last (made last). Every other idle twin is <see cref="Redundant"/>, and once it has been so for
/// <see cref="Settings.OrchestratorSettings.StaleChatGraceSeconds"/> (<see cref="Due"/>) UiHost closes it in ChatHost: archived,
/// its transcript kept and <c>chat.reopen</c> still bringing it back. A running or waiting chat, and a chat with no session yet,
/// is never redundant; nothing is swept unless ChatHost just answered <c>chat.list</c>.
/// </summary>
public static class ChatSweep
{
    /// <summary>The redundant chats in <paramref name="listed"/> (ChatHost's <c>chat.list</c>, in its order), each with why;
    /// <paramref name="lastActivity"/> is each chat's newest event time (ISO 8601 UTC) when known.</summary>
    internal static IReadOnlyDictionary<string, string> Redundant(IReadOnlyList<ChatInfo> listed, IReadOnlyDictionary<string, string> lastActivity)
    {
        var redundant = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var twins in listed.Select((chat, index) => (Chat: chat, Index: index))
            .Where(c => !string.IsNullOrWhiteSpace(c.Chat.SdkSessionId))
            .GroupBy(c => c.Chat.SdkSessionId!, StringComparer.Ordinal)
            .Where(g => g.Count() > 1))
        {
            var keeper = twins
                .OrderByDescending(c => IsLive(c.Chat))
                .ThenByDescending(c => ActiveAt(lastActivity, c.Chat.ChatId))
                .ThenByDescending(c => c.Index)
                .First().Chat;
            foreach (var (chat, _) in twins)
                if (chat.ChatId != keeper.ChatId && !IsLive(chat))
                    redundant[chat.ChatId] = $"chat {keeper.ChatId} ({keeper.Title}) resumes the same Claude session {chat.SdkSessionId}";
        }
        return redundant;
    }

    /// <summary>The chats of <paramref name="redundant"/> that have been redundant for at least <paramref name="grace"/> as of
    /// <paramref name="nowUtc"/>. <paramref name="since"/> holds when each was first seen redundant: a chat no longer redundant
    /// is dropped from it, a newly redundant one starts at <paramref name="nowUtc"/>, and a due one is dropped as it is answered.
    /// A grace of zero or less sweeps nothing.</summary>
    internal static IReadOnlyList<string> Due(IReadOnlyDictionary<string, string> redundant, IDictionary<string, DateTime> since, DateTime nowUtc, TimeSpan grace)
    {
        foreach (var gone in since.Keys.Where(id => !redundant.ContainsKey(id)).ToList()) since.Remove(gone);
        foreach (var id in redundant.Keys) since.TryAdd(id, nowUtc);
        if (grace <= TimeSpan.Zero) return [];
        var due = since.Where(kv => nowUtc - kv.Value >= grace).Select(kv => kv.Key).Order(StringComparer.Ordinal).ToList();
        foreach (var id in due) since.Remove(id);
        return due;
    }

    /// <summary>Whether ChatHost has <paramref name="chat"/> mid-turn or waiting on the person.</summary>
    private static bool IsLive(ChatInfo chat) => ChatsModel.StatusOf(chat.State) != Contract.ChatStatus.Idle;

    private static DateTime ActiveAt(IReadOnlyDictionary<string, string> lastActivity, string chatId) =>
        lastActivity.TryGetValue(chatId, out var at) && DateTime.TryParse(at, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out var parsed)
            ? parsed : DateTime.MinValue;
}
