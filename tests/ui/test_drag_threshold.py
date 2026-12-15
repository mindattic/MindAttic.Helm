"""The drag threshold (orch.dragThreshold, 8 px by default, at least 2): a click with a small wobble is a click, never a
reorder drag; only a real drag past the threshold moves anything."""
import time

import pytest
from autowinnav import inputs, uia, waits

from sidebar import foreground


def _wobble_click(x, y, wobble=2):
    inputs.move(x, y)
    inputs.press()
    try:
        time.sleep(0.05)
        inputs.move(x + wobble, y, steps=2)
        inputs.move(x + wobble, y + wobble, steps=2)
        time.sleep(0.05)
    finally:
        inputs.release()


def test_row_click_with_2px_wobble_is_a_click_not_a_drag(shown, two_clis):
    order = shown.cli_titles()
    _wobble_click(*shown.row_point(two_clis[0]))
    waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="the CLI forward (it was a click)")
    shown.slide_in()
    assert shown.cli_titles() == order


def test_panel_handle_wobble_does_not_reorder_panels(shown):
    handles = sorted(shown.all(name_re=r"^Drag to reorder "), key=lambda h: uia.rect_of(h).top)
    if len(handles) < 2:
        pytest.skip("fewer than two reorderable panels")
    order = [h.element_info.name for h in handles]
    _wobble_click(*uia.rect_of(handles[0]).center)
    time.sleep(0.3)
    after = [h.element_info.name for h in sorted(shown.all(name_re=r"^Drag to reorder "), key=lambda h: uia.rect_of(h).top)]
    assert after == order


def test_panel_drag_past_threshold_reorders_then_back(shown):
    handles = sorted(shown.all(name_re=r"^Drag to reorder "), key=lambda h: uia.rect_of(h).top)
    if len(handles) < 2:
        pytest.skip("fewer than two reorderable panels")
    order = [h.element_info.name for h in handles]
    first, second = uia.rect_of(handles[0]), uia.rect_of(handles[1])
    inputs.drag(first.center, (first.center[0], second.bottom + 4), steps=15)
    time.sleep(0.4)

    def now():
        return [h.element_info.name for h in sorted(shown.all(name_re=r"^Drag to reorder "),
                                                    key=lambda h: uia.rect_of(h).top)]
    moved = now()
    try:
        assert moved != order
    finally:
        if moved != order:
            hs = sorted(shown.all(name_re=r"^Drag to reorder "), key=lambda h: uia.rect_of(h).top)
            moved_handle = next(h for h in hs if h.element_info.name == order[0])
            top = uia.rect_of(hs[0])
            inputs.drag(uia.rect_of(moved_handle).center, (top.center[0], top.top - 4), steps=15)
            time.sleep(0.4)
    assert now() == order


def test_row_drag_past_threshold_without_a_target_changes_nothing(shown, two_clis):
    order = shown.cli_titles()
    x, y = shown.row_point(two_clis[0])
    inputs.drag((x, y), (x + 30, y), steps=10)  # sideways, onto no person: nothing to drop on
    time.sleep(0.5)
    shown.slide_in()
    assert shown.cli_titles() == order
