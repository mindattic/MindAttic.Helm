using MindAttic.SideBar.Ui.Dashboard.Tabs;
using NUnit.Framework;
using CoreCliWindows = MindAttic.SideBar.Ui.Dashboard.CliWindows;

namespace MindAttic.SideBar.Tests;

/// <summary>Answering and replying from the sidebar (M.ORCH-T5129): which CLIs may take keys, and what is typed.</summary>
[TestFixture]
public sealed class CliInputTests
{
    private static TabEntry Tab(TabState status, TabKind kind = TabKind.Terminal, string? node = null) =>
        new("t1", kind, "SideBar", status, null, "a", Node: node);

    [Test]
    public void Yes_presses_enter_and_no_presses_escape()
    {
        Assert.That(CoreCliWindows.AnswerKeys(true), Is.EqualTo("\r"));
        Assert.That(CoreCliWindows.AnswerKeys(false), Is.EqualTo("\u001b"));
    }

    [Test]
    public void Only_an_asking_terminal_cli_on_this_machine_can_be_answered()
    {
        Assert.That(CoreCliWindows.AnswerRefusal(Tab(TabState.Asking)), Is.Null);
        Assert.That(CoreCliWindows.AnswerRefusal(null), Is.EqualTo("no such tab"));
        Assert.That(CoreCliWindows.AnswerRefusal(Tab(TabState.Asking, node: "omni")), Is.EqualTo("it runs on omni"));
        Assert.That(CoreCliWindows.AnswerRefusal(Tab(TabState.Asking, TabKind.Chat)), Is.EqualTo("it isn't a terminal CLI"));
    }

    [Test]
    public void A_busy_cli_is_never_answered_because_escape_would_interrupt_its_work()
    {
        foreach (var status in new[] { TabState.Busy, TabState.Idle, TabState.Goal, TabState.Locked, TabState.Disabled })
            Assert.That(CoreCliWindows.AnswerRefusal(Tab(status)), Is.EqualTo("it isn't asking anything"), status.ToString());
    }

    [Test]
    public void A_reply_goes_to_an_asking_or_idle_cli_but_never_a_busy_one()
    {
        Assert.That(CoreCliWindows.ReplyRefusal(Tab(TabState.Asking)), Is.Null);
        Assert.That(CoreCliWindows.ReplyRefusal(Tab(TabState.Idle)), Is.Null);
        Assert.That(CoreCliWindows.ReplyRefusal(Tab(TabState.Busy)), Does.StartWith("it's working"));
        Assert.That(CoreCliWindows.ReplyRefusal(Tab(TabState.Idle, node: "omni")), Is.EqualTo("it runs on omni"));
        Assert.That(CoreCliWindows.ReplyRefusal(null), Is.EqualTo("no such tab"));
    }

    [Test]
    public void A_reply_needs_a_tab_and_some_text_within_the_limit()
    {
        Assert.That(CoreCliWindows.ReplyProblems("t1", "go on"), Is.Empty);
        Assert.That(CoreCliWindows.ReplyProblems("", "go on"), Is.EqualTo(new[] { "A tab is needed." }));
        Assert.That(CoreCliWindows.ReplyProblems("t1", "   "), Is.EqualTo(new[] { "Some text is needed." }));
        Assert.That(CoreCliWindows.ReplyProblems("t1", new string('x', CoreCliWindows.ReplyMaxLength)), Is.Empty);
        Assert.That(CoreCliWindows.ReplyProblems("t1", new string('x', CoreCliWindows.ReplyMaxLength + 1)), Has.Length.EqualTo(1));
    }

    [Test]
    public void A_reply_is_typed_as_one_line_so_a_break_cant_submit_it_early()
    {
        Assert.That(CoreCliWindows.ReplyText("  yes, go on  "), Is.EqualTo("yes, go on"));
        Assert.That(CoreCliWindows.ReplyText("first\r\n\r\n  second\nthird "), Is.EqualTo("first second third"));
    }

    [Test]
    public void A_reply_carries_no_control_keys_so_it_cant_cancel_the_prompt_or_break_out_of_a_paste()
    {
        Assert.That(CoreCliWindows.ReplyText("go\u0003 on"), Is.EqualTo("go on"));
        Assert.That(CoreCliWindows.ReplyText("a\u001b[201~b"), Is.EqualTo("a [201~b"));
        Assert.That(CoreCliWindows.ReplyText("tab\there"), Is.EqualTo("tab here"));
        Assert.That(CoreCliWindows.ReplyProblems("t1", "\u001b\u0003"), Is.EqualTo(new[] { "Some text is needed." }));
    }
}
