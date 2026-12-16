using MindAttic.SideBar.Term;
using MindAttic.SideBar.Ui.Dashboard;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>A CLI's name kept the same in its tree node and in the CLI (M.ORCH-T5247): which terminal titles are names, the line
/// typed into a Claude CLI to rename it, and which CLIs get one.</summary>
[TestFixture]
public sealed class CliTitlesTests
{
    [TestCase("◐ BCODA rewrite", "BCODA rewrite")]
    [TestCase("◑ Locked account lock icon after Ultra", "Locked account lock icon after Ultra")]
    [TestCase("✳ Fix the pin", "Fix the pin")]
    [TestCase("⠂ Working on it", "Working on it")]
    [TestCase("Plain name", "Plain name")]
    [TestCase("  Spaced  ", "Spaced")]
    [TestCase("3 tickets left", "3 tickets left")]
    public void A_title_is_its_name_without_the_status_mark(string title, string name)
    {
        Assert.That(CliTitles.NameOf(title), Is.EqualTo(name));
    }

    [TestCase(null)]
    [TestCase("")]
    [TestCase("   ")]
    [TestCase("✳ Claude Code")]
    [TestCase("Claude Code")]
    [TestCase("◐ claude code")]
    [TestCase("✳")]
    public void Claude_Codes_default_title_and_an_empty_one_are_no_name(string? title)
    {
        Assert.That(CliTitles.NameOf(title), Is.Null);
    }

    [Test]
    public void The_rename_line_is_one_line_so_it_submits_nothing_else()
    {
        Assert.That(CliTitles.RenameLine("New name"), Is.EqualTo("/rename New name"));
        Assert.That(CliTitles.RenameLine("two\nlines\r\nhere "), Is.EqualTo("/rename two lines here"));
    }

    [Test]
    public void Only_a_Claude_CLI_is_sent_a_rename()
    {
        Assert.That(CliTitles.IsClaude(new TermSessionRecord { CommandLine = @"C:\Users\x\.local\bin\claude.exe --resume" }), Is.True);
        Assert.That(CliTitles.IsClaude(new TermSessionRecord { CommandLine = "codex" }), Is.False);
        Assert.That(CliTitles.IsClaude(new TermSessionRecord { CommandLine = "claude.exe", IsMenu = true }), Is.False);
    }
}

/// <summary>The pinned sidebar's app bar (M.ORCH-T5246): its strip of the screen and the window handle it's given.</summary>
[TestFixture]
public sealed class SidebarDockTests
{
    [Test]
    public void Docked_right_the_strip_is_the_screens_right_edge()
    {
        // M.ORCH-T5301.
        Assert.That(SidebarDock.RightStrip((0, 0, 3600, 1440), 360), Is.EqualTo((3240, 0, 3600, 1440)));
        Assert.That(SidebarDock.IsRight("right"), Is.True);
        Assert.That(SidebarDock.IsRight(null), Is.False);
    }

    [Test]
    public void The_window_grows_by_the_invisible_border_so_what_shows_fills_the_strip()
    {
        // Windows' invisible resize border: 7px left, right and bottom, none on top (M.ORCH-T5259).
        var grown = SidebarDock.Grow((0, 0, 360, 1400), (7, 0, 353, 1393), (0, 0, 360, 1400));
        Assert.That(grown, Is.EqualTo((-7, 0, 367, 1407)));
    }

    [Test]
    public void A_window_with_no_invisible_border_is_left_at_the_strip()
    {
        Assert.That(SidebarDock.Grow((0, 0, 360, 1400), (0, 0, 360, 1400), (0, 0, 360, 1400)), Is.EqualTo((0, 0, 360, 1400)));
    }

    [Test]
    public void The_strip_is_the_screens_left_edge_full_height()
    {
        Assert.That(SidebarDock.Strip((0, 0, 1920, 1040), 360), Is.EqualTo((0, 0, 360, 1040)));
        Assert.That(SidebarDock.Strip((-1920, 0, 0, 1080), 540), Is.EqualTo((-1920, 0, -1380, 1080)));
    }

    [Test]
    public void The_strip_is_never_wider_than_the_screen_or_empty()
    {
        Assert.That(SidebarDock.Strip((0, 0, 300, 800), 360), Is.EqualTo((0, 0, 300, 800)));
        Assert.That(SidebarDock.Strip((0, 0, 1920, 1080), 0), Is.EqualTo((0, 0, 1, 1080)));
    }

    [TestCase("1234", 1234L)]
    [TestCase("18446744073709551615", -1L)]
    public void A_handle_is_its_decimal_text(string text, long value)
    {
        Assert.That(SidebarDock.ParseHandle(text), Is.EqualTo((IntPtr)value));
    }

    [TestCase(null)]
    [TestCase("")]
    [TestCase("0")]
    [TestCase("not a number")]
    [TestCase("-5")]
    public void No_handle_is_none(string? text)
    {
        Assert.That(SidebarDock.ParseHandle(text), Is.Null);
    }
}
