import { mkdirSync, readFileSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SLIDE_SETTINGS, slideSettingsOf, type SlideSettings } from "../shared/slide";

// The slide-in sidebar's own settings (M.ORCH-T5119, M.ORCH-T5120), in %LOCALAPPDATA%\MindAttic\SideBar\slide.json: whether the
// translucent cover sits behind it, and the global hotkey that slides it in or away. The tray edits them; a hand edit of the
// file is picked up within a second.

/** The settings file's folder. */
const folder = (): string => join(process.env.LOCALAPPDATA ?? ".", "MindAttic", "SideBar");

/** The settings file. */
export const slideSettingsFile = (): string => join(folder(), "slide.json");

/** The settings as they are now; a missing or broken file reads as the defaults. */
export function readSlideSettings(): SlideSettings {
  try {
    return slideSettingsOf(JSON.parse(readFileSync(slideSettingsFile(), "utf8")));
  } catch {
    return DEFAULT_SLIDE_SETTINGS;
  }
}

/** Writes <paramref name="change"/> over the settings; what they are now. */
export function writeSlideSettings(change: Partial<SlideSettings>): SlideSettings {
  const next = { ...readSlideSettings(), ...change };
  mkdirSync(folder(), { recursive: true });
  writeFileSync(slideSettingsFile(), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

/** Writes the defaults when there's no file yet, so there's always one to open and edit. */
export function ensureSlideSettingsFile(): void {
  try {
    readFileSync(slideSettingsFile());
  } catch {
    writeSlideSettings({});
  }
}

/** Calls <paramref name="onChange"/> with the settings whenever the file changes; the returned function stops it. */
export function watchSlideSettings(onChange: (settings: SlideSettings) => void): () => void {
  const file = slideSettingsFile();
  const listener = () => {
    onChange(readSlideSettings());
  };
  watchFile(file, { interval: 1000 }, listener);
  return () => {
    unwatchFile(file, listener);
  };
}
