using NUnit.Framework;
using CoreCliWindows = MindAttic.SideBar.Ui.Dashboard.CliWindows;

namespace MindAttic.SideBar.Tests;

/// <summary>The hover preview's lines (M.ORCH-T5127): the last non-blank screen lines, trailing spaces cut, in screen order.</summary>
[TestFixture]
public sealed class CliPeekTests
{
    [Test]
    public void The_last_lines_that_arent_blank_are_kept_in_screen_order()
    {
        string[] screen = ["one", "", "two   ", "   ", "three", "four", ""];
        Assert.That(CoreCliWindows.PeekLines(screen, 3), Is.EqualTo(new[] { "two", "three", "four" }));
    }

    [Test]
    public void Fewer_lines_than_asked_for_are_all_kept() =>
        Assert.That(CoreCliWindows.PeekLines(["a", "b"], 8), Is.EqualTo(new[] { "a", "b" }));

    [Test]
    public void A_blank_screen_or_a_count_of_none_gives_nothing()
    {
        Assert.That(CoreCliWindows.PeekLines(["", "  "], 8), Is.Empty);
        Assert.That(CoreCliWindows.PeekLines(["a"], 0), Is.Empty);
        Assert.That(CoreCliWindows.PeekLines(["a"], -1), Is.Empty);
    }

    [Test]
    public void Leading_spaces_are_kept_so_indented_output_still_lines_up() =>
        Assert.That(CoreCliWindows.PeekLines(["  indented  "], 1), Is.EqualTo(new[] { "  indented" }));

    [Test]
    public void The_preview_shows_eight_lines() => Assert.That(CoreCliWindows.PeekLineCount, Is.EqualTo(8));
}
