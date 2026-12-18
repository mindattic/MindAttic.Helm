import { app as electronApp, type BrowserWindow, type RenderProcessGoneDetails, type WebContents } from "electron";

// M.ORCH-T5460: the page's renderer died of out-of-memory and nothing loaded it again, so the main process, tray and slide-in
// carried on around an empty window: every slide-in showed a blank white strip until SideBar was restarted. A renderer that
// goes for any reason but a clean exit is reloaded, at most RELOADS_PER_WINDOW times in WINDOW_MS so a page that crashes as it
// loads doesn't spin; a reveal of a page whose renderer is gone reloads it too (reloadIfCrashed).

/** How many reloads a minute at most. */
const RELOADS_PER_WINDOW = 3;
const WINDOW_MS = 60_000;

export interface RecoveryLog {
  readonly info: (category: string, message: string) => void;
  readonly warn: (category: string, message: string) => void;
}

/** Whether a renderer gone this way should be loaded again: everything but a clean exit. */
export const reloadAfter = (reason: RenderProcessGoneDetails["reason"]): boolean => reason !== "clean-exit";

/** Reloads <paramref name="getWindow"/>'s page whenever its renderer is gone; returns what a reveal calls to check first. */
export function installRendererRecovery(
  getWindow: () => BrowserWindow | undefined,
  log: RecoveryLog,
): { readonly reloadIfCrashed: () => void } {
  const recent: number[] = [];
  let gaveUpLogged = false;

  const reload = (contents: WebContents, why: string) => {
    const now = Date.now();
    while (recent.length > 0 && now - (recent[0] ?? now) > WINDOW_MS) recent.shift();
    if (recent.length >= RELOADS_PER_WINDOW) {
      if (!gaveUpLogged) log.warn("renderer", `Not reloading the page again (${why}): ${String(RELOADS_PER_WINDOW)} reloads in the last minute.`);
      gaveUpLogged = true;
      return;
    }
    recent.push(now);
    gaveUpLogged = false;
    log.info("renderer", `Reloading the page: ${why}.`);
    contents.reload();
  };

  electronApp.on("render-process-gone", (_event, contents, details) => {
    const window = getWindow();
    if (!window || window.isDestroyed() || contents !== window.webContents) return;
    if (!reloadAfter(details.reason)) return;
    // A moment's pause, so Chromium has finished tearing the old renderer down before the new one starts.
    setTimeout(() => {
      if (!contents.isDestroyed()) reload(contents, `its renderer was gone (${details.reason})`);
    }, 500);
  });

  return {
    reloadIfCrashed: () => {
      const window = getWindow();
      if (!window || window.isDestroyed()) return;
      if (window.webContents.isCrashed()) reload(window.webContents, "it was revealed with its renderer gone");
    },
  };
}
