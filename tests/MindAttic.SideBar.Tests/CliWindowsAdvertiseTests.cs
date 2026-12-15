using NUnit.Framework;
using CoreCliWindows = MindAttic.SideBar.Ui.Dashboard.CliWindows;

namespace MindAttic.SideBar.Tests;

/// <summary>Showing where focus went (M.ORCH-T5235): where the pointer lands on a just-focused CLI window, and how its ring fades
/// in and out.</summary>
[TestFixture]
public sealed class CliWindowsAdvertiseTests
{
    [Test]
    public void The_pointer_lands_in_the_middle_across_over_the_input_line_near_the_bottom()
    {
        Assert.That(CoreCliWindows.PointerSpot(100, 0, 1100, 800), Is.EqualTo((600, 800 - CoreCliWindows.PointerInset)));
    }

    [Test]
    public void On_a_short_window_the_pointer_rises_a_quarter_of_its_height_at_most()
    {
        Assert.That(CoreCliWindows.PointerSpot(0, 0, 400, 100), Is.EqualTo((200, 75)));
    }

    [TestCase(0.0)]
    [TestCase(0.5)]
    [TestCase(1.0)]
    public void The_ring_is_unseen_at_the_start_between_pulses_and_at_the_end(double t)
    {
        Assert.That(CoreCliWindows.FlashAlpha(t, 2), Is.EqualTo(0));
    }

    [TestCase(0.25)]
    [TestCase(0.75)]
    public void The_ring_is_solid_at_the_height_of_each_pulse(double t)
    {
        Assert.That(CoreCliWindows.FlashAlpha(t, 2), Is.EqualTo(255));
    }
}
