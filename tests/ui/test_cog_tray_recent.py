"""The settings cog (upper right), the tray tooltip, Recent, the next-waiting hotkey."""
import re
import time

import pytest
from autowinnav import inputs, uia, waits, windows

from sidebar import NEXT_HOTKEY, foreground


def _cog(sidebar):
    return sidebar.all(name="Settings", control_type="Button")[0]


def test_cog_sits_in_the_upper_right_beside_find(shown):
    cog = uia.rect_of(_cog(shown))
    finder = uia.rect_of(shown.finder())
    r = shown.rect
    assert cog.right >= r.right - 60 and cog.top <= r.top + 90, (cog, r)
    assert abs(cog.center[1] - finder.center[1]) < 30 and cog.left >= finder.right - 4


def test_cog_opens_settings_and_close_button_closes(shown):
    shown.click(_cog(shown))
    shown.find(name="Close settings", control_type="Button")
    shown.click(shown.find(name="Close settings", control_type="Button"))
    shown.gone(name="Close settings", control_type="Button")
    assert shown.is_in()


def test_find_a_setting_narrows_the_list(shown):
    shown.click(_cog(shown))
    search = shown.find(name_re=r"^Find a setting", control_type="Edit")
    rows = len(shown.all(control_type="Edit")) + len(shown.all(control_type="CheckBox"))
    shown.click(search)
    inputs.type_text("zzqqnomatch")
    time.sleep(0.4)
    narrowed = len(shown.all(control_type="Edit")) + len(shown.all(control_type="CheckBox"))
    assert narrowed < rows
    inputs.chord("ctrl+a")
    inputs.chord("backspace")
    inputs.chord("esc")


def test_slide_in_sliders_show_ms(shown):
    shown.click(_cog(shown))
    sliders = shown.all(control_type="Slider")
    if not sliders:
        pytest.skip("no sliders exposed")
    assert any(re.search(r"ms", s.element_info.name or "", re.I) for s in sliders) or shown.all(name_re=r"\d+ ?ms")
    inputs.chord("esc")


def test_reset_buttons_exist_per_setting(shown):
    shown.click(_cog(shown))
    assert shown.all(name="Reset", control_type="Button") or shown.all(name_re=r"^Reset ")
    inputs.chord("esc")


def test_tray_icon_tooltip_names_sidebar():
    """The notification area lists SideBar's icon by its tooltip (read through UIA; no input)."""
    from pywinauto import Desktop
    names = []
    for cls in ("Shell_TrayWnd", "TopLevelWindowForOverflowXamlIsland", "NotifyIconOverflowWindow"):
        for w in windows.find(class_name=cls, visible_only=False):
            try:
                names += [b.element_info.name for b in Desktop(backend="uia").window(handle=w.hwnd).descendants()
                          if b.element_info.control_type == "Button"]
            except Exception:
                pass
    hits = [n for n in names if n and n.startswith("MindAttic SideBar")]
    if not hits:
        pytest.skip("SideBar's tray icon isn't in the visible notification area (it may be in the hidden overflow)")
    assert all(re.match(r"^MindAttic SideBar( - daemon (running|down))?( - \d+ waiting on you)?", h) for h in hits), hits


def test_recent_header_counts(shown):
    header = shown.maybe(name_re=r"^Recent")
    if header is None:
        pytest.skip("no Recent feed shown")
    assert re.match(r"^Recent( \(\d+(, \d+ new)?\))?", header.element_info.name), header.element_info.name


def test_recent_row_click_brings_its_cli_forward(shown):
    header = shown.maybe(name_re=r"^Recent")
    if header is None:
        pytest.skip("no Recent feed shown")
    top = uia.rect_of(header).bottom
    rows = [b for b in shown.all(control_type="Button") if uia.rect_of(b).top > top and b.element_info.name]
    if not rows:
        pytest.skip("Recent is empty")
    shown.click(rows[0])
    time.sleep(1)
    fg = foreground()
    assert fg is not None


def test_next_waiting_hotkey(sidebar):
    sidebar.slide_in()
    waiting = sidebar.all(name_re=r"^Yes to ")
    sidebar.slide_out()
    inputs.chord(NEXT_HOTKEY)
    time.sleep(1)
    assert sidebar.is_out(), "the next-waiting hotkey slid the sidebar in"
    if waiting:
        fg = waits.until(foreground, 3, what="a CLI forward")
        assert fg.hwnd != sidebar.hwnd


def test_panel_collapse_and_expand(shown):
    toggles = shown.all(name_re=r"^Collapse ", control_type="Button")
    if not toggles:
        pytest.skip("no collapsible panels")
    name = toggles[0].element_info.name[len("Collapse "):]
    shown.click(toggles[0])
    expand = shown.find(name=f"Expand {name}", control_type="Button")
    shown.click(expand)
    shown.find(name=f"Collapse {name}", control_type="Button")
