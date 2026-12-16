import type { MenuItemModel, TrayModel } from "@mindattic/electron-main";
import { hotkeyLabel, type SlideSettings } from "./slide";

/** The tray menu's command ids; New CLI is the renderer's own command, run there as a menu click. */
export const TRAY_IDS = {
  show: "orchestrator.tray.show",
  newCli: "orchestrator.newCli",
  restartDaemon: "orchestrator.daemon.restart",
  slideCover: "orchestrator.tray.slideCover",
  slideHotkey: "orchestrator.tray.slideHotkey",
  redeploy: "orchestrator.tray.redeploy",
  exit: "orchestrator.tray.exit",
} as const;

/** The tray's Redeploy (M.ORCH-T5308) is fired on the page as this event; the version label (AppVersion) runs it there, as
 * its own Redeploy, since only the page holds the UiHost connection. */
export const REDEPLOY_EVENT = "orch-redeploy";

export const TRAY_TOOLTIP = "MindAttic SideBar";

/** The renderer tells Main the hostStats slice's daemonRunning over this channel, since only the renderer holds the UiHost connection. */
export const TRAY_DAEMON_CHANNEL = "orchestrator:tray-daemon";

/** hostStats.daemonRunning: whether this machine's daemon holds its mutex, or null while no host has read it. */
export type DaemonState = boolean | null;

/** What came over the channel as a DaemonState: anything but true or false is not read yet. */
export const daemonStateOf = (raw: unknown): DaemonState => (typeof raw === "boolean" ? raw : null);

/** The menu's status line's id; the line is disabled, so it is never clicked. */
export const TRAY_DAEMON_LINE = "orchestrator.tray.daemon";

/**
 * WPF's tray menu (Tray.BuildMenu): the Daemon: running or Daemon: down line, Show (its Open Dashboard), New CLI, Restart
 * Daemon, enabled only while the daemon is down, then Exit, the only way to quit. Not read yet, the line is left out.
 */
export function trayMenu(daemonRunning: DaemonState = null, slide?: SlideSettings): MenuItemModel[] {
  return [
    ...(daemonRunning === null
      ? []
      : [
          { id: TRAY_DAEMON_LINE, label: daemonRunning ? "Daemon: running" : "Daemon: down", enabled: false },
          { type: "separator" as const },
        ]),
    { id: TRAY_IDS.show, label: "Show" },
    { id: TRAY_IDS.newCli, label: "New CLI…" },
    { id: TRAY_IDS.restartDaemon, label: "Restart Daemon", enabled: daemonRunning === false },
    // The slide-in sidebar's settings (M.ORCH-T5119, M.ORCH-T5120), only while SideBar is the slide-in.
    ...(slide
      ? [
          { type: "separator" as const },
          {
            id: TRAY_IDS.slideCover,
            label: "Dim the desktop behind the sidebar",
            type: "checkbox" as const,
            checked: slide.cover,
          },
          { id: TRAY_IDS.slideHotkey, label: `Slide-in hotkey: ${hotkeyLabel(slide.hotkey)} (edit…)` },
        ]
      : []),
    { type: "separator" },
    // M.ORCH-T5308: the version label's Redeploy, from the tray too; Exit quits SideBar.
    { id: TRAY_IDS.redeploy, label: "Redeploy" },
    { id: TRAY_IDS.exit, label: "Exit" },
  ];
}

/** The page tells the tray how many CLIs wait on you over this (M.ORCH-T5130). */
export const TRAY_WAITING_CHANNEL = "orchestrator:tray-waiting";

/** A waiting count as the tray takes it: a whole number from 0, anything else 0. */
export const waitingCountFrom = (raw: unknown): number =>
  typeof raw === "number" && Number.isInteger(raw) && raw > 0 ? raw : 0;

/** WPF's tray tooltip (Tray.Refresh): the app's name, then daemon running or daemon down once it has been read, then how many
 * CLIs wait on you when any do (M.ORCH-T5130). */
