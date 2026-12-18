import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  BrowserWindow,
  globalShortcut,
  Notification,
  screen,
  systemPreferences,
  type Display,
  type Input,
  type Rectangle,
} from "electron";
import {
  edgeDisplay,
  hotkeyLabel,
  escapeTakenScript,
  NEXT_WAITING_EVENT,
  pointerOff,
  edgeArea,
  lingerOver,
  SLIDE_CLASS,
  SIDEBAR_MOVED_EVENT,
  SLIDE_IN_EVENT,
  SLIDE_WIDTH,
  slideBounds,
  type SlideSettings,
} from "../shared/slide";
import {
  firstFreeHotkey,
  HOTKEY_FALLBACKS,
  hotkeyTroubleKey,
  hotkeyTroubleNotice,
  hotkeyTroubleScript,
  type HotkeyName,
  type HotkeyTrouble,
} from "../shared/hotkeyTrouble";
import { ensureSlideSettingsFile, readSlideSettings, watchSlideSettings } from "./slideSettings";

// M.ORCH-T5117: SideBar as a slide-in switcher, like a VM or remote-desktop client's edge bar. It waits off screen; resting the
// pointer on a screen's leftmost pixel column for the dwellMs setting (100 ms by default, M.ORCH-T5427), or pressing the hotkey (M.ORCH-T5120), slides the sidebar in.
// Picking something (focus leaves SideBar), pressing Escape or the hotkey again slides it away. The translucent cover that takes
// every click behind it is off by default and turned on from the tray (M.ORCH-T5119); both live in slide.json
// (slideSettings.ts). MINDATTIC_SIDEBAR_FULL_WINDOW=1 keeps the old full window.

/** How often the pointer is looked at. */
const POLL_MS = 50;
/** One step of the slide, about a frame; how long it takes is the slideMs setting (M.ORCH-T5134). */
const SLIDE_STEP_MS = 16;
/** The cover's shade. */
const COVER = "rgba(8, 10, 14, 0.55)";

