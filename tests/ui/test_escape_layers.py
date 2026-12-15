"""An Escape in a dialog, menu, hotkey capture or the settings panel closes only that; the sidebar stays in."""
import time

from autowinnav import inputs


def _escape_keeps_sidebar(sidebar):
    inputs.chord("esc")
    time.sleep(0.4)
    assert sidebar.is_in(), "Escape closed the sidebar, not just the layer on top"


def test_escape_in_right_click_menu(shown, cli_title):
    shown.open_row_menu(cli_title)
    inputs.chord("esc")
    time.sleep(0.3)
    assert not shown.menus()
    assert shown.is_in()


def test_escape_in_a_submenu_closes_one_level(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Snooze")  # opens the submenu
    shown.wait_menu(2)
    inputs.chord("esc")
    time.sleep(0.3)
    assert len(shown.menus()) == 1
    inputs.chord("esc")
    time.sleep(0.3)
    assert shown.is_in()


def test_escape_in_stop_confirm(shown, cli_title):
    shown.click(shown.find(name=f"Stop {cli_title}", control_type="Button"))
    shown.find(name_re=r"^Stop .*\? Its CLI ends")
    _escape_keeps_sidebar(shown)
    shown.gone(name_re=r"^Stop .*\? Its CLI ends")
    assert cli_title in shown.cli_titles()


def test_escape_in_reply_box(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Reply...")
    shown.find(name_re=rf"^Reply to {cli_title}")
    _escape_keeps_sidebar(shown)
    shown.gone(name_re=rf"^Reply to {cli_title}")


def test_escape_in_rename_box(shown, cli_title):
    shown.open_row_menu(cli_title)
    shown.choose("Rename...")
    time.sleep(0.4)
    _escape_keeps_sidebar(shown)
    assert cli_title in shown.cli_titles()


def test_escape_in_hotkey_capture(shown):
    from test_slide_settings import open_slide_settings
    open_slide_settings(shown)
    shown.click(shown.all(name="Change", control_type="Button")[0])
    shown.find(name_re=r"^Press the keys")
    _escape_keeps_sidebar(shown)
    shown.gone(name_re=r"^Press the keys")


def test_escape_in_settings_cog(shown):
    shown.click(shown.all(name="Settings", control_type="Button")[0])
    shown.find(name="Close settings", control_type="Button")
    _escape_keeps_sidebar(shown)
    shown.gone(name="Close settings", control_type="Button")
