/** The class on <html> while SideBar is the slide-in sidebar (M.ORCH-T5117): the page shows the tree alone. */
export const SLIDE_CLASS = "orch-slide";

/** The window event Main fires in the page each time the sidebar slides in, so Find takes the keyboard (M.ORCH-T5121). */
export const SLIDE_IN_EVENT = "orch-slide-in";

/** The window event Main fires in the page each time the sidebar window moves or is resized; the pin waits for it to settle (M.ORCH-T5390). */
export const SIDEBAR_MOVED_EVENT = "orch-sidebar-moved";

/** The window event Main fires in the page when the next-waiting hotkey is pressed (M.ORCH-T5129). */
export const NEXT_WAITING_EVENT = "orch-next-waiting";

/** The screen edge the sidebar lives on (M.ORCH-T5301): it slides in from there, pins there, and arrangements start beside it. */
export type SlideSide = "left" | "right";

/** The slide-in sidebar's settings (M.ORCH-T5119, M.ORCH-T5120). */
export interface SlideSettings {
  /** Whether the translucent, click-taking cover sits behind the sidebar while it's in. */
  readonly cover: boolean;
  /** The global hotkey that slides it in or away, as an Electron accelerator; empty turns it off. */
  readonly hotkey: string;
  /** The global hotkey that brings forward the next CLI waiting on you, oldest first (M.ORCH-T5129); empty turns it off. */
  readonly nextHotkey: string;
  /**
   * How long the slide in or out and the cover's fade in take, in ms: one speed for both (M.ORCH-T5147). 0, the default, is
   * instant; more slides and fades in over that time.
   */
  readonly slideMs: number;
  /** Set once the owner moves the speed slider (M.ORCH-T5221), so a slideMs equal to an old default is still his choice. */
  readonly slideMsChosen?: true;
  /**
   * Pinned (M.ORCH-T5246): the sidebar stays in at its screen's left edge and never slides away, docked there as a Windows app bar
   * so every other window (maximized ones, Snap, Arrange) takes its right edge as the screen's left.
   */
  readonly pinned?: boolean;
  /** The edge it lives on (M.ORCH-T5301); left when absent. */
  readonly side?: SlideSide;
  /**
   * M.ORCH-T5424: unpinned, how long it holds still after the pointer leaves it, in ms, so a pointer that slipped off can come
   * back; then it snaps shut at once. 0 slides it away at once (the old behaviour).
   */
  readonly lingerMs: number;
  /** M.ORCH-T5427: how long the pointer rests on the screen's edge before the sidebar slides in, in ms. */
  readonly dwellMs: number;
}

/** The slide lengths offered, in ms; 0 (instant) by default (owner, M.ORCH-T5147). */
export const SLIDE_MS_CHOICES: readonly number[] = [0, 100, 150, 250, 400, 600];
/** The settings cog's slider range (M.ORCH-T5139): 0 is instant. */
export const SLIDE_MS_SLIDER = { min: 0, max: 600, step: 10 } as const;
/** The longest slide a hand-edited slide.json may ask for. */
export const SLIDE_MS_MAX = 2000;

/** The longest linger slide.json may ask for (M.ORCH-T5424). */
export const LINGER_MS_MAX = 10000;
/** The linger lengths the settings cog's slider offers (M.ORCH-T5424). */
export const LINGER_MS_SLIDER = { min: 0, max: 6000, step: 250 } as const;
/** A linger as slide.json may hold it: a whole number of ms from 0 to LINGER_MS_MAX; anything else is undefined. */
export const lingerMsOf = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= LINGER_MS_MAX ? Math.round(raw) : undefined;

/** The longest edge dwell slide.json may ask for (M.ORCH-T5427). */
export const DWELL_MS_MAX = 2000;
/** The edge dwells the settings cog's slider offers (M.ORCH-T5427). */
export const DWELL_MS_SLIDER = { min: 0, max: 1000, step: 25 } as const;

