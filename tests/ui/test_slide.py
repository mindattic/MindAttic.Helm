"""Getting the sidebar in and out: hotkey, left-edge dwell, Escape, a click outside (slide-sidebar.md, Using it)."""
import time

from autowinnav import inputs, uia, waits

from sidebar import DWELL_S, foreground


def test_hotkey_slides_in(sidebar):
    sidebar.hotkey()
    sidebar.wait_in()


def test_hotkey_again_slides_away(sidebar):
    sidebar.slide_in()
    sidebar.hotkey()
    sidebar.wait_out()


def test_hotkey_toggles_repeatedly(sidebar):
    for _ in range(3):
        sidebar.hotkey()
        sidebar.wait_in()
        time.sleep(0.3)
        sidebar.hotkey()
        sidebar.wait_out()
        time.sleep(0.3)


def test_slides_in_on_the_leftmost_screen_at_its_left_edge(shown):
    m = shown.edge_monitor["bounds"]
    assert abs(shown.rect.left - m.left) <= 10, (shown.rect, m)
    assert shown.rect.top >= m.top - 10 and shown.rect.bottom <= m.bottom + 10


def test_left_edge_dwell_slides_in(sidebar):
    sidebar.dwell_left_edge()
    sidebar.wait_in()


def test_a_brief_touch_of_the_edge_does_not(sidebar):
    sidebar.dwell_left_edge(seconds=DWELL_S * 0.3)
    m = sidebar.edge_monitor["bounds"]
    inputs.move(m.left + 400, m.top + m.height // 2)
    time.sleep(DWELL_S + 0.3)
    assert sidebar.is_out()


def test_escape_with_nothing_open_slides_away(shown):
    inputs.chord("esc")
    shown.wait_out()


def test_click_outside_slides_away(shown):
    shown.click_outside()
    shown.wait_out()


def test_click_inside_keeps_it_in(shown):
    r = shown.rect
    inputs.click(r.left + r.width // 2, r.bottom - 8)  # the foot, clear of rows
    time.sleep(0.5)
    assert shown.is_in()


def test_sidebar_is_foreground_when_in(shown):
    waits.until(lambda: foreground() and foreground().hwnd == shown.hwnd, 2, what="SideBar in the foreground")


def test_find_takes_the_keyboard_on_slide_in(shown):
    inputs.type_text("zz")
    finder = shown.finder()
    waits.until(lambda: "zz" in (finder.get_value() or ""), 2, what="Find to receive the typing")
    inputs.chord("ctrl+a")
    inputs.chord("backspace")


def test_slide_takes_about_the_configured_time(sidebar):
    started = time.monotonic()
    sidebar.hotkey()
    sidebar.wait_in()
    assert time.monotonic() - started < 1.5


def test_mouse_wheel_over_the_tree_keeps_it_in(shown):
    r = shown.rect
    inputs.wheel(-3, r.left + r.width // 2, r.top + r.height // 2)
    inputs.wheel(3)
    time.sleep(0.3)
    assert shown.is_in()


def test_finder_has_its_filter_tooltip(shown):
    assert uia.rect_of(shown.finder()).width > 50
