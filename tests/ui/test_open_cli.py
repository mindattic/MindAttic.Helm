"""+ Add under a person: Open Project appears with its Filter, typing narrows from the first character, Escape starts nothing;
with --run-destructive, ticking the throwaway repo and Add opens its CLI (a new row and a new terminal window), its row
brings that window forward, and its × then Stop ends it again."""
import os
import time

import pytest
from autowinnav import inputs, uia, waits, windows

from sidebar import foreground, is_terminal

DIALOG = "Open Project"
FILTER = "Filter"
CONFIRM = r"^Stop .*\? Its CLI ends and its window closes\."
OPEN_TIMEOUT = float(os.environ.get("SIDEBAR_UI_OPEN_TIMEOUT", "60"))
STOP_TIMEOUT = float(os.environ.get("SIDEBAR_UI_STOP_TIMEOUT", "20"))


def _first_add(sidebar):
    """The first person's + Add: this machine is listed first, so it's the person who owns this machine's first login."""
    adds = sorted(sidebar.all(name_re=r"^\+ Add"), key=lambda a: uia.rect_of(a).top)
    if not adds:
        pytest.skip("no + Add row (group by repo is on, or no login is signed in)")
    return adds[0]


def _open_dialog(sidebar):
    sidebar.click(_first_add(sidebar))
    sidebar.find(name=DIALOG, timeout=5)
    box = sidebar.find(name=FILTER, control_type="Edit")
    focused = uia.focused()
    if focused is None or focused.element_info.name != FILTER:
        sidebar.click(box)
        waits.until(lambda: uia.focused() is not None and uia.focused().element_info.name == FILTER, 2,
                    what="the Filter box to take the keyboard")
    return box


def _items(sidebar):
    return [i for i in sidebar.all(control_type="TreeItem") if (i.element_info.name or "").strip()]


def _item_names(sidebar):
    return [i.element_info.name.strip() for i in _items(sidebar)]


def _checked(item):
    try:
        return item.iface_toggle.CurrentToggleState == 1
    except Exception:
        return None


def _terminals():
    return {w.hwnd: w for w in windows.find(visible_only=True) if is_terminal(w)}


def test_add_opens_open_project_and_escape_starts_nothing(shown):
    before = shown.cli_titles()
    terminals = set(_terminals())
    _open_dialog(shown)
    inputs.chord("esc")
    shown.gone(name=DIALOG)
    assert shown.is_in(), "Escape closed the sidebar along with the dialog"
    time.sleep(1.0)
    assert shown.cli_titles() == before, "a CLI started though the dialog was cancelled"
    assert set(_terminals()) <= terminals, "a terminal window opened though the dialog was cancelled"


@pytest.fixture
def throwaway_repo(shown):
    """A repo opened and stopped just for this run (SIDEBAR_UI_THROWAWAY_REPO = its roster name). Never anyone's real work."""
    repo = os.environ.get("SIDEBAR_UI_THROWAWAY_REPO")
    if not repo:
        pytest.skip("set SIDEBAR_UI_THROWAWAY_REPO to the name of a throwaway repo this run may open and stop")
    leaf = repo.split(".")[-1]
    if any(leaf.lower() in t.lower() for t in shown.cli_titles()):
        pytest.skip(f"a CLI for {repo} is already running; stop it first so the new one can be told apart")
    return repo


@pytest.mark.destructive
def test_add_opens_the_throwaway_repo_brings_it_forward_and_stops_it(shown, throwaway_repo):
    leaf = throwaway_repo.split(".")[-1]
    before_titles = set(shown.cli_titles())
    before_terminals = set(_terminals())

    _open_dialog(shown)
    everything = _item_names(shown)
    first = leaf[0]
    inputs.type_text(first)
    if any(first.lower() not in n.lower() for n in everything):
        def changed():
            names = _item_names(shown)
            return names if names != everything else None

        narrowed = waits.until(changed, 2, what=f"the list to narrow on {first!r}")
        assert len(narrowed) < len(everything) or any(n not in everything for n in narrowed), (everything, narrowed)
    inputs.type_text(leaf[1:max(3, len(leaf) // 2)])
    item = waits.until(lambda: next((i for i in _items(shown) if i.element_info.name.strip() == leaf), None), 3,
                       what=f"{leaf} in the narrowed list")

    shown.click(item)
    if _checked(item) is not True:
        inputs.chord("space")
    waits.until(lambda: _checked(item) is not False, 2, what=f"{leaf} to be ticked")
    shown.click(shown.dialog_button("Add"))
    shown.gone(name=DIALOG)

    title = window = None
    try:
        title = waits.until(lambda: next((t for t in set(shown.cli_titles()) - before_titles if leaf.lower() in t.lower()),
                                         None), OPEN_TIMEOUT, 0.5, what=f"a new CLI row for {throwaway_repo}")
        row_top = uia.rect_of(shown.find(name=f"Stop {title}", control_type="Button")).top
        assert row_top < uia.rect_of(_first_add(shown)).top, "the new CLI isn't listed under the person whose + Add opened it"
        window = waits.until(lambda: next((w for h, w in _terminals().items() if h not in before_terminals), None),
                             OPEN_TIMEOUT, 0.5, what=f"a new terminal window for {title}")

        shown.slide_in()
        shown.click_row(title)
        waits.until(lambda: foreground() is not None and foreground().hwnd == window.hwnd, 3,
                    what=f"{title}'s window in the foreground")
    finally:
        if title is not None:
            shown.slide_in()
            if title in shown.cli_titles():
                shown.click(shown.find(name=f"Stop {title}", control_type="Button"))
                message = shown.find(name_re=CONFIRM)
                assert title in message.element_info.name
                shown.click(shown.dialog_button("Stop"))
                waits.until(lambda: title not in shown.cli_titles(), STOP_TIMEOUT, 0.5, what=f"{title} to stop")
            if window is not None:
                waits.until(lambda: window.hwnd not in _terminals(), STOP_TIMEOUT, 0.5, what=f"{title}'s window to close")
    assert set(shown.cli_titles()) == before_titles, "the CLIs listed after differ from before"