export const trayToolTip = (daemonRunning: DaemonState = null, waiting = 0): string =>
  (daemonRunning === null ? TRAY_TOOLTIP : `${TRAY_TOOLTIP} - daemon ${daemonRunning ? "running" : "down"}`) +
  (waiting > 0 ? ` - ${String(waiting)} waiting on you` : "");

/** The kit tray model for an icon at `icon`. */
export const trayModel = (
  icon: string,
  daemonRunning: DaemonState = null,
  slide?: SlideSettings,
  waiting = 0,
): TrayModel => ({
  icon,
  toolTip: trayToolTip(daemonRunning, waiting),
  menu: trayMenu(daemonRunning, slide),
});

/** What a tray click does in Main: show the window, show it and run a renderer command, or quit. */
export type TrayAction =
  | { readonly kind: "show" }
  | { readonly kind: "run"; readonly command: string }
  | { readonly kind: "exit" }
  | { readonly kind: "redeploy" }
  | { readonly kind: "slideCover" }
  | { readonly kind: "slideHotkey" }
  | undefined;

export function trayAction(id: string): TrayAction {
  switch (id) {
    case TRAY_IDS.show:
      return { kind: "show" };
    case TRAY_IDS.newCli:
    case TRAY_IDS.restartDaemon:
      return { kind: "run", command: id };
    case TRAY_IDS.exit:
      return { kind: "exit" };
    case TRAY_IDS.redeploy:
      return { kind: "redeploy" };
    case TRAY_IDS.slideCover:
      return { kind: "slideCover" };
    case TRAY_IDS.slideHotkey:
      return { kind: "slideHotkey" };
    default:
      return undefined;
  }
}

/**
 * Close to tray (WPF's Tray.CloseToTray): closing the main window hides it unless the app is quitting (the tray's Exit, or
 * Windows ending the session). Minimizing hides it too (Tray.MinimizeToTray).
 */
export const closeHides = (quitting: boolean): boolean => !quitting;

/**
 * The tray icon's pixels, as WPF's Tray.Dot: a filled circle in `rgb` on a transparent `size` square, premultiplied BGRA
 * rows (what Electron's nativeImage.createFromBitmap reads), so no asset file is needed.
 */
export function dotBitmap(size: number, rgb: readonly [number, number, number]): Uint8Array {
  const pixels = new Uint8Array(size * size * 4);
  const centre = (size - 1) / 2;
  const radius = size / 2 - 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x - centre, y - centre);
      const alpha = Math.max(0, Math.min(1, radius + 0.5 - distance));
      const at = (y * size + x) * 4;
      pixels[at] = Math.round(rgb[2] * alpha);
      pixels[at + 1] = Math.round(rgb[1] * alpha);
      pixels[at + 2] = Math.round(rgb[0] * alpha);
      pixels[at + 3] = Math.round(alpha * 255);
    }
  }
  return pixels;
}

/** WPF's healthy tray dot colour (#2EA043). */
export const TRAY_DOT: readonly [number, number, number] = [0x2e, 0xa0, 0x43];
/** WPF's down tray dot colour (#D93B3B). */
export const TRAY_DOT_DOWN: readonly [number, number, number] = [0xd9, 0x3b, 0x3b];
/** The dot before the daemon's state has been read: grey, neither running nor down. */
export const TRAY_DOT_UNKNOWN: readonly [number, number, number] = [0x8b, 0x94, 0x9e];

export const trayDot = (daemonRunning: DaemonState = null): readonly [number, number, number] =>
  daemonRunning === null ? TRAY_DOT_UNKNOWN : daemonRunning ? TRAY_DOT : TRAY_DOT_DOWN;

/** The icon file's name under the app's data folder, one per state so a swap never rewrites the file the tray shows. */
export const trayIconName = (daemonRunning: DaemonState = null): string =>
  daemonRunning === null ? "tray.png" : daemonRunning ? "tray-running.png" : "tray-down.png";