/** An edge dwell as slide.json may hold it: a whole number of ms from 0 to DWELL_MS_MAX; anything else is undefined. */
export const dwellMsOf = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= DWELL_MS_MAX ? Math.round(raw) : undefined;

/** Whether a linger of <paramref name="lingerMs"/> is over <paramref name="elapsedMs"/> after the pointer left (M.ORCH-T5424). */
export const lingerOver = (elapsedMs: number, lingerMs: number): boolean => elapsedMs >= lingerMs;

/** A slide length as slide.json may hold it: a whole number of ms from 0 to SLIDE_MS_MAX; anything else is undefined. */
export const slideMsOf = (raw: unknown): number | undefined =>
  typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= SLIDE_MS_MAX ? Math.round(raw) : undefined;

/** Off for the cover; Ctrl+Alt+Space for the hotkey; pinned (M.ORCH-T5464). */
export const DEFAULT_SLIDE_SETTINGS: SlideSettings = {
  cover: false,
  pinned: true,
  hotkey: "Control+Alt+Space",
  nextHotkey: "Control+Alt+N",
  slideMs: 0,
  lingerMs: 2000,
  dwellMs: 100,
};

/** The slide lengths older builds wrote to slide.json as their default (150 ms, M.ORCH-T5134), never the owner's choice. */
export const OLD_SLIDE_MS_DEFAULTS: readonly number[] = [150];

/**
 * What a parsed slide.json holds, as settings; anything missing or of the wrong type is its default. M.ORCH-T5221: the old
 * fadeMs is dropped, and a slideMs equal to an old default reads as unset (today's default) unless slideMsChosen says the owner
 * picked it, so the instant default reaches a file an older build wrote.
 */
export function slideSettingsOf(raw: unknown): SlideSettings {
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const chosen = o.slideMsChosen === true;
  const slideMs = slideMsOf(o.slideMs);
  return {
    cover: typeof o.cover === "boolean" ? o.cover : DEFAULT_SLIDE_SETTINGS.cover,
    hotkey: typeof o.hotkey === "string" ? o.hotkey.trim() : DEFAULT_SLIDE_SETTINGS.hotkey,
    nextHotkey: typeof o.nextHotkey === "string" ? o.nextHotkey.trim() : DEFAULT_SLIDE_SETTINGS.nextHotkey,
    slideMs:
      slideMs === undefined || (!chosen && OLD_SLIDE_MS_DEFAULTS.includes(slideMs))
        ? DEFAULT_SLIDE_SETTINGS.slideMs
        : slideMs,
    lingerMs: lingerMsOf(o.lingerMs) ?? DEFAULT_SLIDE_SETTINGS.lingerMs,
    dwellMs: dwellMsOf(o.dwellMs) ?? DEFAULT_SLIDE_SETTINGS.dwellMs,
    ...(chosen && { slideMsChosen: true as const }),
    // Pinned unless the owner unpinned it (M.ORCH-T5464): a slide.json that names no choice starts pinned.
    pinned: o.pinned !== false,
    ...(o.side === "right" && { side: "right" as const }),
  };
}

/** What takes an Escape before the sidebar does (review fix, M.ORCH-T5129): a dialog (Reply, Stop's confirm, a prompt), an open
 * menu, the hotkey capture, or the Arrange square while its picker is open (M.ORCH-T5216), whose Escape closes the picker. */
export const ESCAPE_TAKERS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], .orch-slide-settings__capture, .orch-arrange__open[aria-expanded="true"]';

/** The page script Main runs on Escape: true when a shown escape taker is open. It runs before the page sees the key, so a
 * dialog Escape is about to close is still there; a hidden one (no box) doesn't count. */
export const escapeTakenScript = (): string =>
  `[...document.querySelectorAll(${JSON.stringify(ESCAPE_TAKERS)})].some((e) => e.getClientRects().length > 0)`;

