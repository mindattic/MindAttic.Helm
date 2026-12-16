import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { IpcChannel } from "@mindattic/electron-bridge/main";
import { AppTray, isTrustedSender, type MindAtticApp } from "@mindattic/electron-main";
import { app as electronApp, ipcMain, nativeImage, shell } from "electron";
import {
  closeHides,
  type DaemonState,
  daemonStateOf,
  dotBitmap,
  REDEPLOY_EVENT,
  TRAY_DAEMON_CHANNEL,
  TRAY_WAITING_CHANNEL,
  trayToolTip,
  waitingCountFrom,
  trayAction,
  trayDot,
  trayIconName,
  trayModel,
} from "../shared/tray";
import type { SlideSettings } from "../shared/slide";
import { readSlideSettings, slideSettingsFile, watchSlideSettings, writeSlideSettings } from "./slideSettings";
import { slideModeOn } from "./slide";

const ICON_SIZE = 16;

/** The tray dot written as a PNG under the app's data folder, since the kit tray takes an icon path. */
function iconFile(daemonRunning: DaemonState): string {
  const image = nativeImage.createFromBitmap(Buffer.from(dotBitmap(ICON_SIZE, trayDot(daemonRunning))), {
    width: ICON_SIZE,
    height: ICON_SIZE,
  });
  const file = join(electronApp.getPath("userData"), trayIconName(daemonRunning));
  writeFileSync(file, image.toPNG());
  return file;
}

/**
 * The tray (M.ORCH-T3751), as WPF's Tray: the kit tray model with Show, New CLI, Restart Daemon and Exit; a click on the
 * icon brings the window back, and closing or minimizing the main window hides it here instead of quitting. Only Exit (or
 * Windows ending the session) quits. The dot, the tooltip and the menu's Daemon line follow hostStats.daemonRunning as the
 * renderer sends it (M.ORCH-T4288); the kit tray takes its icon once, so a change of state makes the tray again.
 */
export function installTray(app: MindAtticApp): void {
  let quitting = false;
  electronApp.on("before-quit", () => {
    quitting = true;
  });

  const show = () => {
    const window = app.mainWindow;
    if (!window || window.isDestroyed()) return undefined;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return window;
  };

  const slideNow = (): SlideSettings | undefined => (slideModeOn() ? readSlideSettings() : undefined);
  const make = (daemonRunning: DaemonState) =>
    new AppTray(
      trayModel(iconFile(daemonRunning), daemonRunning, slideNow(), waiting),
      (id, checked) => {
        const action = trayAction(id);
        // The watcher below remakes the menu once the file changes.
        if (action?.kind === "slideCover") writeSlideSettings({ cover: checked ?? !readSlideSettings().cover });
        if (action?.kind === "slideHotkey") void shell.openPath(slideSettingsFile());
        if (action?.kind === "show") show();
        if (action?.kind === "run")
          show()?.webContents.send(IpcChannel.menuCommand, { id: action.command, source: "tray" });
        // M.ORCH-T5308: the page runs it (it holds the UiHost connection), without sliding the sidebar in.
        if (action?.kind === "redeploy")
          void app.mainWindow?.webContents
            .executeJavaScript(`globalThis.dispatchEvent(new Event(${JSON.stringify(REDEPLOY_EVENT)}))`)
            .catch(() => undefined);
        if (action?.kind === "exit") {
          quitting = true;
          electronApp.quit();
        }
      },
      () => {
        show();
      },
    );
  let shown: DaemonState = null;
  // How many CLIs wait on you (M.ORCH-T5130), in the tooltip; changed in place, so the tray doesn't flicker.
  let waiting = 0;
  let tray = make(shown);
  ipcMain.handle(TRAY_DAEMON_CHANNEL, (event, raw: unknown) => {
    if (!isTrustedSender(event, app.origin)) throw new Error("This IPC call is not allowed from this frame.");
    const daemonRunning = daemonStateOf(raw);
    if (daemonRunning === shown || quitting) return;
    shown = daemonRunning;
    tray.destroy();
    tray = make(shown);
  });
  ipcMain.handle(TRAY_WAITING_CHANNEL, (event, raw: unknown) => {
    if (!isTrustedSender(event, app.origin)) throw new Error("This IPC call is not allowed from this frame.");
    const count = waitingCountFrom(raw);
    if (count === waiting || quitting) return;
    waiting = count;
    tray.setToolTip(trayToolTip(shown, waiting));
  });
  // slide.json changed (the checkbox, or a hand edit of the hotkey): the menu shows what it says now.
  const stopWatching = slideModeOn()
    ? watchSlideSettings(() => {
        if (quitting) return;
        tray.destroy();
        tray = make(shown);
      })
    : () => undefined;
  electronApp.on("will-quit", () => {
    stopWatching();
    tray.destroy();
  });

  const window = app.mainWindow;
  if (!window) return;
  window.on("session-end", () => {
    quitting = true;
  });
  window.on("close", (event) => {
    if (!closeHides(quitting)) return;
    event.preventDefault();
    window.hide();
  });
  window.on("minimize", () => {
    window.hide();
  });
}
