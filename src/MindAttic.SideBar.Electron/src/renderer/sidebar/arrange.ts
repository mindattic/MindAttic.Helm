// The Arrange strip's data (M.ORCH-T5118), apart from its React so it can be tested alone.

import { GRID_MAX, type GridSize } from "../../shared/arrangePicker";

export { GRID_MAX, type GridSize } from "../../shared/arrangePicker";

/** The CLIs an arrangement places: those whose windows are open first, then the rest, in tree order. */
export function arrangeOrder(tabIds: readonly string[], shown: (tabId: string) => boolean): string[] {
  return [...tabIds.filter(shown), ...tabIds.filter((id) => !shown(id))];
}

const clamp = (n: number, max: number): number => Math.min(max, Math.max(1, Math.trunc(n)));

/** A grid size held to 1 x 1 up to <paramref name="max"/> (12 columns by 6 rows unless the picker's cap is smaller). */
export const clampGrid = (cols: number, rows: number, max: GridSize = GRID_MAX): GridSize => ({
  cols: clamp(cols, max.cols),
  rows: clamp(rows, max.rows),
});

/** The size picked by the picker's cell at a zero-based column and row: everything from the top-left to it. */
export const gridAt = (col: number, row: number, max: GridSize = GRID_MAX): GridSize =>
  clampGrid(col + 1, row + 1, max);

/** What a size will do, as the picker says it: "3 x 2 · 6 CLIs", counting only the CLIs that run. */
export function gridLabel(size: GridSize, running: number): string {
  const placed = Math.max(0, Math.min(size.cols * size.rows, running));
  return `${String(size.cols)} x ${String(size.rows)} · ${String(placed)} ${placed === 1 ? "CLI" : "CLIs"}`;
}

/**
 * The size a key moves the picker to: the arrows grow or shrink it by one cell, Home goes to 1 x 1 and End to the maximum
 * (the picker's cap); undefined for any other key. With nothing picked yet, any of them starts at 1 x 1.
 */
export function gridStep(selection: GridSize | undefined, key: string, max: GridSize = GRID_MAX): GridSize | undefined {
  const moves: Record<string, [number, number]> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowDown: [0, 1],
    ArrowUp: [0, -1],
  };
  if (key === "Home") return clampGrid(1, 1, max);
  if (key === "End") return max;
  const move = moves[key];
  if (!move) return undefined;
  if (!selection) return clampGrid(1, 1, max);
  return clampGrid(selection.cols + move[0], selection.rows + move[1], max);
}
