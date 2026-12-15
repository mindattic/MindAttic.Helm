"""The row and person right-click menus (native OS menus, opened at the pointer) and every item on them."""
import time

import pytest
from autowinnav import inputs, uia, waits

from sidebar import clipboard_text, foreground, restore_windows, set_clipboard_text, snapshot_windows, terminal_windows

ROW_ITEMS = ["Rename...", "Copy its last lines", "Colour tag", "Snooze", "Stop"]
SNOOZE_LENGTHS = ["15 minutes", "30 minutes", "1 hour", "Until tomorrow (8:00)"]
COLOURS_NONE = "None"


def _names(sidebar, menu=None):
    return [i.element_info.name for i in sidebar.menu_items(menu)]


def _pinned_titles(sidebar):
    pins = [uia.rect_of(p).center[1] for p in sidebar.all(name="Pinned")]
    return [t for t, b in zip(sidebar.cli_titles(), sidebar.stop_buttons())
            if any(abs(uia.rect_of(b).center[1] - y) < 14 for y in pins)]


def test_menu_opens_at_the_pointer(shown, cli_title):
    (x, y), menu = shown.open_row_menu(cli_title)
    assert menu.rect.distance_to(x, y) <= 40, (menu.rect, (x, y))
    shown.close_menus()


def test_menu_lists_the_row_items(shown, cli_title):
    shown.open_row_menu(cli_title)
    names = _names(shown)
    for item in ROW_ITEMS:
        assert any(n.startswith(item) for n in names), (item, names)
    assert any(n in ("Pin to the top", "Unpin") for n in names), names
    assert any(n in ("Bring window forward", "Show window") for n in names), names
    shown.close_menus()


def test_menu_closes_on_a_click_elsewhere(shown, cli_title):
    shown.open_row_menu(cli_title)
    r = shown.rect
    inputs.click(r.left + r.width // 2, r.bottom - 8)
    waits.until(lambda: not shown.menus(), 2, what="the menu to close")


def test_right_click_on_another_row_moves_the_menu(shown, two_clis):
    (x1, y1), m1 = shown.open_row_menu(two_clis[0])
    shown.close_menus()
    (x2, y2), m2 = shown.open_row_menu(two_clis[1])
    assert m2.rect.distance_to(x2, y2) <= 40
    shown.close_menus()


def test_bring_window_forward(shown, cli_title):
    shown.open_row_menu(cli_title)
    names = _names(shown)
    if "Bring window forward" not in names:
        shown.close_menus()
        pytest.skip("its window isn't open")
    shown.choose("Bring window forward")
    waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="its window forward")


@pytest.mark.disruptive
def test_hide_then_show_window(shown, cli_title):
    shown.open_row_menu(cli_title)
    if "Hide window" not in _names(shown):
        shown.close_menus()
        pytest.skip("its window isn't open")
    shown.choose("Hide window")
    time.sleep(0.5)
    shown.slide_in()
    shown.open_row_menu(cli_title)
    assert "Show window" in _names(shown)
    shown.choose("Show window")


@pytest.mark.disruptive
def test_focus_on_this_alone_minimises_the_rest(shown, two_clis):
    snap = snapshot_windows(terminal_windows())
    try:
        shown.open_row_menu(two_clis[0])
        shown.choose("Focus on this alone")
        waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="its window forward")
        time.sleep(0.5)
        assert len(terminal_windows()) <= 1
    finally:
        restore_windows(snap)


def test_pin_puts_it_first_and_unpin_restores(shown, two_clis):
    last = shown.cli_titles()[-1]
    was_pinned = last in _pinned_titles(shown)
    if was_pinned:
        pytest.skip("the last row is already pinned")
    shown.open_row_menu(last)
    shown.choose("Pin to the top")
    try:
        waits.until(lambda: shown.cli_titles()[0] == last, 3, what=f"{last} at the top")
        assert last in _pinned_titles(shown)
    finally:
        shown.open_row_menu(last)
        shown.choose("Unpin")
    waits.until(lambda: last not in _pinned_titles(shown), 3, what="the pin to go")


def test_two_pins_keep_their_pin_order(shown):
    titles = shown.cli_titles()
    if len(titles) < 3 or _pinned_titles(shown):
        pytest.skip("needs three CLIs and none pinned")
    a, b = titles[-1], titles[-2]
    try:
        for t in (a, b):
            shown.open_row_menu(t)
            shown.choose("Pin to the top")
            time.sleep(0.3)
        top = shown.cli_titles()[:2]
        assert set(top) == {a, b}, top
    finally:
        for t in (a, b):
            if t in _pinned_titles(shown):
                shown.open_row_menu(t)
                shown.choose("Unpin")
                time.sleep(0.3)


