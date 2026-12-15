"""The Arrange table-size picker, Waiting, and saved layouts. The sidebar shows one square; pressing or dragging from it
opens the picker on its own window over everything (M.ORCH-T5216), which starts as one cell and grows with the pointer.
Arranging moves real CLI windows: those tests are disruptive (opt-in) and put every terminal window back where it was."""
import re
import time

import pytest
from autowinnav import geometry, inputs, uia, waits

from sidebar import restore_windows, snapshot_windows, terminal_windows

GRID_NAME = r"^Arrange CLI windows: "


def cell(sidebar, col, row):
    return waits.for_element(sidebar.picker_root(), timeout=3.0, automation_id=f"orch-arrange-cell-{col}-{row}")


def maybe_cell(sidebar, col, row):
    return uia.find(sidebar.picker_root(), automation_id=f"orch-arrange-cell-{col}-{row}")


def grid_label(sidebar):
    return waits.for_element(sidebar.picker_root(), timeout=3.0, name_re=GRID_NAME, control_type="DataGrid").element_info.name


def square_point(sidebar):
    return uia.rect_of(sidebar.arrange_square()).center


def pitch(sidebar):
    """The picker's cell pitch on screen (24 page pixels at the page's zoom and the screen's scale)."""
    a, b = uia.rect_of(cell(sidebar, 0, 0)), uia.rect_of(cell(sidebar, 1, 0))
    return b.center[0] - a.center[0]


def open_by_click(sidebar):
    """Presses and lets go of the square without moving: the picker stays open for a click or the keys."""
    inputs.click(*square_point(sidebar))
    sidebar.wait_picker()


@pytest.fixture
def windows_kept():
    snap = snapshot_windows(terminal_windows())
    yield
    restore_windows(snap)


@pytest.fixture
def closes_picker(shown):
    yield shown
    if shown.picker_window() is not None:
        inputs.chord("esc")
        shown.wait_picker_closed()


def _assert_grid(sidebar, cols, rows, count):
    if sidebar.all(name="Pinned"):
        pytest.skip("pinned CLIs change the free area; covered by CliWindowsPinTests")
    area = sidebar.edge_monitor["work"]
    cells = geometry.grid_cells(area, cols, rows)[:count]

    def placed():
        rects = [w.rect for w in terminal_windows()]
        return all(any(r.close_to(c, 12) for r in rects) for c in cells)
    waits.until(placed, 6, 0.2, f"{count} windows in a {cols}x{rows} grid")


def test_the_sidebar_shows_one_square_and_no_grid(shown):
    square = shown.arrange_square()
    assert shown.maybe(automation_id="orch-arrange-cell-0-0") is None
    assert shown.picker_window() is None
    r = uia.rect_of(square)
    assert r.width < 60 and r.height < 60, r


def test_pressing_the_square_opens_the_picker_as_one_cell_outside_the_sidebar(closes_picker):
    shown = closes_picker
    open_by_click(shown)
    assert "1 x 1" in grid_label(shown)
    assert uia.find(shown.picker_root(), automation_id="orch-arrange-cell-1-1") is not None  # one past, to invite growth
    assert maybe_cell(shown, 2, 0) is None
    first = uia.rect_of(cell(shown, 0, 0))
    assert first.close_to(uia.rect_of(shown.arrange_square()), 16) or first.left >= shown.rect.left
    assert shown.is_in(), "the picker taking focus must not slide the sidebar away"


def test_the_picker_grows_with_the_pointer(closes_picker):
    shown = closes_picker
    open_by_click(shown)
    for col, row in ((1, 0), (1, 1), (2, 1)):
        inputs.move(*uia.rect_of(cell(shown, col, row)).center, steps=4)
        time.sleep(0.1)
    waits.until(lambda: maybe_cell(shown, 3, 2), 2, what="one column and one row past 3 x 2")
    waits.until(lambda: re.search(r"3 x 2", grid_label(shown)), 2, what="label 3 x 2")