/** Whether two accelerators are the same keys: Electron reads them without regard to case or spaces. */
export const sameAccelerator = (a: string, b: string): boolean =>
  a.replace(/\s+/g, "").toLowerCase() === b.replace(/\s+/g, "").toLowerCase();

/**
 * The change a settings write may make (review fix, M.ORCH-T5129): only the fields <paramref name="raw"/> names with the right
 * type, trimmed; and a hotkey isn't taken when it is the other hotkey already (both can't be bound to the same keys).
 */
export function slideSettingsChange(current: SlideSettings, raw: unknown): Partial<SlideSettings> {
  const asked = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const change: {
    cover?: boolean;
    hotkey?: string;
    nextHotkey?: string;
    slideMs?: number;
    slideMsChosen?: true;
    lingerMs?: number;
    dwellMs?: number;
    pinned?: boolean;
    side?: SlideSide;
  } = {};
  if (typeof asked.cover === "boolean") change.cover = asked.cover;
  if (asked.side === "left" || asked.side === "right") change.side = asked.side;
  if (typeof asked.pinned === "boolean") change.pinned = asked.pinned;
  const slideMs = slideMsOf(asked.slideMs);
  if (slideMs !== undefined) {
    change.slideMs = slideMs;
    change.slideMsChosen = true;
  }
  const lingerMs = lingerMsOf(asked.lingerMs);
  if (lingerMs !== undefined) change.lingerMs = lingerMs;
  const dwellMs = dwellMsOf(asked.dwellMs);
  if (dwellMs !== undefined) change.dwellMs = dwellMs;
  const hotkey = typeof asked.hotkey === "string" ? asked.hotkey.trim() : undefined;
  const nextHotkey = typeof asked.nextHotkey === "string" ? asked.nextHotkey.trim() : undefined;
  const otherOf = (mine: "hotkey" | "nextHotkey") =>
    mine === "hotkey" ? (nextHotkey ?? current.nextHotkey) : (hotkey ?? current.hotkey);
  if (hotkey !== undefined && (hotkey === "" || !sameAccelerator(hotkey, otherOf("hotkey")))) change.hotkey = hotkey;
  if (nextHotkey !== undefined && (nextHotkey === "" || !sameAccelerator(nextHotkey, otherOf("nextHotkey"))))
    change.nextHotkey = nextHotkey;
  return change;
}

/** The hotkey as people write it: "Control+Alt+Space" reads "Ctrl+Alt+Space"; none reads "off". */
export const hotkeyLabel = (hotkey: string): string =>
  hotkey === "" ? "off" : hotkey.replace(/\bControl\b|\bCommandOrControl\b|\bCmdOrCtrl\b/g, "Ctrl");

/** A screen rectangle (Electron's Rectangle, without importing Electron). */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The sidebar's width. */
export const SLIDE_WIDTH = 360;

/** The display whose <paramref name="side"/> edge the point rests on (M.ORCH-T5301): on its outermost column that side, with no
 * other display just beyond it. */
export function edgeDisplay<D extends { readonly bounds: Rect }>(
  point: { x: number; y: number },
  displays: readonly D[],
  side: SlideSide = "left",
): D | undefined {
  const step = side === "right" ? 1 : -1;
  return displays.find(
    (d) =>
      point.x === (side === "right" ? d.bounds.x + d.bounds.width - 1 : d.bounds.x) &&
      point.y >= d.bounds.y &&
      point.y < d.bounds.y + d.bounds.height &&
      !displays.some(
        (o) =>
          o !== d &&
          point.x + step >= o.bounds.x &&
          point.x + step < o.bounds.x + o.bounds.width &&
          point.y >= o.bounds.y &&
          point.y < o.bounds.y + o.bounds.height,
      ),
  );
}