/** What the slide does and what fails, one line each, in %LOCALAPPDATA%\\MindAttic\\SideBar\\slide.log. */
function say(line: string): void {
  try {
    const folder = join(process.env.LOCALAPPDATA ?? ".", "MindAttic", "SideBar");
    mkdirSync(folder, { recursive: true });
    appendFileSync(join(folder, "slide.log"), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging never stops the slide.
  }
}

/** Whether slide mode is on: always, unless MINDATTIC_SIDEBAR_FULL_WINDOW=1. */
export const slideModeOn = (): boolean => process.env.MINDATTIC_SIDEBAR_FULL_WINDOW !== "1";

export interface Slider {
  readonly reveal: () => void;
  readonly conceal: () => void;
  readonly toggle: () => void;
  /** Slides it away when focus is outside SideBar: neither the sidebar nor a window it owns (the Arrange picker) has it. */
  readonly focusLeft: () => void;
  readonly dispose: () => void;
}

/** Turns <paramref name="getWindow"/>'s window into the slide-in sidebar. */
export function installSlide(getWindow: () => BrowserWindow | undefined, beforeReveal?: () => void): Slider {
  let shown = false;
  let moving: NodeJS.Timeout | undefined;
  let restingSince: number | undefined;
  /** Whether a rest on the edge may slide it in: false from a reveal until the pointer has left the edge. */
  let armed = true;
  /** Whether the pointer has been over the sidebar since it came in (M.ORCH-T5298): only then does leaving it slide it out. */
  let entered = false;
  /** M.ORCH-T5424: when the pointer left the unpinned sidebar, while it holds still before snapping shut. */
  let lingerSince: number | undefined;
  let work: Rectangle | undefined;
  let cover: BrowserWindow | undefined;
  ensureSlideSettingsFile();
  let settings: SlideSettings = readSlideSettings();

  // The cover is made at its screen's full size and only shown once it is that size (M.ORCH-T5141): made at Electron's default
  // size and resized after, it was seen growing down the screen as it came up.
  const coverWindow = (bounds: Electron.Rectangle): BrowserWindow => {
    if (cover && !cover.isDestroyed()) return cover;
    cover = new BrowserWindow({
      ...bounds,
      show: false,
      paintWhenInitiallyHidden: true,
      enableLargerThanScreen: true,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      backgroundColor: "#00000000",
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false },
    });
    cover.setAlwaysOnTop(true, "floating");
    void cover.loadURL(
      `data:text/html,${encodeURIComponent(`<html><body style="margin:0;background:${COVER};cursor:default"></body></html>`)}`,
    );
    // A click on the cover gives it focus: that's "put it away".
    cover.on("focus", () => {
      conceal();
    });
    cover.webContents.on("before-input-event", escapeCloses);
    cover.on("closed", () => {
      cover = undefined;
    });
    return cover;
  };

  const escapeCloses = (event: Electron.Event, input: Input) => {
    if (input.type === "keyDown" && input.key === "Escape") {
      event.preventDefault();
      conceal();
    }
  };

  // The sidebar's own Escape (review fix, M.ORCH-T5129): an open dialog (Reply, Stop's confirm), menu or the hotkey capture
  // takes it and closes itself; only an Escape with none of them open slides the sidebar away. This hook runs before the page
  // sees the key, so the one about to close is still in the page when the script looks.
  const pageEscape = (window: BrowserWindow) => (_event: Electron.Event, input: Input) => {
    if (input.type !== "keyDown" || input.key !== "Escape") return;
    void window.webContents
      .executeJavaScript(escapeTakenScript())
      .then((taken: unknown) => {
        if (taken !== true) conceal();
      })
      .catch(() => {
        conceal();
      });
  };

  // WCAG 2.3.3: with Windows' animations turned off the slide and the cover's fade land at once.
  const slideMs = () => (systemPreferences.getAnimationSettings().prefersReducedMotion ? 0 : settings.slideMs);

  const animate = (to: number, done?: () => void) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    if (!work) {
      done?.();
      return;
    }
    if (moving) clearInterval(moving);
    moving = undefined;
    const area = work;
    const ms = slideMs();
    // Instant (0, the default, M.ORCH-T5147): straight to where it ends, no steps.
    if (ms <= 0) {
      window.setBounds(slideBounds(area, to, settings.side));
      done?.();
      return;
    }
    const from = to === 1 ? 0 : 1;
    // As many steps as fit the setting's length, at least one (0 ms lands at once).
    const steps = Math.max(1, Math.round(ms / SLIDE_STEP_MS));
    let step = 0;
    moving = setInterval(() => {
      if (window.isDestroyed()) {
        clearInterval(moving);
        moving = undefined;
        return;
      }
      step += 1;
      const t = step / steps;
      const eased = 1 - (1 - t) * (1 - t);
      window.setBounds(slideBounds(area, from + (to - from) * eased, settings.side));
      if (step >= steps) {
        clearInterval(moving);
        moving = undefined;
        done?.();
      }
    }, ms / steps);
  };

  const reveal = (display?: Display) => {
    const window = getWindow();
    if (!window || shown) return;
    shown = true;
    entered = false;
    lingerSince = undefined;
    // The pointer must leave the edge before a rest there slides it in again, so closing it with the pointer still on the
    // edge doesn't bring it straight back.
    armed = false;
    try {
      revealOn(window, display);
    } catch (error) {
      shown = false;
      say(`reveal failed: ${String(error)}`);
    }
  };

  // The cover fades in over the same time as the slide (M.ORCH-T5147); instant when that is 0.
  let fading: ReturnType<typeof setInterval> | undefined;
  const fadeIn = (shade: BrowserWindow) => {
    if (fading) clearInterval(fading);
    fading = undefined;
    const ms = slideMs();
    const steps = Math.max(1, Math.round(ms / SLIDE_STEP_MS));
    if (steps <= 1) {
      shade.setOpacity(1);
      shade.showInactive();
      return;
    }
    let step = 0;
    shade.setOpacity(0);
    shade.showInactive();
    fading = setInterval(() => {
      step += 1;
      if (shade.isDestroyed() || step >= steps) {
        if (!shade.isDestroyed()) shade.setOpacity(1);
        clearInterval(fading);
        fading = undefined;
        return;
      }
      shade.setOpacity(step / steps);
    }, ms / steps);
  };

  const revealOn = (window: BrowserWindow, display?: Display) => {
    // M.ORCH-T5460: a page whose renderer is gone is loaded again before it slides in, never shown as a blank strip.
    beforeReveal?.();
    const on = display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    // From the screen's own edge, pinned or not (M.ORCH-T5270, M.ORCH-T5273), its chosen side (M.ORCH-T5301): never beside its
    // own strip or another bar's.
    work = edgeArea(on.bounds, on.workArea, settings.side);
    // Pinned (M.ORCH-T5246) there's nothing behind it to cover: Windows has given it its own strip.
    if (settings.cover && !settings.pinned) {
      // The whole screen, taskbar included, so it starts at the screen's exact size.
      const screenBounds = screen.getDisplayMatching(work).bounds;
      const shade = coverWindow(screenBounds);
      shade.setBounds(screenBounds);
      fadeIn(shade);
    }
    if (window.isMaximized()) window.unmaximize();
    if (window.isMinimized()) window.restore();
    window.setAlwaysOnTop(true, "pop-up-menu");
    window.setBounds(slideBounds(work, 0, settings.side));
    window.show();
    window.focus();
    // Find takes the keyboard (M.ORCH-T5121).
    void window.webContents
      .executeJavaScript(`globalThis.dispatchEvent(new Event(${JSON.stringify(SLIDE_IN_EVENT)}))`)
      .catch(() => undefined);
    animate(1);
    say(`revealed on ${JSON.stringify(work)}`);
  };

  const conceal = () => {
    // Pinned (M.ORCH-T5246): it stays in; focus leaving, Escape and the hotkey don't put it away.
    if (!shown || settings.pinned) return;
    shown = false;
    lingerSince = undefined;
    cover?.hide();
    animate(0, () => {
      if (!shown) getWindow()?.hide();
    });
  };

  // The end of a linger (M.ORCH-T5424): shut at once, whatever slideMs says.
  const slam = (window: BrowserWindow) => {
    if (!shown || settings.pinned) return;
    shown = false;
    lingerSince = undefined;
    cover?.hide();
    if (moving) clearInterval(moving);
    moving = undefined;
    if (work) window.setBounds(slideBounds(work, 0, settings.side));
    window.hide();
  };

  const wire = (window: BrowserWindow) => {
    // The kit shows the window once its first paint is ready; in slide mode it starts hidden, so nothing flashes on screen.
    window.removeAllListeners("ready-to-show");
    // Any other show (the tray's Open, a deep link) becomes a proper slide-in rather than the window at its old size.
    window.on("show", () => {
      if (!shown) {
        window.hide();
        reveal();
      }
    });
    // Hidden some other way (the tray's close or minimize, which hide without conceal): it's not shown any more, so the next
    // rest, hotkey or show slides it in again. conceal clears shown first, so its own hide changes nothing here.
    window.on("hide", () => {
      if (!shown) return;
      shown = false;
      cover?.hide();
    });
    window.setSkipTaskbar(true);
    // M.ORCH-T5390: pinned, the arrangement starts at the sidebar's right edge once it has settled; the page waits out the moves.
    const moved = () => {
      if (!settings.pinned || window.isDestroyed()) return;
      void window.webContents
        .executeJavaScript(`globalThis.dispatchEvent(new Event(${JSON.stringify(SIDEBAR_MOVED_EVENT)}))`)
        .catch(() => undefined);
    };
    window.on("move", moved);
    window.on("resize", moved);
    // M.ORCH-T5307: the sidebar is a strip on its edge, never a full window: a double-click on its title strip, Win+Up or Snap
    // maximized it, and pinned it then filled the work area beside its own empty app-bar strip. It can't be maximized or made
    // full screen; a maximize that still gets through puts it back on its edge, where the page docks it again when pinned.
    window.setMaximizable(false);
    window.setFullScreenable(false);
    window.on("maximize", () => {
      window.unmaximize();
      say("maximized: put back on its edge");
      if (shown) {
        shown = false;
        reveal();
      }
    });
    // The kit's window keeps 640 wide at least; the sidebar is narrower by design.
    window.setMinimumSize(Math.min(300, SLIDE_WIDTH), 400);
    window.webContents.on("before-input-event", pageEscape(window));
    // Focus left SideBar (a CLI's window came forward, or the cover was clicked): put it away. A window the sidebar owns taking
    // focus (the Arrange picker, M.ORCH-T5216) keeps it in.
    window.on("blur", () => {
      setTimeout(focusLeft, 30);
    });
    // The page shows the tree alone (html.orch-slide); set again on every load, so a reload keeps it.
    const mark = () => {
      void window.webContents
        .executeJavaScript(`document.documentElement.classList.add(${JSON.stringify(SLIDE_CLASS)})`)
        .catch(() => undefined);
      tellPage();
    };
    window.webContents.on("dom-ready", mark);
    if (!window.webContents.isLoading()) mark();
    window.hide();
  };

  const toggle = () => {
    if (shown) conceal();
    else reveal();
  };

  const focusLeft = () => {
    const window = wired ?? getWindow();
    const focused = BrowserWindow.getFocusedWindow();
    if (focused !== window && (!focused || focused.getParentWindow() !== window)) conceal();
  };

  // A global hotkey: registered now, and again whenever slide.json names another one.
  const hotkeySlot = (name: string, action: () => void) => {
    let held = "";
    return {
      /** Binds <paramref name="wanted"/> ("" lets go); why it couldn't be bound, or undefined once it is. */
      use: (wanted: string): HotkeyTrouble["reason"] | undefined => {
        if (wanted === held) return undefined;
        if (held !== "") globalShortcut.unregister(held);
        held = "";
        if (wanted === "") {
          say(`${name} off`);
          return undefined;
        }
        try {
          if (globalShortcut.register(wanted, action)) {
            held = wanted;
            say(`${name} ${hotkeyLabel(wanted)}`);
            return undefined;
          }
          say(`${name} ${hotkeyLabel(wanted)} is taken by another app; pick another in Slide-in settings`);
          return "taken";
        } catch (error) {
          say(`${name} ${JSON.stringify(wanted)} isn't a valid key combination: ${String(error)}`);
          return "invalid";
        }
      },
      release: () => {
        if (held !== "") globalShortcut.unregister(held);
        held = "";
      },
      /** The key actually bound now, which after a failed change is the fallback kept, not the one asked for (M.ORCH-T5431). */
      held: () => held,
    };
  };
  const hotkey = hotkeySlot("hotkey", toggle);
  // M.ORCH-T5129: the next CLI waiting on you; the page picks it (it knows the statuses) and brings its window forward.
  const nextHotkey = hotkeySlot("next-waiting hotkey", () => {
    const page = wired ?? getWindow();
    void page?.webContents
      .executeJavaScript(`globalThis.dispatchEvent(new Event(${JSON.stringify(NEXT_WAITING_EVENT)}))`)
      .catch(() => undefined);
  });

  // M.ORCH-T5220: a hotkey that can't be bound is told to the owner, a notification once per change and a banner in the
  // sidebar (shared/hotkeyTrouble.ts) offering the first free fallback; the owner's choice is never rebound unasked.
  const troubles = new Map<HotkeyName, HotkeyTrouble>();
  const told = new Map<HotkeyName, string>();
  const hotkeyFree = (accelerator: string): boolean => {
    try {
      if (globalShortcut.isRegistered(accelerator) || !globalShortcut.register(accelerator, () => undefined))
        return false;
      globalShortcut.unregister(accelerator);
      return true;
    } catch {
      return false;
    }
  };
  const tellPage = () => {
    const page = getWindow();
    if (!page || page.isDestroyed()) return;
    void page.webContents.executeJavaScript(hotkeyTroubleScript([...troubles.values()])).catch(() => undefined);
  };
  // Held until clicked or closed: a Notification nothing references is collected, and its click no longer fires (M.ORCH-T5431).
  const notices = new Set<Notification>();
  const notify = (trouble: HotkeyTrouble) => {
    if (!Notification.isSupported()) return;
    const notice = new Notification(hotkeyTroubleNotice(trouble));
    notices.add(notice);
    notice.on("click", () => {
      notices.delete(notice);
      reveal();
    });
    notice.on("close", () => notices.delete(notice));
    notice.show();
  };
  const noteHotkey = (which: HotkeyName, reason: HotkeyTrouble["reason"] | undefined, kept?: string) => {
    if (!reason) {
      troubles.delete(which);
      told.delete(which);
    } else {
      const free = firstFreeHotkey(HOTKEY_FALLBACKS, [settings.hotkey, settings.nextHotkey], hotkeyFree);
      const trouble: HotkeyTrouble = {
        which,
        wanted: settings[which],
        reason,
        ...(kept && { kept }),
        ...(free && { free }),
      };
      troubles.set(which, trouble);
      const key = hotkeyTroubleKey(trouble);
      if (told.get(which) !== key) {
        told.set(which, key);
        notify(trouble);
      }
    }
    tellPage();
  };
  noteHotkey("hotkey", hotkey.use(settings.hotkey));
  noteHotkey("nextHotkey", nextHotkey.use(settings.nextHotkey));
  const stopWatching = watchSlideSettings((next) => {
    // Both let go first, so swapping the two hotkeys over binds both (review fix, M.ORCH-T5129); one that can't be bound (another
    // app holds it) falls back to the keys it had, so the sidebar is never left without a hotkey.
    const before = settings;
    // What each slot really holds: after a key that couldn't be bound, that's the fallback, which must stay the fallback on
    // the next unrelated change (M.ORCH-T5431).
    const had = { hotkey: hotkey.held(), nextHotkey: nextHotkey.held() };
    if (next.hotkey !== before.hotkey || next.nextHotkey !== before.nextHotkey) {
      hotkey.release();
      nextHotkey.release();
    }
    settings = next;
    const bind = (slot: typeof hotkey, which: HotkeyName) => {
      const reason = slot.use(next[which]);
      const fallback = had[which];
      const kept = reason && fallback !== "" && fallback !== next[which] && !slot.use(fallback) ? fallback : undefined;
      noteHotkey(which, reason, kept);
    };
    bind(hotkey, "hotkey");
    bind(nextHotkey, "nextHotkey");
    if (!next.cover || next.pinned) cover?.hide();
    // Pinned (M.ORCH-T5246): it comes in and stays; the page then docks it as an app bar.
    if (next.pinned && !before.pinned) reveal();
    // Moved to the other edge (M.ORCH-T5301) while in: it comes in again there, and the page docks it there when pinned.
    else if ((next.side ?? "left") !== (before.side ?? "left") && shown) {
      shown = false;
      reveal();
    }
  });

  let wired: BrowserWindow | undefined;
  let saidNoWindow = false;
  say("installed");
  // Wired at once, before the kit's first show can fire; the poll below wires any window opened later.
  const first = getWindow();
  if (first && !first.isDestroyed()) {
    wired = first;
    try {
      wire(first);
      say("wired the main window at start");
      // Pinned when SideBar last closed (M.ORCH-T5246): in from the start; the page docks it once it has loaded.
      if (settings.pinned) reveal();
    } catch (error) {
      say(`wiring failed: ${String(error)}`);
    }
  }
  const poll = setInterval(() => {
    const window = getWindow();
    if (!window || window.isDestroyed()) {
      if (!saidNoWindow) say("no main window yet");
      saidNoWindow = true;
      return;
    }
    if (window !== wired) {
      wired = window;
      try {
        wire(window);
        say("wired the main window");
      } catch (error) {
        say(`wiring failed: ${String(error)}`);
      }
    }
    if (shown) {
      restingSince = undefined;
      // M.ORCH-T5298: unpinned, it slides back out as soon as the pointer leaves it (past its right edge or any other), once
      // the pointer has been over it; a window it owns that is open (the Arrange picker) keeps it in.
      // M.ORCH-T5424: it holds still first (lingerMs, 2 s by default), so a pointer that slipped off by accident can come
      // back; back over it, the wait starts over; when the wait is up it snaps shut at once.
      if (!settings.pinned && !moving) {
        if (!pointerOff(screen.getCursorScreenPoint(), window.getBounds())) {
          entered = true;
          lingerSince = undefined;
        } else if (entered && !window.getChildWindows().some((child) => child.isVisible())) {
          const now = Date.now();
          lingerSince ??= now;
          if (lingerOver(now - lingerSince, settings.lingerMs)) slam(window);
        }
      }
      return;
    }
    const point = screen.getCursorScreenPoint();
    const display = edgeDisplay(point, screen.getAllDisplays(), settings.side);
    if (!display) {
      restingSince = undefined;
      armed = true;
      return;
    }
    if (!armed) return;
    const now = Date.now();
    restingSince ??= now;
    if (now - restingSince >= settings.dwellMs) {
      restingSince = undefined;
      say(`rested on the left edge at ${JSON.stringify(point)}`);
      reveal(display);
    }
  }, POLL_MS);

  return {
    reveal: () => {
      reveal();
    },
    conceal,
    toggle,
    focusLeft,
    dispose: () => {
      clearInterval(poll);
      stopWatching();
      hotkey.release();
      nextHotkey.release();
      if (moving) clearInterval(moving);
      cover?.destroy();
    },
  };
}
