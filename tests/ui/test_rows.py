"""CLI rows: one click brings the CLI's window forward with the keyboard in it; the × on every row asks before stopping."""
import time

import pytest
from autowinnav import inputs, uia, waits

from sidebar import foreground, is_terminal

CONFIRM = r"^Stop .*\? Its CLI ends and its window closes\."


def _brought_forward(sidebar, title):
    fg = waits.until(lambda: foreground() if foreground() and foreground().hwnd != sidebar.hwnd else None, 3,
                     what=f"{title}'s window in the foreground")
    assert is_terminal(fg) or title.lower() in fg.title.lower(), fg
    return fg


def test_click_brings_cli_forward_and_sidebar_away(shown, cli_title):
    shown.click_row(cli_title)
    _brought_forward(shown, cli_title)
    shown.wait_out()


def test_brought_forward_window_has_keyboard_focus(shown, cli_title):
    shown.click_row(cli_title)
    fg = _brought_forward(shown, cli_title)
    focused = uia.focused()
    assert focused is not None
    assert focused.element_info.process_id == fg.pid, (focused.element_info.process_id, fg)


def test_click_on_an_already_selected_row_brings_it_forward_again(shown, cli_title):
    shown.click_row(cli_title)
    first = _brought_forward(shown, cli_title)
    shown.slide_in()
    shown.click_row(cli_title)
    again = _brought_forward(shown, cli_title)
    assert again.hwnd == first.hwnd


def test_two_rows_bring_two_different_windows(shown, two_clis):
    a, b = two_clis
    shown.click_row(a)
    wa = _brought_forward(shown, a)
    shown.slide_in()
    shown.click_row(b)
    wb = _brought_forward(shown, b)
    if wa.process.lower() == "windowsterminal.exe" and wa.hwnd == wb.hwnd:
        pytest.skip("both CLIs share one terminal window here")
    assert wa.hwnd != wb.hwnd


def test_every_cli_row_has_an_x(shown):
    titles = shown.cli_titles()
    if not titles:
        pytest.skip("no CLI is running on this PC")
    for b in shown.stop_buttons():
        r = uia.rect_of(b)
        assert r.width > 4 and r.height > 4 and shown.rect.contains(*r.center), b.element_info.name


def test_x_on_every_row_opens_stop_confirm_and_cancel_keeps_it(shown):
    titles = shown.cli_titles()
    if not titles:
        pytest.skip("no CLI is running on this PC")
    for title in titles:
        shown.click(shown.find(name=f"Stop {title}", control_type="Button"))
        message = shown.find(name_re=CONFIRM)
        assert title in message.element_info.name
        shown.click(shown.dialog_button("Cancel"))
        shown.gone(name_re=CONFIRM)
        assert title in shown.cli_titles(), f"Cancel stopped {title}"
        assert shown.is_in()


def test_chat_rows_have_an_x_too(shown):
    chats = shown.all(name="Chat")
    if not chats:
        pytest.skip("no chat row is listed")
    for chat in chats:
        band = uia.rect_of(chat).center[1]
        assert any(abs(uia.rect_of(b).center[1] - band) < 14 for b in shown.stop_buttons()), "chat row without ×"


def test_delete_on_highlighted_tree_row_asks_to_stop(shown, cli_title):
    shown.finder()
    inputs.chord("tab")  # Find -> the tree
    time.sleep(0.2)
    inputs.chord("home")
    inputs.chord("delete")
    shown.find(name_re=CONFIRM)
    shown.click(shown.dialog_button("Cancel"))
    shown.gone(name_re=CONFIRM)
    assert cli_title in shown.cli_titles()


def test_tree_arrows_and_enter_bring_forward(shown, cli_title):
    inputs.chord("tab")
    time.sleep(0.2)
    inputs.chord("home")
    inputs.chord("end")
    inputs.chord("home")
    inputs.chord("down")
    inputs.chord("enter")
    waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="a CLI forward")


def test_window_mark_shows_open_or_not(shown, cli_title):
    marks = shown.all(name="Window open") + shown.all(name="No window")
    assert marks, "no window marks on the CLI rows"


def test_row_hover_shows_the_preview(shown, cli_title):
    inputs.move(*shown.row_point(cli_title))
    shown.find(name="The hovered CLI's last lines", timeout=5)
    inputs.move(*shown.outside_point())


@pytest.mark.destructive
def test_x_then_stop_ends_the_throwaway_cli_and_offers_reopen(shown, throwaway):
    shown.click(shown.find(name=f"Stop {throwaway}", control_type="Button"))
    shown.find(name_re=CONFIRM)
    shown.click(shown.dialog_button("Stop"))
    waits.until(lambda: throwaway not in shown.cli_titles(), 15, what=f"{throwaway} to stop")
    shown.find(name="Reopen", control_type="Button", timeout=5)
