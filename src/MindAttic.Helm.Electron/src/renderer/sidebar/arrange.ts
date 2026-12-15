// The Arrange strip's data (M.ORCH-T5118), apart from its React so it can be tested alone.

/** A grid size: columns x rows. */
export interface GridSize {
  readonly cols: number;
  readonly rows: number;
}

/** The largest grid the engine lays out (CliWindows.GridAsked): 12 columns by 6 rows. */
export const GRID_MAX: GridSize = { cols: 12, rows: 6 };

/** How much of the picker shows before the selection nears its edge (M.ORCH-T5132). */
export const GRID_START: GridSize = { cols: 6, rows: 3 };

/** The CLIs an arrangement places: those whose windows are open first, then the rest, in tree order. */
export function arrangeOrder(tabIds: readonly string[], shown: (tabId: string) => boolean): string[] {
  return [...tabIds.filter(shown), ...tabIds.filter((id) => !shown(id))];
}

const clamp = (n: number, max: number): number => Math.min(max, Math.max(1, Math.trunc(n)));

/** A grid size held to 1..12 columns and 1..6 rows. */
export const clampGrid = (cols: number, rows: number): GridSize => ({
  cols: clamp(cols, GRID_MAX.cols),
  rows: clamp(rows, GRID_MAX.rows),
});

/** The size picked by the picker's cell at a zero-based column and row: everything from the top-left to it. */
export const gridAt = (col: number, row: number): GridSize => clampGrid(col + 1, row + 1);

/** The picker's visible cells: the starting area, grown one past the selection until the maximum, as Word's table picker does. */
export const visibleGrid = (selection: GridSize | undefined): GridSize => ({
  cols: Math.min(GRID_MAX.cols, Math.max(GRID_START.cols, (selection?.cols ?? 0) + 1)),
  rows: Math.min(GRID_MAX.rows, Math.max(GRID_START.rows, (selection?.rows ?? 0) + 1)),
});

/** What a size will do, as the picker says it: "3 x 2 · 6 CLIs", counting only the CLIs that run. */
export function gridLabel(size: GridSize, running: number): string {
  const placed = Math.max(0, Math.min(size.cols * size.rows, running));
  return `${String(size.cols)} x ${String(size.rows)} · ${String(placed)} ${placed === 1 ? "CLI" : "CLIs"}`;
}

/**
 * The size a key moves the picker to: the arrows grow or shrink it by one cell, Home goes to 1 x 1 and End to the maximum;
 * undefined for any other key. With nothing picked yet, any of them starts at 1 x 1.
 */
export function gridStep(selection: GridSize | undefined, key: string): GridSize | undefined {
  const moves: Record<string, [number, number]> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowDown: [0, 1],
    ArrowUp: [0, -1],
  };
  if (key === "Home") return clampGrid(1, 1);
  if (key === "End") return GRID_MAX;
  const move = moves[key];
  if (!move) return undefined;
  if (!selection) return clampGrid(1, 1);
  return clampGrid(selection.cols + move[0], selection.rows + move[1]);
}