@pytest.mark.parametrize("length", SNOOZE_LENGTHS)
def test_snooze_each_length_then_wake(shown, cli_title, length):
    if shown.all(name="Snoozed"):
        pytest.skip("a CLI is already snoozed; its row can't be told apart")
    shown.open_row_menu(cli_title)
    shown.choose("Snooze", length)
    try:
        shown.find(name="Snoozed")
    finally:
        shown.open_row_menu(cli_title)
        shown.choose("Wake (notify me again)")
    shown.gone(name="Snoozed")


def test_colour_tag_each_colour_then_none(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Colour tag")
    colours = [n for n in _names(shown, shown.wait_menu(2)[-1]) if n and n != COLOURS_NONE]
    shown.close_menus()
    assert colours, "no colours offered"
    try:
        for colour in colours:
            shown.open_row_menu(cli_title)
            shown.choose("Colour tag", colour)
            time.sleep(0.2)
    finally:
        shown.open_row_menu(cli_title)
        shown.choose("Colour tag", COLOURS_NONE)


def test_copy_its_last_lines_fills_the_clipboard(shown, cli_title):
    before = clipboard_text()
    shown.open_row_menu(cli_title)
    shown.choose("Copy its last lines")
    try:
        waits.until(lambda: clipboard_text() not in (None, before), 3, what="the clipboard to change")
    finally:
        if before is not None:
            set_clipboard_text(before)


def test_reply_opens_and_cancel_sends_nothing(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Reply...")
    shown.find(name_re=rf"^Reply to {cli_title}")
    shown.click(shown.dialog_button("Cancel"))
    shown.gone(name_re=rf"^Reply to {cli_title}")


def test_rename_opens_and_escape_keeps_the_name(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Rename...")
    time.sleep(0.4)
    inputs.chord("esc")
    time.sleep(0.3)
    assert cli_title in shown.cli_titles()


def test_menu_stop_asks_and_cancel_keeps_it(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Stop")
    shown.find(name_re=r"^Stop .*\? Its CLI ends")
    shown.click(shown.dialog_button("Cancel"))
    assert cli_title in shown.cli_titles()


def test_hand_off_to_lists_people_with_week_used(shown, cli_title):
    shown.open_row_menu(cli_title)
    if not any(n.startswith("Hand off to") for n in _names(shown)):
        shown.close_menus()
        pytest.skip("no one to hand off to")
    shown.choose("Hand off to")
    people = _names(shown, shown.wait_menu(2)[-1])
    shown.close_menus()
    weeks = [int(n.rsplit("wk ", 1)[1].rstrip("%")) for n in people if "wk " in n]
    assert weeks == sorted(weeks), people  # most room first


def test_pause_allocate_item_is_offered_only_for_unattended_clis(shown, cli_title):
    shown.open_row_menu(cli_title)
    names = _names(shown)
    shown.close_menus()
    assert not ("Pause /allocate" in names and "Resume /allocate" in names)


# ---- the person card's menu -------------------------------------------------------------------------------------------

def _person_card(sidebar):
    adds = sidebar.all(name_re=r"^\+ Add")
    if not adds:
        pytest.skip("no person card (group by repo is on?)")
    first_add = uia.rect_of(adds[0])
    rows = [uia.rect_of(b) for b in sidebar.stop_buttons() if uia.rect_of(b).top < first_add.top]
    top = min([r.top for r in rows] + [first_add.top])
    return (sidebar.rect.left + sidebar.rect.width // 3, top - 24)


def test_person_menu_opens_at_the_pointer(shown):
    x, y = _person_card(shown)
    shown.right_click(x, y)
    menu = shown.wait_menu()[0]
    assert menu.rect.distance_to(x, y) <= 40
    assert any(n in ("Show only this person", "Show everyone") for n in _names(shown, menu))
    shown.close_menus()


def test_show_only_this_person_then_show_everyone(shown):
    x, y = _person_card(shown)
    everyone = len(shown.cli_titles())
    shown.right_click(x, y)
    shown.wait_menu()
    if "Show only this person" not in _names(shown):
        shown.close_menus()
        pytest.skip("already showing one person")
    shown.choose("Show only this person")
    try:
        shown.find(name="Show everyone", control_type="Button")
        assert len(shown.cli_titles()) <= everyone
    finally:
        shown.click(shown.find(name="Show everyone", control_type="Button"))
    waits.until(lambda: len(shown.cli_titles()) == everyone, 3, what="everyone's CLIs back")


def test_message_its_clis_opens_and_cancel_queues_nothing(shown):
    x, y = _person_card(shown)
    shown.right_click(x, y)
    shown.wait_menu()
    if not any(n.startswith("Message its CLIs") for n in _names(shown)):
        shown.close_menus()
        pytest.skip("no Message its CLIs item")
    shown.choose("Message its CLIs")
    shown.click(shown.dialog_button("Cancel"))
    assert shown.is_in()