/**
 * Where the sidebar slides in: its screen's own left edge, never the work area's (M.ORCH-T5270, M.ORCH-T5273), so its left edge is
 * never right of the screen's, pinned or not. Pinned, Windows has taken the bar's strip out of the work area, so a reveal by the
 * work area put it beside its own empty strip until the dock pulled it back; any other bar on that edge did the same.
 */
export function edgeArea(screenBounds: Rect, workArea: Rect, side: SlideSide = "left"): Rect {
  // At the right edge (M.ORCH-T5301) the same from the screen's own right edge.
  if (side === "right")
    return {
      x: workArea.x,
      y: workArea.y,
      width: screenBounds.x + screenBounds.width - workArea.x,
      height: workArea.height,
    };
  return {
    x: screenBounds.x,
    y: workArea.y,
    width: workArea.x + workArea.width - screenBounds.x,
    height: workArea.height,
  };
}

/** Whether <paramref name="point"/> is off <paramref name="bounds"/> (M.ORCH-T5298): the unpinned sidebar slides back out then. */
export function pointerOff(point: { x: number; y: number }, bounds: Rect): boolean {
  return point.x < bounds.x || point.x >= bounds.x + bounds.width || point.y < bounds.y || point.y >= bounds.y + bounds.height;
}

/** The sidebar's bounds on a work area, slid <paramref name="shown"/> of the way in (0 hidden, 1 in place), from its
 * <paramref name="side"/> edge (M.ORCH-T5301): out by exactly its width either way. */
export function slideBounds(work: Rect, shown: number, side: SlideSide = "left"): Rect {
  const width = Math.min(SLIDE_WIDTH, work.width);
  const x = side === "right" ? work.x + work.width - width * shown : work.x - width + width * shown;
  return { x: Math.round(x), y: work.y, width, height: work.height };
}

/** The page reads and writes the slide-in settings through Main over these (M.ORCH-T5128). */
export const SLIDE_SETTINGS_GET_CHANNEL = "orchestrator:slide-settings-get";
export const SLIDE_SETTINGS_SET_CHANNEL = "orchestrator:slide-settings-set";

/** A key press as the hotkey capture sees it: the DOM's key and code, and which modifiers were held. */
export interface PressedKeys {
  readonly key: string;
  readonly code: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly meta: boolean;
}

const MODIFIER_KEYS = new Set(["Control", "Alt", "Shift", "Meta", "AltGraph", "OS"]);

/** A DOM key code's Electron accelerator key: KeyA reads A, Digit1 reads 1, F1 to F24, Space, arrows and the like. */
function acceleratorKey(code: string): string | undefined {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
  if (/^Numpad[0-9]$/.test(code)) return `num${code.slice(6)}`;
  const named: Readonly<Record<string, string>> = {
    Space: "Space",
    Tab: "Tab",
    Enter: "Enter",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Backquote: "`",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Comma: ",",
    Period: ".",
    Slash: "/",
  };
  return named[code];
}

/**
 * The Electron accelerator for a key press while capturing a hotkey (M.ORCH-T5128): its modifiers, in Electron's order, then
 * its key, read from the physical key so a layout or Shift doesn't change it. Undefined while only modifiers are held, for a
 * key it can't name, and for a plain key with no Ctrl, Alt or Win (a global hotkey that steals ordinary typing). F-keys alone
 * are allowed.
 */
export function acceleratorOf(pressed: PressedKeys): string | undefined {
  if (MODIFIER_KEYS.has(pressed.key)) return undefined;
  const key = acceleratorKey(pressed.code);
  if (!key) return undefined;
  const isFunctionKey = /^F\d+$/.test(key);
  if (!pressed.ctrl && !pressed.alt && !pressed.meta && !isFunctionKey) return undefined;
  return [pressed.ctrl && "Control", pressed.alt && "Alt", pressed.shift && "Shift", pressed.meta && "Super", key]
    .filter((part): part is string => typeof part === "string")
    .join("+");
}
