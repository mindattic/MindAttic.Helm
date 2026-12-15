"""
The SideBar slide-in sidebar as the tests see it: its windows, its state, and real-input actions on it. Every action is a
genuine OS event through Auto.WindowsNav (SendInput); lookups go through UI Automation by the renderer's aria-labels.
"""
import ctypes
import json
import os
import re
import time

from autowinnav import geometry, inputs, screen, screen_info, uia, waits, windows
from autowinnav.geometry import Rect

PROCESS = os.environ.get("SIDEBAR_UI_PROCESS", "MindAttic.SideBar.Electron.exe")
SIDEBAR_TITLE = os.environ.get("SIDEBAR_UI_SIDEBAR_TITLE", r"^MindAttic SideBar v\d+")
SLIDE_JSON = os.path.join(os.environ.get("LOCALAPPDATA", "."), "MindAttic", "SideBar", "slide.json")
# Electron accelerator names as Auto.WindowsNav chord names; any other key (`, a letter, a digit, F5) is itself, lower-cased.
ACCELERATOR_NAMES = {"control": "ctrl", "commandorcontrol": "ctrl", "cmdorctrl": "ctrl", "option": "alt",
                     "super": "win", "meta": "win", "cmd": "win", "command": "win"}


def chord_of_accelerator(accelerator):
    """An Electron accelerator ("Control+Alt+`") as an Auto.WindowsNav chord ("ctrl+alt+`"); None for "" (turned off)."""
    parts = [part.strip().lower() for part in accelerator.split("+") if part.strip()]
    return "+".join(ACCELERATOR_NAMES.get(part, part) for part in parts) or None


def configured_hotkey(name, default):
    """The hotkey slide.json names (M.ORCH-T5220), as a chord; <default> when the file, the key or the hotkey is missing."""
    try:
        with open(SLIDE_JSON, encoding="utf-8-sig") as f:
            value = json.load(f).get(name)
    except (OSError, ValueError, AttributeError):
        return default
    return (chord_of_accelerator(value) if isinstance(value, str) else None) or default


HOTKEY = os.environ.get("SIDEBAR_UI_HOTKEY") or configured_hotkey("hotkey", "ctrl+alt+space")
NEXT_HOTKEY = os.environ.get("SIDEBAR_UI_NEXT_HOTKEY") or configured_hotkey("nextHotkey", "ctrl+alt+n")
SLIDE_TIMEOUT = float(os.environ.get("SIDEBAR_UI_SLIDE_TIMEOUT", "3"))
DWELL_S = float(os.environ.get("SIDEBAR_UI_DWELL_S", "0.5"))
TERMINAL_PROCESSES = {"windowsterminal.exe", "openconsole.exe", "conhost.exe"}

FIND_NAME = "Find a CLI by repo, person, ticket or what it's doing"
ARRANGE_SQUARE = "Pick a grid to arrange CLI windows"
PICKER_TITLE = r"^Arrange CLI windows$"
# Electron draws Menu.popup on Windows as a Chromium menu widget in its own process (one untitled window per open menu),
# never a Win32 #32768 menu (M.ORCH-T5223).
NATIVE_MENU_CLASS = "Chrome_WidgetWin_1"
MENU_ITEM_TYPES = {"MenuItem", "RadioButton", "CheckBox"}


