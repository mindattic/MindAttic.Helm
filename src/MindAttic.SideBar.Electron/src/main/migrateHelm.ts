import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

/** A folder SideBar's state moves from (M.ORCH-T5258): the one Helm kept, and the one SideBar keeps. */
export interface StateMove {
  readonly from: string;
  readonly to: string;
}

/**
 * Helm became SideBar (M.ORCH-T5258), and the folders named after it with it: Electron's own state (the page's local storage:
 * pins, folds, colours) in `<appData>\MindAttic Helm`, and the slide-in's slide.json (the pin, the hotkeys) in
 * `%LOCALAPPDATA%\MindAttic\Helm`. Each is copied to SideBar's name once, at the first start, when SideBar has no folder of its own
 * yet; the old one is left as it was.
 */
export function helmStateMoves(appData: string, localAppData: string | undefined): StateMove[] {
  return [
    { from: join(appData, "MindAttic Helm"), to: join(appData, "MindAttic SideBar") },
    ...(localAppData
      ? [{ from: join(localAppData, "MindAttic", "Helm"), to: join(localAppData, "MindAttic", "SideBar") }]
      : []),
  ];
}

/** Copies each of `moves` whose old folder is there and new one isn't; what was copied. A file that can't be read (a running
 * Helm's lock) is skipped rather than stopping the rest. Never throws. */
export function moveHelmState(
  moves: readonly StateMove[],
  copy: (from: string, to: string) => void = (from, to) => {
    cpSync(from, to, { recursive: true, errorOnExist: false, force: false });
  },
  exists: (path: string) => boolean = existsSync,
): StateMove[] {
  const done: StateMove[] = [];
  for (const move of moves) {
    if (!exists(move.from) || exists(move.to)) continue;
    try {
      copy(move.from, move.to);
      done.push(move);
    } catch {
      // Partly copied is still better than nothing; the rest starts fresh.
      done.push(move);
    }
  }
  return done;
}
