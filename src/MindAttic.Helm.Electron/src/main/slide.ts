import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { BrowserWindow, screen, type Display, type Input, type Rectangle } from "electron";
import { SLIDE_CLASS } from "../shared/slide";

// M.ORCH-T5117: Helm as a slide-in switcher, like a VM or remote-desktop client's edge bar. It waits off screen; resting the
// pointer on a screen's leftmost pixel column for DWELL_MS slides the sidebar in over a translucent cover that takes every
// click behind it. Picking something (focus leaves Helm), clicking the cover or pressing Escape slides it away again.
// MINDATTIC_HELM_FULL_WINDOW=1 keeps the old full window.

/** How long the pointer rests on the left edge before the sidebar slides in. */
export const DWELL_MS = 500;
/** How often the pointer is looked at. */
const POLL_MS = 50;
/** The sidebar's width. */
export const SLIDE_WIDTH = 360;
/** How long the slide takes, and its steps. */
const SLIDE_MS = 140;
const SLIDE_STEPS = 7;
/** The cover's shade. */
const COVER = "rgba(8, 10, 14, 0.55)";

/** What the slide does and what fails, one line each, in %LOCALAPPDATA%\\MindAttic\\Helm\\slide.log. */
function say(line: string): void {
  try {
    const folder = join(process.env.LOCALAPPDATA ?? ".", "MindAttic", "Helm");
    mkdirSync(folder, { recursive: true });
    appendFileSync(join(folder, "slide.log"), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Logging never stops the slide.
  }
}

/** Whether slide mode is on: always, unless MINDATTIC_HELM_FULL_WINDOW=1. */
export const slideModeOn = (): boolean => process.env.MINDATTIC_HELM_FULL_WINDOW !== "1";

/** The display whose left edge the point rests on: on its leftmost column, with no other display just left of it. */
export function edgeDisplay(point: { x: number; y: number }, displays: readonly Display[]): Display | undefined {
  return displays.find(
    (d) =>
      point.x <= d.bounds.x &&
      point.y >= d.bounds.y &&
      point.y < d.bounds.y + d.bounds.height &&
      !displays.some((o) => o !== d && point.x - 1 >= o.bounds.x && point.x - 1 < o.bounds.x + o.bounds.width && point.y >= o.bounds.y && point.y < o.bounds.y + o.bounds.height),
  );
}

/** The sidebar's bounds on a work area, slid <paramref name="shown"/> of the way in (0 hidden, 1 in place). */
export function slideBounds(work: Rectangle, shown: number): Rectangle {
  const width = Math.min(SLIDE_WIDTH, work.width);
  return { x: Math.round(work.x - width + width * shown), y: work.y, width, height: work.height };
}

export interface Slider {
  readonly reveal: () => void;
  readonly conceal: () => void;
  readonly dispose: () => void;
}

/** Turns <paramref name="getWindow"/>'s window into the slide-in sidebar. */
export function installSlide(getWindow: () => BrowserWindow | undefined): Slider {
  let shown = false;
  let moving: NodeJS.Timeout | undefined;
  let restingSince: number | undefined;
  let work: Rectangle | undefined;
  let cover: BrowserWindow | undefined;

  const coverWindow = (): BrowserWindow => {
    if (cover && !cover.isDestroyed()) return cover;
    cover = new BrowserWindow({
      show: false,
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
    void cover.loadURL(`data:text/html,${encodeURIComponent(`<html><body style="margin:0;background:${COVER};cursor:default"></body></html>`)}`);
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

  const animate = (to: number, done?: () => void) => {
    const window = getWindow();
    if (!window || !work) return;
    if (moving) clearInterval(moving);
    const area = work;
    const from = to === 1 ? 0 : 1;
    let step = 0;
    moving = setInterval(() => {
      step += 1;
      const t = step / SLIDE_STEPS;
      const eased = 1 - (1 - t) * (1 - t);
      window.setBounds(slideBounds(area, from + (to - from) * eased));
      if (step >= SLIDE_STEPS) {
        clearInterval(moving);
        moving = undefined;
        done?.();
      }
    }, SLIDE_MS / SLIDE_STEPS);
  };

  const reveal = (display?: Display) => {
    const window = getWindow();
    if (!window || shown) return;
    shown = true;
    try {
      revealOn(window, display);
    } catch (error) {
      shown = false;
      say(`reveal failed: ${String(error)}`);
    }
  };

  const revealOn = (window: BrowserWindow, display?: Display) => {
    work = (display ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
    const shade = coverWindow();
    shade.setBounds(work);
    shade.showInactive();
    if (window.isMaximized()) window.unmaximize();
    if (window.isMinimized()) window.restore();
    window.setAlwaysOnTop(true, "pop-up-menu");
    window.setBounds(slideBounds(work, 0));
    window.show();
    window.focus();
    animate(1);
    say(`revealed on ${JSON.stringify(work)}`);
  };

  const conceal = () => {
    if (!shown) return;
    shown = false;
    cover?.hide();
    animate(0, () => {
      if (!shown) getWindow()?.hide();
    });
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
    window.setSkipTaskbar(true);
    // The kit's window keeps 640 wide at least; the sidebar is narrower by design.
    window.setMinimumSize(Math.min(300, SLIDE_WIDTH), 400);
    window.webContents.on("before-input-event", escapeCloses);
    // Focus left Helm (a CLI's window came forward, or the cover was clicked): put it away.
    window.on("blur", () => {
      setTimeout(() => {
        if (BrowserWindow.getFocusedWindow() !== window) conceal();
      }, 30);
    });
    // The page shows the tree alone (html.orch-slide); set again on every load, so a reload keeps it.
    const mark = () => {
      void window.webContents.executeJavaScript(`document.documentElement.classList.add(${JSON.stringify(SLIDE_CLASS)})`).catch(() => undefined);
    };
    window.webContents.on("dom-ready", mark);
    if (!window.webContents.isLoading()) mark();
    window.hide();
  };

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
      return;
    }
    const point = screen.getCursorScreenPoint();
    const display = edgeDisplay(point, screen.getAllDisplays());
    if (!display) {
      restingSince = undefined;
      return;
    }
    const now = Date.now();
    restingSince ??= now;
    if (now - restingSince >= DWELL_MS) {
      restingSince = undefined;
      say(`rested on the left edge at ${JSON.stringify(point)}`);
      reveal(display);
    }
  }, POLL_MS);

  return {
    reveal: () => { reveal(); },
    conceal,
    dispose: () => {
      clearInterval(poll);
      if (moving) clearInterval(moving);
      cover?.destroy();
    },
  };
}
