/** The class on <html> while Helm is the slide-in sidebar (M.ORCH-T5117): the page shows the tree alone. */
export const SLIDE_CLASS = "orch-slide";

/** The window event Main fires in the page each time the sidebar slides in, so Find takes the keyboard (M.ORCH-T5121). */
export const SLIDE_IN_EVENT = "orch-slide-in";

/** The slide-in sidebar's settings (M.ORCH-T5119, M.ORCH-T5120). */
export interface SlideSettings {
  /** Whether the translucent, click-taking cover sits behind the sidebar while it's in. */
  readonly cover: boolean;
  /** The global hotkey that slides it in or away, as an Electron accelerator; empty turns it off. */
  readonly hotkey: string;
}

/** Off for the cover; Ctrl+Alt+Space for the hotkey. */
export const DEFAULT_SLIDE_SETTINGS: SlideSettings = { cover: false, hotkey: "Control+Alt+Space" };

/** What a parsed slide.json holds, as settings; anything missing or of the wrong type is its default. */
export function slideSettingsOf(raw: unknown): SlideSettings {
  const o = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    cover: typeof o.cover === "boolean" ? o.cover : DEFAULT_SLIDE_SETTINGS.cover,
    hotkey: typeof o.hotkey === "string" ? o.hotkey.trim() : DEFAULT_SLIDE_SETTINGS.hotkey,
  };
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

/** The display whose left edge the point rests on: on its leftmost column, with no other display just left of it. */
export function edgeDisplay<D extends { readonly bounds: Rect }>(point: { x: number; y: number }, displays: readonly D[]): D | undefined {
  return displays.find(
    (d) =>
      point.x === d.bounds.x &&
      point.y >= d.bounds.y &&
      point.y < d.bounds.y + d.bounds.height &&
      !displays.some((o) => o !== d && point.x - 1 >= o.bounds.x && point.x - 1 < o.bounds.x + o.bounds.width && point.y >= o.bounds.y && point.y < o.bounds.y + o.bounds.height),
  );
}

/** The sidebar's bounds on a work area, slid <paramref name="shown"/> of the way in (0 hidden, 1 in place). */
export function slideBounds(work: Rect, shown: number): Rect {
  const width = Math.min(SLIDE_WIDTH, work.width);
  return { x: Math.round(work.x - width + width * shown), y: work.y, width, height: work.height };
}
