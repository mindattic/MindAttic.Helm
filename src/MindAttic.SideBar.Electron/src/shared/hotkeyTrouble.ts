import { hotkeyLabel, sameAccelerator } from "./slide";

// M.ORCH-T5220: a slide-in or next-waiting hotkey Main couldn't bind (another app holds it, or it isn't a key combination) is
// told to the owner, once per change as a notification and for as long as it lasts as a banner at the top of the sidebar,
// which offers the first free key from HOTKEY_FALLBACKS. Main never rebinds the owner's choice on its own.

/** Which of slide.json's two hotkeys. */
export type HotkeyName = "hotkey" | "nextHotkey";

/** A hotkey slide.json names that Main couldn't bind. */
export interface HotkeyTrouble {
  readonly which: HotkeyName;
  /** The keys slide.json names, as an Electron accelerator. */
  readonly wanted: string;
  /** Why: another app holds them, or Electron doesn't read them as keys. */
  readonly reason: "taken" | "invalid";
  /** The keys still bound instead (the ones before a change), if any. */
  readonly kept?: string;
  /** The first fallback Main found free, offered in the banner. */
  readonly free?: string;
}

/** The fallbacks Main tries, in order, for a hotkey it couldn't bind; the first free one is offered, never taken unasked. */
export const HOTKEY_FALLBACKS: readonly string[] = [
  "Control+Alt+`",
  "Control+Alt+H",
  "Control+Alt+J",
  "Control+Shift+Space",
  "Control+Alt+S",
];

/** The first of <paramref name="candidates"/> that isn't one of <paramref name="avoid"/> and <paramref name="isFree"/> says is free. */
export function firstFreeHotkey(
  candidates: readonly string[],
  avoid: readonly string[],
  isFree: (accelerator: string) => boolean,
): string | undefined {
  return candidates.find((candidate) => !avoid.some((taken) => sameAccelerator(taken, candidate)) && isFree(candidate));
}

const hotkeyWord = (which: HotkeyName): string => (which === "hotkey" ? "slide-in hotkey" : "next-waiting hotkey");

/** The plain sentence the banner and the notification say. */
export function hotkeyTroubleText(trouble: HotkeyTrouble): string {
  const keys =
    trouble.reason === "taken"
      ? `${hotkeyLabel(trouble.wanted)} is taken by another app`
      : `${JSON.stringify(trouble.wanted)} isn't a key combination SideBar can use`;
  const effect = trouble.kept ? `stays ${hotkeyLabel(trouble.kept)}` : "isn't working";
  const edge =
    trouble.which === "hotkey" ? " Resting the pointer on a screen's left edge still slides the sidebar in." : "";
  return `${keys}, so the ${hotkeyWord(trouble.which)} ${effect}.${edge}`;
}

/** The notification for a trouble: a title and the sentence, with the free key when there is one. */
export const hotkeyTroubleNotice = (trouble: HotkeyTrouble): { title: string; body: string } => ({
  title: `SideBar's ${hotkeyWord(trouble.which)} isn't bound`,
  body:
    hotkeyTroubleText(trouble) +
    (trouble.free ? ` ${hotkeyLabel(trouble.free)} is free: the sidebar's banner switches to it.` : ""),
});

/** What tells two troubles apart, so the notification comes once per change, not at every check. */
export const hotkeyTroubleKey = (trouble: HotkeyTrouble): string =>
  `${trouble.which}|${trouble.reason}|${trouble.wanted.replace(/\s+/g, "").toLowerCase()}`;

/** The page global Main sets to the troubles now, and the window event it fires after each set. */
export const HOTKEY_TROUBLE_GLOBAL = "__orchHotkeyTrouble";
export const HOTKEY_TROUBLE_EVENT = "orch-hotkey-trouble";
/** The window event the banner's Change fires; the Slide-in settings open and capture that hotkey (detail: its HotkeyName). */
export const HOTKEY_CAPTURE_EVENT = "orch-hotkey-capture";

/** The page script Main runs to hand the troubles over: the global, then the event. */
export const hotkeyTroubleScript = (troubles: readonly HotkeyTrouble[]): string =>
  `globalThis[${JSON.stringify(HOTKEY_TROUBLE_GLOBAL)}] = ${JSON.stringify(troubles)};` +
  `globalThis.dispatchEvent(new Event(${JSON.stringify(HOTKEY_TROUBLE_EVENT)}))`;

const isString = (value: unknown): value is string => typeof value === "string";

/** The troubles as the page reads the global: anything malformed is left out. */
export function hotkeyTroublesOf(raw: unknown): HotkeyTrouble[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown): HotkeyTrouble[] => {
    if (typeof item !== "object" || item === null) return [];
    const o = item as Record<string, unknown>;
    if ((o.which !== "hotkey" && o.which !== "nextHotkey") || !isString(o.wanted)) return [];
    if (o.reason !== "taken" && o.reason !== "invalid") return [];
    return [
      {
        which: o.which,
        wanted: o.wanted,
        reason: o.reason,
        ...(isString(o.kept) && o.kept !== "" && { kept: o.kept }),
        ...(isString(o.free) && o.free !== "" && { free: o.free }),
      },
    ];
  });
}
