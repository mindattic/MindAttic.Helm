/** Dock to the left edge (M.ORCH-T5113): Main puts the window at its screen's left edge, full height, over this channel. */
export const DOCK_LEFT_CHANNEL = "orchestrator:dock-left";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The narrowest and widest a docked SideBar is: the sidebar tree fits, and most of the screen stays for the CLIs' windows. */
export const DOCK_MIN_WIDTH = 300;
export const DOCK_MAX_FRACTION = 0.3;

/** The docked window's bounds in `workArea`: its left edge, its full height, the window's own width kept within the limits. */
export function dockLeftBounds(workArea: Rect, current: Rect): Rect {
  const widest = Math.max(DOCK_MIN_WIDTH, Math.floor(workArea.width * DOCK_MAX_FRACTION));
  const width = Math.min(widest, Math.max(DOCK_MIN_WIDTH, current.width));
  return { x: workArea.x, y: workArea.y, width, height: workArea.height };
}
