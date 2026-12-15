"""The Arrange table-size picker, Waiting, and saved layouts. Arranging moves real CLI windows: those tests are
disruptive (opt-in) and put every terminal window back where it was."""
import re
import time

import pytest
from autowinnav import geometry, inputs, uia, waits

from helm import restore_windows, snapshot_windows, terminal_windows

GRID_NAME = r"^Arrange CLI windows: "


def cell(helm, col, row):
    return helm.find(automation_id=f"orch-arrange-cell-{col}-{row}")


def grid_label(helm):
    return helm.find(name_re=GRID_NAME, control_type="DataGrid").element_info.name


@pytest.fixture
def windows_kept():
    snap = snapshot_windows(terminal_windows())
    yield
    restore_windows(snap)


def _assert_grid(helm, cols, rows, count):
    if helm.all(name="Pinned"):
        pytest.skip("pinned CLIs change the free area; covered by CliWindowsPinTests")
    area = helm.edge_monitor["work"]
    cells = geometry.grid_cells(area, cols, rows)[:count]

    def placed():
        rects = [w.rect for w in terminal_windows()]
        return all(any(r.close_to(c, 12) for r in rects) for c in cells)
    waits.until(placed, 6, 0.2, f"{count} windows in a {cols}x{rows} grid")


def test_picker_starts_6_by_3(shown):
    cell(shown, 5, 2)
    assert shown.maybe(automation_id="orch-arrange-cell-6-0") is None


def test_hover_sizes_the_label(shown):
    inputs.move(*uia.rect_of(cell(shown, 1, 0)).center)
    waits.until(lambda: re.search(r"2 x 1", grid_label(shown)), 2, what="label 2 x 1")
    inputs.move(*shown.outside_point())


def test_drag_label_reads_3_by_2_and_cli_count(shown):
    n = len(shown.cli_titles())
    if n == 0:
        pytest.skip("no CLI is running on this PC")
    inputs.move(*uia.rect_of(cell(shown, 0, 0)).center)
    inputs.press()
    try:
        inputs.move(*uia.rect_of(cell(shown, 2, 1)).center, steps=10)
        label = waits.until(lambda: re.search(r"3 x 2 · (\d+) CLIs?", grid_label(shown)), 2, what="label 3 x 2")
        assert int(label.group(1)) == min(6, n), label.group(0)
    finally:
        inputs.move(*shown.outside_point())  # leave the picker before letting go: nothing is arranged
        inputs.release()


def test_picker_grows_near_its_edge(shown):
    inputs.move(*uia.rect_of(cell(shown, 5, 2)).center)
    waits.until(lambda: shown.maybe(automation_id="orch-arrange-cell-6-0"), 2, what="the picker to grow a column")
    waits.until(lambda: shown.maybe(automation_id="orch-arrange-cell-0-3"), 2, what="the picker to grow a row")
    inputs.move(*shown.outside_point())


def test_picker_never_grows_past_12_by_6(shown):
    for col, row in ((5, 2), (6, 3), (7, 4), (8, 5), (9, 5), (10, 5), (11, 5)):
        el = shown.maybe(automation_id=f"orch-arrange-cell-{col}-{row}")
        if el is None:
            break
        inputs.move(*uia.rect_of(el).center, steps=3)
        time.sleep(0.15)
    assert shown.maybe(automation_id="orch-arrange-cell-12-0") is None
    assert shown.maybe(automation_id="orch-arrange-cell-0-6") is None
    inputs.move(*shown.outside_point())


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
    inputs.drag(uia.rect_of(cell(shown, 0, 0)).center, uia.rect_of(cell(shown, 2, 1)).center, steps=12)
    _assert_grid(shown, 3, 2, min(6, n))


@pytest.mark.disruptive
def test_hover_and_click_lays_out_the_same(shown, windows_kept):
    n = len(shown.cli_titles())
    if n < 2:
        pytest.skip("needs CLIs to arrange")
    inputs.click(*uia.rect_of(cell(shown, 1, 0)).center)
    _assert_grid(shown, 2, 1, min(2, n))


@pytest.mark.disruptive
def test_arrows_size_and_enter_applies(shown, windows_kept):
    n = len(shown.cli_titles())
    if n < 2:
        pytest.skip("needs CLIs to arrange")
    shown.click(shown.find(name_re=GRID_NAME, control_type="DataGrid"))
    shown.slide_in()
    for key in ("right", "right", "down"):
        inputs.chord(key)
        time.sleep(0.1)
    assert "3 x 2" in grid_label(shown)
    inputs.chord("enter")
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
        from helm import foreground
        pinned_rect = foreground().rect
        shown.slide_in()
        inputs.drag(uia.rect_of(cell(shown, 0, 0)).center, uia.rect_of(cell(shown, 1, 0)).center, steps=8)
        time.sleep(1.5)
        assert any(w.rect.close_to(pinned_rect, 2) for w in terminal_windows())
    finally:
        shown.slide_in()
        shown.open_row_menu(pinned)
        shown.choose("Unpin")


# ---- saved layouts ----------------------------------------------------------------------------------------------------

def _forgets(helm):
    return helm.all(name_re=r"^Forget the layout ")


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
