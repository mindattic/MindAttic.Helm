"""Slide-in settings at the sidebar's foot: hotkey capture, duplicate refusal, cover, warm/stuck, the row toggles, reset."""
import time

import pytest
from autowinnav import inputs, uia, waits

from sidebar import HOTKEY, NEXT_HOTKEY

COVER = "Dim the desktop behind the sidebar"
WAITING_FIRST = "List CLIs waiting on you first"
DENSE = "Dense rows (fit more CLIs)"
GROUP = "Group CLIs by repo (who works on what)"


def open_slide_settings(sidebar):
    if sidebar.maybe(name="Change", control_type="Button") is None:
        sidebar.click(sidebar.find(name="Slide-in settings"))
    return sidebar.find(name="Change", control_type="Button")


def checkbox(sidebar, name):
    return sidebar.find(name=name, control_type="CheckBox")


def checked(box):
    return box.get_toggle_state() == 1


def toggle_and_restore(sidebar, name, check):
    box = checkbox(sidebar, name)
    before = checked(box)
    sidebar.click(box)
    try:
        waits.until(lambda: checked(checkbox(sidebar, name)) != before, 2, what=f"{name} to toggle")
        check(not before)
    finally:
        if checked(checkbox(sidebar, name)) != before:
            sidebar.click(checkbox(sidebar, name))


@pytest.fixture
def settings(shown):
    open_slide_settings(shown)
    return shown


def test_panel_lists_every_control(settings):
    assert len(settings.all(name="Change", control_type="Button")) == 2
    for name in (COVER, WAITING_FIRST, DENSE, GROUP):
        checkbox(settings, name)
    settings.find(name="Warm after", control_type="ComboBox")
    settings.find(name="Stuck after", control_type="ComboBox")
    settings.find(name="Reset sidebar preferences", control_type="Button")


def test_change_starts_capture_and_escape_keeps_the_hotkey(settings):
    settings.click(settings.all(name="Change", control_type="Button")[0])
    settings.find(name_re=r"^Press the keys")
    inputs.chord("esc")
    settings.gone(name_re=r"^Press the keys")
    settings.slide_out()
    settings.slide_in()  # the old hotkey still works (slide_in presses it)


def test_capture_ignores_a_plain_letter(settings):
    settings.click(settings.all(name="Change", control_type="Button")[0])
    settings.find(name_re=r"^Press the keys")
    inputs.chord("k")
    time.sleep(0.3)
    settings.find(name_re=r"^Press the keys")  # still waiting for a real hotkey
    inputs.chord("esc")


def test_new_hotkey_works_at_once_then_restore(settings):
    settings.click(settings.all(name="Change", control_type="Button")[0])
    settings.find(name_re=r"^Press the keys")
    inputs.chord("ctrl+alt+f11")
    try:
        settings.gone(name_re=r"^Press the keys")
        settings.click_outside()
        settings.wait_out()
        inputs.chord("ctrl+alt+f11")
        settings.wait_in()
        inputs.chord(HOTKEY)  # the old one no longer slides it
        time.sleep(0.5)
        assert settings.is_in()
    finally:
        if not settings.is_in():
            inputs.chord("ctrl+alt+f11")
            settings.wait_in()
        open_slide_settings(settings)
        settings.click(settings.all(name="Change", control_type="Button")[0])
        settings.find(name_re=r"^Press the keys")
        inputs.chord(HOTKEY)
        settings.gone(name_re=r"^Press the keys")


def test_duplicate_hotkey_is_refused_and_old_keys_keep_working(settings):
    settings.click(settings.all(name="Change", control_type="Button")[1])  # Next waiting
    settings.find(name_re=r"^Press the keys")
    inputs.chord(HOTKEY.replace("space", "Space"))
    settings.toast_text(r"other hotkey's; pick different ones")
    settings.slide_out()
    settings.slide_in()


def test_duplicate_refusal_in_the_other_direction(settings):
    settings.click(settings.all(name="Change", control_type="Button")[0])
    settings.find(name_re=r"^Press the keys")
    inputs.chord(NEXT_HOTKEY)
    settings.toast_text(r"other hotkey's; pick different ones")
    settings.slide_out()
    settings.slide_in()


def test_cover_toggle(settings):
    def check(on):
        settings.click_outside()
        settings.wait_out()
        settings.slide_in()
        time.sleep(0.3)
        assert (settings.cover() is not None) == on
        open_slide_settings(settings)
    toggle_and_restore(settings, COVER, check)


def test_dense_rows_fit_more(settings):
    buttons = settings.stop_buttons()
    if len(buttons) < 2:
        pytest.skip("needs two CLI rows to measure the row pitch")
    pitch = uia.rect_of(buttons[1]).top - uia.rect_of(buttons[0]).top

    def check(on):
        b = settings.stop_buttons()
        now = uia.rect_of(b[1]).top - uia.rect_of(b[0]).top
        assert (now < pitch) if on else (now > pitch), (pitch, now)
    toggle_and_restore(settings, DENSE, check)


def test_group_by_repo_shows_repo_headings(settings):
    before = len(settings.all(name_re=r"^\+ Add"))

    def check(on):
        adds = len(settings.all(name_re=r"^\+ Add"))
        if on:
            assert adds < before or before == 0  # + Add lives in the person view
    toggle_and_restore(settings, GROUP, check)


def test_waiting_first_toggles(settings):
    toggle_and_restore(settings, WAITING_FIRST, lambda on: None)


@pytest.mark.parametrize("name, values", [("Warm after", ("5", "10", "15", "30")),
                                          ("Stuck after", ("Off", "10", "15", "30", "60"))])
def test_warm_and_stuck_selects_take_each_choice(settings, name, values):
    def combo():
        return settings.find(name=name, control_type="ComboBox")

    def pick(index):
        settings.click(combo())
        time.sleep(0.2)
        inputs.chord("home")
        for _ in range(index):
            inputs.chord("down")
        inputs.chord("enter")
        time.sleep(0.3)
        return combo().selected_text()

    before = combo().selected_text()
    original = next((i for i, v in enumerate(values) if v in before), 0)
    try:
        for i, value in enumerate(values):
            assert value in pick(i), (name, value)
            assert settings.is_in(), "choosing in the select closed the sidebar"
    finally:
        pick(original)


@pytest.mark.destructive
def test_reset_sidebar_preferences_clears_prefs_and_keeps_hotkeys(settings):
    settings.click(settings.find(name="Reset sidebar preferences", control_type="Button"))
    time.sleep(0.5)
    assert not settings.all(name="Pinned")
    settings.slide_out()
    settings.slide_in()  # the hotkey survived
