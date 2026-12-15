"""
Fixtures for the Helm UI suite. Real input goes to the desktop: run it only on a machine nobody is using at the time.
Slam the mouse into a screen corner or hold Pause to stop a run (Auto.WindowsNav's safety abort).

Opt-in groups (off by default): --run-disruptive (moves or minimises CLI windows, restored after), --run-destructive (needs a
throwaway CLI named in HELM_UI_THROWAWAY_CLI: it is answered, replied to and stopped), --run-slow (waits of minutes).
"""
import os
import time

import pytest

from autowinnav import dpi, inputs, screen, waits

from helm import FIND_NAME, SLIDE_JSON, Helm

SHOTS = os.environ.get("HELM_UI_SHOTS", os.path.join(os.path.dirname(__file__), "shots"))


def pytest_addoption(parser):
    parser.addoption("--run-disruptive", action="store_true", help="tests that move, arrange or minimise CLI windows")
    parser.addoption("--run-destructive", action="store_true", help="tests that answer, reply to or stop the throwaway CLI")
    parser.addoption("--run-slow", action="store_true", help="tests that wait minutes")


def pytest_collection_modifyitems(config, items):
    for marker in ("disruptive", "destructive", "slow"):
        if config.getoption(f"--run-{marker}"):
            continue
        skip = pytest.mark.skip(reason=f"opt-in: pass --run-{marker}")
        for item in items:
            if marker in item.keywords:
                item.add_marker(skip)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    report = outcome.get_result()
    if report.when == "call" and report.failed:
        try:
            os.makedirs(SHOTS, exist_ok=True)
            path = screen.save(os.path.join(SHOTS, f"{item.name}-{time.strftime('%H%M%S')}.png"))
            report.sections.append(("screenshot", path))
        except Exception as e:  # a failed screenshot mustn't hide the test's own failure
            report.sections.append(("screenshot", f"not taken: {e}"))


@pytest.fixture(scope="session", autouse=True)
def owners_slide_settings():
    """The owner's slide.json as it was before the run, written back at the end whatever failed, so a test that toggles a
    setting and then fails before restoring it (M.ORCH-T5224) never leaves the owner's sidebar changed. Helm watches the
    file and applies it at once."""
    try:
        with open(SLIDE_JSON, "rb") as f:
            before = f.read()
    except OSError:
        before = None
    yield
    if before is None:
        return
    try:
        with open(SLIDE_JSON, "rb") as f:
            if f.read() == before:
                return
    except OSError:
        pass
    with open(SLIDE_JSON, "wb") as f:
        f.write(before)
    time.sleep(0.5)


@pytest.fixture(scope="session")
def helm_session():
    dpi.enable()
    try:
        h = Helm()
    except LookupError as e:
        pytest.skip(str(e))
    h.slide_in()
    if h.maybe(name=FIND_NAME) is None:
        h.slide_out()
        pytest.fail("Helm's sidebar shows no accessibility tree over UI Automation (only empty panes). Electron has to "
                    "turn renderer accessibility on: app.setAccessibilitySupportEnabled(true) in main, or start it with "
                    "--force-renderer-accessibility.")
    h.slide_out()
    yield h
    inputs.release_all()


@pytest.fixture
def helm(helm_session):
    """The sidebar, put away before and after each test, with every menu closed and no key or button left held."""
    h = helm_session
    h.close_menus()
    if h.is_in():
        h.slide_out()
    yield h
    inputs.release_all()
    h.close_menus()
    for _ in range(3):  # close any dialog the test left open, then the sidebar
        if not h.is_in():
            break
        inputs.chord("esc")
        time.sleep(0.2)
    if h.is_in():
        h.click_outside()
    try:
        h.wait_out()
    except waits.WaitTimeout:
        pass


@pytest.fixture
def shown(helm):
    """The sidebar slid in."""
    return helm.slide_in()


@pytest.fixture
def cli_title(shown):
    titles = shown.cli_titles()
    if not titles:
        pytest.skip("no CLI is running on this PC")
    return titles[0]


@pytest.fixture
def two_clis(shown):
    titles = shown.cli_titles()
    if len(titles) < 2:
        pytest.skip("needs two CLIs running on this PC")
    return titles[:2]


@pytest.fixture
def throwaway(shown):
    """A CLI the tester started for these tests alone (HELM_UI_THROWAWAY_CLI = its row title). Never anyone's real work."""
    title = os.environ.get("HELM_UI_THROWAWAY_CLI")
    if not title:
        pytest.skip("set HELM_UI_THROWAWAY_CLI to the title of a CLI started just for this run")
    if title not in shown.cli_titles():
        pytest.fail(f"HELM_UI_THROWAWAY_CLI {title!r} isn't listed in the sidebar")
    return title
