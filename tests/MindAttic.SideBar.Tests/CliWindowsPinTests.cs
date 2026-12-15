using NUnit.Framework;
using CoreCliWindows = MindAttic.SideBar.Ui.Dashboard.CliWindows;

namespace MindAttic.SideBar.Tests;

/// <summary>Pinned CLIs and Arrange (M.ORCH-T5144): the grid fills the largest part of the screen the pinned windows leave free,
/// or another screen when they cover the one in use; a CLI brought on screen takes an unpinned slot (M.ORCH-T5143).</summary>
[TestFixture]
public sealed class CliWindowsPinTests
{
    private static readonly (int Left, int Top, int Right, int Bottom) Screen = (0, 0, 3840, 2160);

    [Test]
    public void Nothing_pinned_leaves_the_whole_work_area()
    {
        Assert.That(CoreCliWindows.LargestFree(Screen, []), Is.EqualTo(Screen));
    }

    [Test]
    public void Two_pinned_windows_side_by_side_on_the_left_leave_the_right_of_the_screen()
    {
        var free = CoreCliWindows.LargestFree(Screen, [(0, 0, 960, 2160), (960, 0, 1920, 2160)]);

        Assert.That(free, Is.EqualTo((1920, 0, 3840, 2160)));
    }

    [Test]
    public void A_pinned_window_in_a_corner_leaves_the_larger_band_beside_it()
    {
        // 1000 x 1000 in the top-left: the band right of it (2840 x 2160) beats the band below it (3840 x 1160).
        Assert.That(CoreCliWindows.LargestFree(Screen, [(0, 0, 1000, 1000)]), Is.EqualTo((1000, 0, 3840, 2160)));
    }

    [Test]
    public void A_pinned_window_reaching_past_the_screen_is_cut_to_it()
    {
        Assert.That(CoreCliWindows.LargestFree(Screen, [(-8, -8, 1928, 2168)]), Is.EqualTo((1928, 0, 3840, 2160)));
    }

    [Test]
    public void A_covered_screen_has_nothing_free()
    {
        Assert.That(CoreCliWindows.LargestFree(Screen, [(0, 0, 1920, 2160), (1920, 0, 3840, 2160)]), Is.Null);
    }

    [Test]
    public void A_pinned_window_on_another_screen_changes_nothing_here()
    {
        Assert.That(CoreCliWindows.FreeArea([Screen, (3840, 0, 5760, 1080)], [(3840, 0, 5760, 1080)]), Is.EqualTo(Screen));
    }

    [Test]
    public void When_the_pinned_windows_cover_the_screen_in_use_the_free_screen_is_used()
    {
        var other = (Left: 3840, Top: 0, Right: 5760, Bottom: 1080);

        var area = CoreCliWindows.FreeArea([Screen, other], [(0, 0, 1920, 2160), (1920, 0, 3840, 2160)]);

        Assert.That(area, Is.EqualTo(other));
    }

    [Test]
    public void A_sliver_left_between_pinned_windows_counts_as_covered()
    {
        var other = (Left: 3840, Top: 0, Right: 5760, Bottom: 1080);

        var area = CoreCliWindows.FreeArea([Screen, other], [(0, 0, 1900, 2160), (1940, 0, 3840, 2160)]);

        Assert.That(area, Is.EqualTo(other));
    }

    [Test]
    public void Every_screen_covered_gives_no_free_area()
    {
        Assert.That(CoreCliWindows.FreeArea([Screen], [Screen]), Is.Null);
    }

    [Test]
    public void A_3x1_grid_in_the_free_area_lays_three_narrow_windows_beside_the_pinned_ones()
    {
        var free = CoreCliWindows.LargestFree(Screen, [(0, 0, 960, 2160), (960, 0, 1920, 2160)])!.Value;

        var cells = Enumerable.Range(0, 3).Select(i => CoreCliWindows.GridCell(free.Left, free.Top, free.Right, free.Bottom, 3, 1, i)).ToList();

        Assert.That(cells, Is.EqualTo(new[] { (1920, 0, 2560, 2160), (2560, 0, 3200, 2160), (3200, 0, 3840, 2160) }));
    }

    private static readonly HashSet<string> NonePinned = [];

    [Test]
    public void A_fresh_arrangement_gives_up_its_last_cell_first()
    {
        var slots = new[] { ("a", 0L), ("b", 0L), ("c", 0L) };

        Assert.That(CoreCliWindows.PickSlot(slots, NonePinned, _ => true), Is.EqualTo(2));
    }

    [Test]
    public void A_pinned_cli_never_gives_up_its_slot()
    {
        var slots = new[] { ("a", 0L), ("b", 0L), ("c", 0L) };

        Assert.That(CoreCliWindows.PickSlot(slots, new HashSet<string> { "c" }, _ => true), Is.EqualTo(1));
        Assert.That(CoreCliWindows.PickSlot(slots, new HashSet<string> { "a", "b", "c" }, _ => true), Is.EqualTo(-1));
    }

    [Test]
    public void A_slot_whose_window_has_gone_is_taken_first()
    {
        var slots = new[] { ("a", 0L), ("b", 5L), ("c", 0L) };

        Assert.That(CoreCliWindows.PickSlot(slots, NonePinned, tab => tab != "b"), Is.EqualTo(1));
    }

    [Test]
    public void Slots_are_taken_in_turn_the_one_given_longest_ago_first()
    {
        var slots = new[] { ("a", 0L), ("b", 2L), ("c", 1L) };

        Assert.That(CoreCliWindows.PickSlot(slots, NonePinned, _ => true), Is.EqualTo(0));
        Assert.That(CoreCliWindows.PickSlot([("a", 3L), ("b", 2L), ("c", 1L)], NonePinned, _ => true), Is.EqualTo(2));
    }

    [Test]
    public void No_arrangement_has_no_slot()
    {
        Assert.That(CoreCliWindows.PickSlot([], NonePinned, _ => true), Is.EqualTo(-1));
    }
}
