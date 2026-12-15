namespace MindAttic.SideBar.Ui.Dashboard.Chats;

/// <summary>
/// Which of ChatHost's open chats are dead weight (M.ORCH-T5146). A chat that a life raft turned into a hosted CLI and
/// <see cref="CliToChat"/> turned back into a chat is a new chat over the same Claude session; when the old one stayed open, the
/// sidebar listed both, idle, though only one is the CLI. So among open chats resuming the same Claude session
/// (<see cref="ChatInfo.SdkSessionId"/>), one is kept: a running or waiting one, else the one active last (its newest event),
/// else the one ChatHost lists last (made last). Every other idle twin is <see cref="Redundant"/>, and once it has been so for
/// <see cref="Settings.OrchestratorSettings.StaleChatGraceSeconds"/> (<see cref="Due"/>) UiHost closes it in ChatHost: archived,
/// its transcript kept and <c>chat.reopen</c> still bringing it back. A running or waiting chat, and a chat with no session yet,
/// is never redundant; nothing is swept unless ChatHost just answered <c>chat.list</c>.
/// <para>A lone chat that does nothing is <see cref="Unused"/> (M.ORCH-T5215): idle, with no event (a message sent, a turn, a
/// reply) for <see cref="Settings.OrchestratorSettings.IdleChatCloseMinutes"/>, counted from no earlier than UiHost first listed it,
/// so a chat a save-state restore or the crash fallback opened and nobody used since goes too, and nothing is closed in the first
/// such span after UiHost starts. It is closed the same way.</para>
/// <para>Both are the safety net, not the fix: <see cref="CliToChat"/> brings a session's open chat back instead of making a twin
/// (M.ORCH-T5151), so a twin appears only when that couldn't happen (ChatHost refused a close, or a chat was made some other way).</para>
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

    /// <summary>The idle chats in <paramref name="listed"/> quiet for at least <paramref name="after"/> as of <paramref name="nowUtc"/>,
    /// each with why. A chat is quiet since its newest event (<paramref name="lastActivity"/>, ISO 8601 UTC) or since UiHost first
    /// listed it (<paramref name="firstSeen"/>; none counts as now), whichever is later. Zero or less closes nothing.</summary>
    internal static IReadOnlyDictionary<string, string> Unused(IReadOnlyList<ChatInfo> listed, IReadOnlyDictionary<string, string> lastActivity,
        IReadOnlyDictionary<string, DateTime> firstSeen, DateTime nowUtc, TimeSpan after)
    {
        var unused = new Dictionary<string, string>(StringComparer.Ordinal);
        if (after <= TimeSpan.Zero) return unused;
        foreach (var chat in listed.Where(c => !IsLive(c)))
        {
            var active = ActiveAt(lastActivity, chat.ChatId);
            var seen = firstSeen.TryGetValue(chat.ChatId, out var at) ? at : nowUtc;
            if (nowUtc - (active > seen ? active : seen) < after) continue;
            unused[chat.ChatId] = active == DateTime.MinValue
                ? $"idle with nothing sent or done in it since UiHost first listed it {Minutes(nowUtc - seen)} ago"
                : $"idle with nothing sent or done in it for {Minutes(nowUtc - active)} (last at {active:u})";
        }
        return unused;
    }

    private static string Minutes(TimeSpan span) => $"{(int)span.TotalMinutes} min";

    /// <summary>Whether ChatHost has <paramref name="chat"/> mid-turn or waiting on the person.</summary>
    internal static bool IsLive(ChatInfo chat) => ChatsModel.StatusOf(chat.State) != Contract.ChatStatus.Idle;

    private static DateTime ActiveAt(IReadOnlyDictionary<string, string> lastActivity, string chatId) =>
        At(lastActivity.GetValueOrDefault(chatId));

    /// <summary>An event time (ISO 8601) as UTC; <see cref="DateTime.MinValue"/> when missing or unreadable.</summary>
    internal static DateTime At(string? at) =>
        DateTime.TryParse(at, System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal, out var parsed)
            ? parsed : DateTime.MinValue;
}
