using MindAttic.Helm.Sessions;
using MindAttic.Helm.Term;
using MindAttic.Helm.Ui.Dashboard.Tabs;

namespace MindAttic.Helm.Ui.Dashboard;

/// <summary>Answers CLI tab <paramref name="TabId"/>'s question from the sidebar (M.ORCH-T5129): <paramref name="Yes"/> presses
/// Enter, taking the highlighted first choice (Yes); no presses Escape, declining. Refused unless the CLI is asking; whether the
/// keys were sent.</summary>
public sealed record CliAnswerCommand(string TabId, bool Yes)
{
    public const string Name = "cmd.cli.answer";
}

/// <summary>A quick reply from the sidebar (M.ORCH-T5129): types <paramref name="Text"/> into CLI tab <paramref name="TabId"/>
/// and presses Enter, straight away, whether it is asking or idle (the prompt queue waits for idle and never answers a
/// question). Refused while it is busy; whether it was sent.</summary>
public sealed record CliReplyCommand(string TabId, string Text)
{
    public const string Name = "cmd.cli.reply";
}

public static partial class CliWindows
{
    /// <summary>The longest quick reply, in characters.</summary>
    internal const int ReplyMaxLength = 4000;

    private static void AddInput(DashboardCommands commands, DashboardModel model)
    {
        commands.Declare<CliAnswerCommand, bool>(CliAnswerCommand.Name, "A sidebar CLI's Yes or No: Enter or Escape to its question (M.ORCH-T5129)",
            p => string.IsNullOrWhiteSpace(p.TabId) ? ["A tab is needed."] : []);
        commands.Handle<CliAnswerCommand, bool>(CliAnswerCommand.Name, (p, ct) =>
            SendKeysAsync(model, p.TabId, AnswerRefusal(model.Tabs.Get(p.TabId)), AnswerKeys(p.Yes), submit: false, ct));
        commands.Declare<CliReplyCommand, bool>(CliReplyCommand.Name, "A sidebar CLI's quick reply: text then Enter (M.ORCH-T5129)",
            p => ReplyProblems(p.TabId, p.Text));
        commands.Handle<CliReplyCommand, bool>(CliReplyCommand.Name, (p, ct) =>
            SendKeysAsync(model, p.TabId, ReplyRefusal(model.Tabs.Get(p.TabId)), ReplyText(p.Text), submit: true, ct));
    }

    /// <summary>The keys an answer presses: Enter takes the highlighted first choice, Escape declines.</summary>
    internal static string AnswerKeys(bool yes) => yes ? "\r" : "\u001b";

    /// <summary>Why <paramref name="tab"/> can't be answered, or null when it can: it must be this machine's terminal CLI and
    /// asking. Anything else is refused, above all a busy CLI, which Escape would interrupt.</summary>
    internal static string? AnswerRefusal(TabEntry? tab) =>
        tab is null ? "no such tab"
        : tab.Node is not null ? $"it runs on {tab.Node}"
        : tab.Kind != TabKind.Terminal ? "it isn't a terminal CLI"
        : tab.Status != TabState.Asking ? "it isn't asking anything"
        : null;

    /// <summary>Why <paramref name="tab"/> can't take a quick reply, or null when it can: this machine's terminal CLI, asking or
    /// idle (typing into a busy one would land in the middle of its work).</summary>
    internal static string? ReplyRefusal(TabEntry? tab) =>
        tab is null ? "no such tab"
        : tab.Node is not null ? $"it runs on {tab.Node}"
        : tab.Kind != TabKind.Terminal ? "it isn't a terminal CLI"
        : tab.Status is TabState.Asking or TabState.Idle ? null
        : "it's working; reply once it's idle or asking";

    /// <summary>The checks a quick reply's parameters must pass.</summary>
    internal static string[] ReplyProblems(string? tabId, string? text) =>
        string.IsNullOrWhiteSpace(tabId) ? ["A tab is needed."]
        : string.IsNullOrWhiteSpace(text) ? ["Some text is needed."]
        : text.Length > ReplyMaxLength ? [$"At most {ReplyMaxLength} characters."]
        : [];

    /// <summary>A quick reply as it is typed: one line, its line breaks turned to spaces (a break would submit early), trimmed.</summary>
    internal static string ReplyText(string text) =>
        string.Join(' ', text.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries).Select(part => part.Trim()).Where(part => part.Length > 0));

    private static async Task<bool> SendKeysAsync(DashboardModel model, string tabId, string? refusal, string text, bool submit, CancellationToken ct)
    {
        var log = OrchestratorLog.For("Dashboard");
        if (refusal is not null)
        {
            log.Warning("Keys to CLI {Tab:l} not sent: {Why:l}", tabId, refusal);
            return false;
        }
        if (TermSessions.Get(tabId) is not { } record)
        {
            log.Warning("Keys to CLI {Tab:l} not sent: it has no host here", tabId);
            return false;
        }
        var pipe = string.IsNullOrWhiteSpace(record.Pipe) ? TermProtocol.PipeName(record.Id) : record.Pipe;
        var sent = await TermHostInput.SendAsync(pipe, text, submit, ct).ConfigureAwait(false);
        log.Information("Keys to CLI {Tab:l}: {What:l}", tabId, sent ? (submit ? "reply sent" : "answer sent") : "its host couldn't be reached");
        return sent;
    }
}