class SideBar:
    def __init__(self):
        self.window = windows.find_one(title=SIDEBAR_TITLE, process=PROCESS, visible_only=False)
        if self.window is None:
            raise LookupError(f"SideBar's sidebar window ({SIDEBAR_TITLE!r}, {PROCESS}) isn't running")
        self.hwnd = self.window.hwnd

    # ---- state ------------------------------------------------------------------------------------------------------

    @property
    def rect(self):
        return windows.window_rect(self.hwnd)

    @property
    def edge_monitor(self):
        """The leftmost screen: the one the sidebar slides in on."""
        return min(screen_info.monitors(), key=lambda m: (m["bounds"].left, m["bounds"].top))

    def is_in(self):
        r, m = self.rect, self.edge_monitor["bounds"]
        return windows.is_visible(self.hwnd) and r.right > m.left + r.width // 2

    def is_out(self):
        r, m = self.rect, self.edge_monitor["bounds"]
        return not windows.is_visible(self.hwnd) or r.right <= m.left + 2

    def wait_in(self, timeout=SLIDE_TIMEOUT):
        return waits.until(self.is_in, timeout, 0.03, "the sidebar to slide in")

    def wait_out(self, timeout=SLIDE_TIMEOUT):
        return waits.until(self.is_out, timeout, 0.03, "the sidebar to slide away")

    def cover(self):
        """The cover window (same process, full screen, not the sidebar), or None."""
        for w in windows.find(process=PROCESS, visible_only=True):
            if w.hwnd != self.hwnd and w.rect.width >= self.edge_monitor["bounds"].width - 2:
                return w
        return None

    # ---- in and out -------------------------------------------------------------------------------------------------

    def hotkey(self):
        inputs.chord(HOTKEY)

    def slide_in(self):
        if not self.is_in():
            self.hotkey()
        self.wait_in()
        time.sleep(0.25)  # the 150 ms slide plus a paint
        return self

    def slide_out(self):
        if self.is_in():
            self.click_outside()
        self.wait_out()
        return self

    def outside_point(self):
        r, m = self.rect, self.edge_monitor["work"]
        return (min(r.right + 300, m.right - 50), m.top + m.height // 2)

    def click_outside(self):
        inputs.click(*self.outside_point())

    def dwell_left_edge(self, seconds=None):
        m = self.edge_monitor["bounds"]
        y = m.top + m.height // 2
        inputs.move(m.left + 40, y)
        inputs.move(m.left, y, steps=4)
        time.sleep(DWELL_S + 0.3 if seconds is None else seconds)

    # ---- lookup -----------------------------------------------------------------------------------------------------

    @property
    def root(self):
        return uia.window(handle=self.hwnd)

    def find(self, timeout=3.0, **kw):
        return waits.for_element(self.root, timeout=timeout, **kw)

    def maybe(self, **kw):
        return uia.find(self.root, **kw)

    def all(self, **kw):
        return uia.find_all(self.root, **kw)

    def gone(self, timeout=3.0, **kw):
        return waits.for_no_element(self.root, timeout=timeout, **kw)

    def click(self, element, button="left", count=1):
        x, y = uia.rect_of(element).center
        inputs.click(x, y, button=button, count=count)
        return (x, y)

    def finder(self):
        return self.find(name=FIND_NAME)

    # ---- the Arrange picker (M.ORCH-T5216): its own window over everything, opened from the sidebar's square --------------

    def arrange_square(self):
        return self.find(name=ARRANGE_SQUARE, control_type="Button")

    def picker_window(self):
        """The Arrange picker's window (same process, titled 'Arrange CLI windows'), or None while it's closed."""
        found = windows.find(title=PICKER_TITLE, process=PROCESS, visible_only=True)
        return found[0] if found else None

    def wait_picker(self, timeout=3.0):
        return waits.until(self.picker_window, timeout, 0.05, "the Arrange picker to open")

    def wait_picker_closed(self, timeout=3.0):
        return waits.until(lambda: self.picker_window() is None, timeout, 0.05, "the Arrange picker to close")

    def picker_root(self):
        return uia.window(handle=self.wait_picker().hwnd)

    def stop_buttons(self):
        """This PC's CLI rows, one × each (aria-label 'Stop <title>'), top to bottom."""
        found = [b for b in self.all(name_re=r"^Stop .+", control_type="Button") if " on " not in b.element_info.name]
        return sorted(found, key=lambda b: uia.rect_of(b).top)

    def cli_titles(self):
        return [b.element_info.name[len("Stop "):] for b in self.stop_buttons()]

    def row_point(self, title):
        """A point on a CLI row's own text, left of its buttons: the row is the band its × sits in."""
        stop = self.find(name=f"Stop {title}", control_type="Button")
        band = uia.rect_of(stop)
        return (self.rect.left + max(60, self.rect.width // 4), band.center[1])

    def click_row(self, title, button="left"):
        x, y = self.row_point(title)
        if button == "right":
            self.check_right_click_lands_here(x, y)
        inputs.click(x, y, button=button)
        return (x, y)

    def dialog_button(self, name, timeout=3.0):
        return self.find(name=name, control_type="Button", timeout=timeout)

    def toast_text(self, pattern, timeout=3.0):
        return self.find(name_re=pattern, timeout=timeout)

    # ---- the native right-click menu --------------------------------------------------------------------------------

    def menus(self):
        """The open right-click menu and its open submenus, the menu first: SideBar's untitled windows other than the cover.
        Windows come top of the z-order first and each submenu opens over its parent, so they're reversed."""
        cover = self.cover()
        found = [w for w in windows.find(process=PROCESS, class_name=NATIVE_MENU_CLASS)
                 if w.hwnd != self.hwnd and not w.title and (cover is None or w.hwnd != cover.hwnd)]
        return found[::-1]

    def wait_menu(self, count=1, timeout=3.0):
        return waits.until(lambda: len(self.menus()) >= count and self.menus(), timeout, 0.05, "the right-click menu")

    def menu_items(self, menu=None):
        menu = menu or self.wait_menu()[0]
        root = uia.window(handle=menu.hwnd)
        # Chromium shows a radio item (Colour tag's colours) as a RadioButton and a checkbox item as a CheckBox.
        return [i for i in uia.find_all(root) if i.element_info.control_type in MENU_ITEM_TYPES]

    def menu_item(self, name_re, menu=None):
        for item in self.menu_items(menu):
            if re.search(name_re, item.element_info.name or "", re.I):
                return item
        raise LookupError(f"no menu item matching {name_re!r}: {[i.element_info.name for i in self.menu_items(menu)]}")

    def check_right_click_lands_here(self, x, y):
        """A right-click that misses the sidebar opens whatever is beneath, the desktop's own menu included, which then
        holds the foreground from every later test (M.ORCH-T5232): refuse it unless the sidebar is in and holds the point."""
        assert self.is_in() and self.rect.contains(x, y), f"a right-click at {(x, y)} would miss the sidebar {self.rect}"

    def right_click(self, x, y):
        self.check_right_click_lands_here(x, y)
        inputs.click(x, y, button="right")
        return (x, y)

    def open_row_menu(self, title):
        point = self.click_row(title, button="right")
        return point, self.wait_menu()[0]

    def choose(self, *path):
        """Click through a menu path, e.g. choose('Snooze', '15 minutes'), opening each submenu with a real click."""
        for depth, name in enumerate(path):
            menu = self.wait_menu(depth + 1)[-1] if depth else self.wait_menu()[0]
            item = self.menu_item(rf"^{re.escape(name)}", menu)
            inputs.click(*uia.rect_of(item).center)
            if depth + 1 < len(path):
                self.wait_menu(depth + 2)

    def close_menus(self):
        for _ in range(4):
            if not self.menus():
                return
            inputs.chord("esc")
            time.sleep(0.1)


# ---- other windows ----------------------------------------------------------------------------------------------------

def foreground():
    return windows.foreground()


def is_terminal(window):
    return window is not None and window.process.lower() in TERMINAL_PROCESSES


def terminal_windows():
    return [w for w in windows.find(visible_only=True) if is_terminal(w) and not windows.is_minimized(w.hwnd)]


def snapshot_windows(ws):
    return {w.hwnd: (w.rect, windows.is_minimized(w.hwnd)) for w in ws}


def restore_windows(snap):
    for hwnd, (rect, minimized) in snap.items():
        if minimized:
            ctypes.windll.user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE
        else:
            if windows.is_minimized(hwnd):
                ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            windows.set_bounds(hwnd, rect)


def clipboard_text():
    from pywinauto import clipboard
    try:
        return clipboard.GetData()
    except Exception:
        return None


def set_clipboard_text(text):
    k32, u32 = ctypes.windll.kernel32, ctypes.windll.user32
    k32.GlobalAlloc.restype = ctypes.c_void_p
    k32.GlobalLock.restype = ctypes.c_void_p
    data = text.encode("utf-16-le") + b"\0\0"
    handle = k32.GlobalAlloc(0x0042, len(data))  # GHND
    ctypes.memmove(k32.GlobalLock(ctypes.c_void_p(handle)), data, len(data))
    k32.GlobalUnlock(ctypes.c_void_p(handle))
    if u32.OpenClipboard(None):
        u32.EmptyClipboard()
        u32.SetClipboardData(13, ctypes.c_void_p(handle))  # CF_UNICODETEXT
        u32.CloseClipboard()


def brightness(rect):
    return screen.mean_brightness(rect)


def grid_matches(rects, area, cols, rows, tolerance=12):
    """Each expected cell of area has one of rects within tolerance (windows grow by an invisible border)."""
    cells = geometry.grid_cells(area, cols, rows)
    unmatched = list(rects)
    for cell in cells:
        hit = next((r for r in unmatched if r.close_to(cell, tolerance)), None)
        if hit is None:
            return False
        unmatched.remove(hit)
    return True


__all__ = ["SideBar", "Rect", "foreground", "is_terminal", "terminal_windows", "snapshot_windows", "restore_windows",
           "clipboard_text", "brightness", "grid_matches", "HOTKEY", "NEXT_HOTKEY", "FIND_NAME", "DWELL_S"]
