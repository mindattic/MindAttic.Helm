"""Find (typing, is:/@ filters, arrows, Enter, Tab, Ctrl+Y/N, 1-9) and the Yes/No/Reply answers on a row."""
import time

import pytest
from autowinnav import inputs, uia, waits

from sidebar import foreground


def _items(sidebar):
    box = sidebar.maybe(name="CLIs found")
    return [] if box is None else uia.find_all(box, control_type="ListItem")


def _results(sidebar):
    return [i.element_info.name for i in _items(sidebar)]


def _selected(sidebar):
    return [i.element_info.name for i in _items(sidebar) if i.is_selected()]


def _type(sidebar, text):
    sidebar.finder()
    inputs.chord("ctrl+a")
    inputs.chord("backspace")
    inputs.type_text(text)
    time.sleep(0.4)


def _clear(sidebar):
    inputs.chord("ctrl+a")
    inputs.chord("backspace")


def test_typing_narrows_to_matching_clis(shown, cli_title):
    word = cli_title.split()[0][:4]
    _type(shown, word)
    try:
        results = _results(shown)
        assert results and len(results) <= 9, results
    finally:
        _clear(shown)


def test_nonsense_matches_nothing(shown, cli_title):
    _type(shown, "zzqqxxnomatch")
    try:
        assert not _results(shown)
    finally:
        _clear(shown)


@pytest.mark.parametrize("flt", ["is:idle", "is:busy", "is:waiting", "is:pinned"])
def test_is_filters_are_accepted(shown, cli_title, flt):
    _type(shown, flt)
    try:
        assert len(_results(shown)) <= 9
        assert shown.is_in()
    finally:
        _clear(shown)


def test_misspelt_is_filter_matches_nothing(shown, cli_title):
    _type(shown, "is:idel")
    try:
        assert not _results(shown)
    finally:
        _clear(shown)


def test_person_filter(shown, cli_title):
    _type(shown, "@zzznobody")
    try:
        assert not _results(shown)
    finally:
        _clear(shown)


def test_arrows_move_the_highlight(shown, two_clis):
    _type(shown, " ")
    try:
        if len(_items(shown)) < 2:
            pytest.skip("Find lists fewer than two CLIs")
        inputs.chord("down")
        time.sleep(0.2)
        first = _selected(shown)
        inputs.chord("down")
        time.sleep(0.2)
        assert _selected(shown) != first
        inputs.chord("up")
        time.sleep(0.2)
        assert _selected(shown) == first
    finally:
        _clear(shown)


def test_enter_brings_the_highlighted_cli_forward(shown, cli_title):
    _type(shown, cli_title)
    inputs.chord("enter")
    waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="the CLI forward")
    shown.wait_out()


def test_click_on_a_result_brings_it_forward(shown, cli_title):
    _type(shown, cli_title)
    items = _items(shown)
    if not items:
        pytest.skip("Find listed nothing for the title")
    shown.click(items[0])
    waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="the CLI forward")


def test_tab_moves_into_the_tree(shown, cli_title):
    shown.finder()
    inputs.chord("tab")
    time.sleep(0.3)
    focused = uia.focused()
    assert focused is not None and focused.element_info.name != shown.finder().element_info.name


def test_digit_picks_from_the_waiting_list(shown):
    shown.finder()
    if not shown.all(name_re=r"^Yes to "):
        pytest.skip("nothing is waiting on you")
    inputs.chord("1")
    waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="the first waiting CLI forward")


@pytest.mark.disruptive
def test_shift_enter_focuses_alone(shown, two_clis):
    from sidebar import restore_windows, snapshot_windows, terminal_windows
    snap = snapshot_windows(terminal_windows())
    try:
        _type(shown, two_clis[0])
        inputs.chord("shift+enter")
        waits.until(lambda: foreground() and foreground().hwnd != shown.hwnd, 3, what="the CLI forward")
    finally:
        restore_windows(snap)


# ---- answering: only ever the throwaway CLI ---------------------------------------------------------------------------

def test_yes_no_show_only_on_asking_rows(shown):
    yes = shown.all(name_re=r"^Yes to ")
    no = shown.all(name_re=r"^No to ")
    assert len(yes) == len(no)


@pytest.mark.destructive
@pytest.mark.parametrize("answer", ["Yes", "No"])
def test_answer_button_answers_the_throwaway(shown, throwaway, answer):
    button = shown.maybe(name=f"{answer} to {throwaway}", control_type="Button")
    if button is None:
        pytest.skip(f"{throwaway} isn't asking anything")
    shown.click(button)
    shown.gone(name=f"{answer} to {throwaway}", timeout=10)


@pytest.mark.destructive
@pytest.mark.parametrize("chord", ["ctrl+y", "ctrl+n"])
def test_ctrl_y_n_answer_the_highlighted_throwaway(shown, throwaway, chord):
    if shown.maybe(name=f"Yes to {throwaway}") is None:
        pytest.skip(f"{throwaway} isn't asking anything")
    _type(shown, throwaway)
    inputs.chord(chord)
    shown.gone(name=f"Yes to {throwaway}", timeout=10)


@pytest.mark.destructive
def test_reply_sends_one_line_to_the_throwaway(shown, throwaway):
    shown.open_row_menu(throwaway)
    shown.choose("Reply...")
    shown.find(name_re=rf"^Reply to {throwaway}")
    inputs.type_text("echo from the SideBar UI suite")
    shown.click(shown.dialog_button("Send"))
    shown.gone(name_re=rf"^Reply to {throwaway}")
