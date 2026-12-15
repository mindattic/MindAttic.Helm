"""The cover: with 'Dim the desktop' on, a click-blocking cover appears over the whole screen at once and fades in."""
import time

import pytest
from autowinnav import inputs, waits

from sidebar import Rect, brightness, foreground
from test_slide_settings import COVER, checkbox, checked, open_slide_settings


@pytest.fixture
def cover_on(sidebar):
    sidebar.slide_in()
    open_slide_settings(sidebar)
    was = checked(checkbox(sidebar, COVER))
    try:
        if not was:
            sidebar.click(checkbox(sidebar, COVER))
            waits.until(lambda: checked(checkbox(sidebar, COVER)), 2, what="cover on")
        sidebar.click_outside()
        sidebar.wait_out()
        yield sidebar
    finally:
        # Restored even when setup or the test failed (M.ORCH-T5224).
        sidebar.close_menus()
        sidebar.slide_in()
        open_slide_settings(sidebar)
        if checked(checkbox(sidebar, COVER)) != was:
            sidebar.click(checkbox(sidebar, COVER))
        sidebar.click_outside()
        sidebar.wait_out()


def _sample(sidebar):
    m = sidebar.edge_monitor["bounds"]
    return Rect(m.right - 400, m.top + 200, m.right - 200, m.top + 400)


def test_cover_is_full_screen_from_its_first_frame(cover_on):
    cover_on.hotkey()
    first = waits.until(cover_on.cover, 2, 0.01, "the cover window")
    screen_rect = cover_on.edge_monitor["bounds"]
    assert first.rect.close_to(screen_rect, 2), (first.rect, screen_rect)  # never seen growing down the screen
    cover_on.wait_in()


def test_cover_fades_in(cover_on):
    sample = _sample(cover_on)
    lit = brightness(sample)
    cover_on.hotkey()
    cover_on.wait_in()
    time.sleep(0.5)  # past the 120 ms fade
    dimmed = brightness(sample)
    assert dimmed < lit or lit < 5, (lit, dimmed)


def test_cover_lifts_after_slide_away(cover_on):
    sample = _sample(cover_on)
    lit = brightness(sample)
    cover_on.slide_in()
    cover_on.click_outside()
    cover_on.wait_out()
    waits.gone(cover_on.cover, 2, what="the cover to go")
    time.sleep(0.3)
    assert abs(brightness(sample) - lit) < 10


def test_click_on_cover_reaches_nothing_beneath(cover_on):
    before = foreground()
    cover_on.slide_in()
    cover_on.click_outside()
    cover_on.wait_out()
    after = foreground()
    # The click landed on the cover, so no window beneath it was activated by it.
    assert after is None or before is None or after.hwnd in (before.hwnd, cover_on.hwnd) or after.process == before.process


def test_cover_goes_with_escape(cover_on):
    cover_on.slide_in()
    inputs.chord("esc")
    cover_on.wait_out()
    waits.gone(cover_on.cover, 2, what="the cover to go")


def test_no_cover_when_switched_off(sidebar):
    sidebar.slide_in()
    open_slide_settings(sidebar)
    if checked(checkbox(sidebar, COVER)):
        pytest.skip("the cover is on in this profile")
    assert sidebar.cover() is None