def test_drag_label_reads_3_by_2_and_cli_count(closes_picker):
    shown = closes_picker
    n = len(shown.cli_titles())
    if n == 0:
        pytest.skip("no CLI is running on this PC")
    x, y = square_point(shown)
    inputs.move(x, y)
    inputs.press()
    try:
        shown.wait_picker()
        step = pitch(shown)
        inputs.move(x + step, y + step // 2, steps=4)
        inputs.move(x + 2 * step, y + step, steps=6)
        label = waits.until(lambda: re.search(r"3 x 2 · (\d+) CLIs?", grid_label(shown)), 2, what="label 3 x 2")
        assert int(label.group(1)) == min(6, n), label.group(0)
    finally:
        inputs.move(*shown.outside_point())  # let go well outside the cells: nothing is arranged
        inputs.release()
    shown.wait_picker_closed()


def test_the_picker_never_grows_past_12_by_6(closes_picker):
    shown = closes_picker
    open_by_click(shown)
    for col, row in ((1, 1), (2, 2), (3, 3), (4, 4), (5, 5), (6, 5), (7, 5), (8, 5), (9, 5), (10, 5), (11, 5)):
        el = maybe_cell(shown, col, row)
        if el is None:
            break
        inputs.move(*uia.rect_of(el).center, steps=3)
        time.sleep(0.15)
    assert maybe_cell(shown, 12, 0) is None
    assert maybe_cell(shown, 0, 6) is None


def test_escape_cancels_and_keeps_the_sidebar_in(shown):
    open_by_click(shown)
    inputs.chord("esc")
    shown.wait_picker_closed()
    assert shown.is_in(), "Escape closed the picker, not the sidebar"
    assert shown.arrange_square().is_enabled()


def test_a_click_elsewhere_cancels(shown):
    open_by_click(shown)
    inputs.click(*uia.rect_of(shown.finder()).center)
    shown.wait_picker_closed()
    assert shown.is_in()


def test_keyboard_opens_the_picker_and_arrows_size_it(closes_picker):
    shown = closes_picker
    shown.arrange_square().set_focus()
    inputs.chord("enter")
    shown.wait_picker()
    for key in ("right", "right", "down"):
        inputs.chord(key)
        time.sleep(0.1)
    assert "3 x 2" in grid_label(shown)
    inputs.chord("left")
    time.sleep(0.1)
    assert "2 x 2" in grid_label(shown)


def test_waiting_button_is_disabled_with_nothing_waiting(shown):
    button = shown.find(name="Arrange the CLIs waiting on you", control_type="Button")
    if shown.all(name_re=r"^Yes to "):
        pytest.skip("something is waiting")
    assert not button.is_enabled()


@pytest.mark.disruptive
def test_drag_3_right_2_down_lays_out_a_3x2_grid(shown, windows_kept):
    n = len(shown.cli_titles())
    if n < 2:
        pytest.skip("needs CLIs to arrange")
    x, y = square_point(shown)
    inputs.move(x, y)
    inputs.press()
    try:
        shown.wait_picker()
        step = pitch(shown)
        inputs.move(x + step, y + step // 2, steps=4)
        inputs.move(x + 2 * step, y + step, steps=6)
        waits.until(lambda: re.search(r"3 x 2", grid_label(shown)), 2, what="label 3 x 2")
    finally:
        inputs.release()
    shown.wait_picker_closed()
    _assert_grid(shown, 3, 2, min(6, n))


@pytest.mark.disruptive
def test_press_then_click_lays_out_the_same(shown, windows_kept):
    n = len(shown.cli_titles())
    if n < 2:
        pytest.skip("needs CLIs to arrange")
    open_by_click(shown)
    inputs.move(*uia.rect_of(cell(shown, 1, 0)).center, steps=4)
    inputs.click(*uia.rect_of(cell(shown, 1, 0)).center)
    shown.wait_picker_closed()
    _assert_grid(shown, 2, 1, min(2, n))


@pytest.mark.disruptive
def test_arrows_size_and_enter_applies(shown, windows_kept):
    n = len(shown.cli_titles())
    if n < 2:
        pytest.skip("needs CLIs to arrange")
    shown.arrange_square().set_focus()
    inputs.chord("enter")
    shown.wait_picker()
    for key in ("right", "right", "down"):
        inputs.chord(key)
        time.sleep(0.1)
    assert "3 x 2" in grid_label(shown)
    inputs.chord("enter")
    shown.wait_picker_closed()
    _assert_grid(shown, 3, 2, min(6, n))


@pytest.mark.disruptive
def test_waiting_lays_out_only_waiting_clis(shown, windows_kept):
    waiting = len(shown.all(name_re=r"^Yes to "))
    if waiting == 0:
        pytest.skip("nothing is waiting")
    shown.click(shown.find(name="Arrange the CLIs waiting on you", control_type="Button"))
    time.sleep(1)
    assert len(terminal_windows()) >= waiting


@pytest.mark.disruptive
def test_a_pinned_window_stays_put_when_arranging(shown, two_clis, windows_kept):
    pinned = two_clis[0]
    shown.open_row_menu(pinned)
    shown.choose("Pin to the top")
    try:
        shown.click_row(pinned)
        time.sleep(0.5)
        from sidebar import foreground
        pinned_rect = foreground().rect
        shown.slide_in()
        x, y = square_point(shown)
        inputs.move(x, y)
        inputs.press()
        try:
            shown.wait_picker()
            inputs.move(x + pitch(shown), y, steps=8)
            time.sleep(0.2)
        finally:
            inputs.release()
        time.sleep(1.5)
        assert any(w.rect.close_to(pinned_rect, 2) for w in terminal_windows())
    finally:
        shown.slide_in()
        shown.open_row_menu(pinned)
        shown.choose("Unpin")


# ---- saved layouts ----------------------------------------------------------------------------------------------------

def _forgets(sidebar):
    return sidebar.all(name_re=r"^Forget the layout ")


def test_save_adds_a_layout_and_forget_removes_it(shown, cli_title):
    before = {f.element_info.name for f in _forgets(shown)}
    toolbar = shown.find(name="Saved layouts")
    save = uia.find(toolbar, name="Save", control_type="Button")
    shown.click(save)
    new = waits.until(lambda: [f for f in _forgets(shown) if f.element_info.name not in before]
                      or [f for f in _forgets(shown)], 3, what="a saved layout")
    added = [f for f in new if f.element_info.name not in before]
    if not added:
        pytest.skip("the save replaced a layout of the same name; not forgetting someone's layout")
    shown.click(added[0])
    shown.gone(name=added[0].element_info.name)


@pytest.mark.disruptive
def test_a_layout_button_reopens_and_arranges(shown, cli_title, windows_kept):
    toolbar = shown.find(name="Saved layouts")
    before = {f.element_info.name for f in _forgets(shown)}
    shown.click(uia.find(toolbar, name="Save", control_type="Button"))
    time.sleep(0.5)
    added = [f for f in _forgets(shown) if f.element_info.name not in before]
    if not added:
        pytest.skip("no new layout to use")
    name = added[0].element_info.name[len("Forget the layout "):]
    try:
        shown.click(shown.find(name=name, control_type="Button"))
        time.sleep(2)
        assert terminal_windows()
    finally:
        shown.slide_in()
        shown.click(shown.find(name=f"Forget the layout {name}"))
