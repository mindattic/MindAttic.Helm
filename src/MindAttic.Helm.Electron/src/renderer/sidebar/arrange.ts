// The Arrange strip's data (M.ORCH-T5118), apart from its React so it can be tested alone.

/** The arrangements offered (M.ORCH-T5118): columns x rows. */
export const ARRANGEMENTS: readonly { readonly cols: number; readonly rows: number }[] = [
  { cols: 2, rows: 1 },
  { cols: 3, rows: 1 },
  { cols: 3, rows: 2 },
  { cols: 6, rows: 1 },
  { cols: 6, rows: 3 },
];

/** The CLIs an arrangement places: those whose windows are open first, then the rest, in tree order. */
export function arrangeOrder(tabIds: readonly string[], shown: (tabId: string) => boolean): string[] {
  return [...tabIds.filter(shown), ...tabIds.filter((id) => !shown(id))];
}

/** An arrangement's name, as its button says it: "3x2". */
export const arrangementName = (cols: number, rows: number): string => `${String(cols)}x${String(rows)}`;
