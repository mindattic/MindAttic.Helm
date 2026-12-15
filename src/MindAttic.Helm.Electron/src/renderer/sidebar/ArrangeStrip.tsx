import { toast, Tooltip } from "@mindattic/electron-react";
import { host } from "../host";
import { terminalTabsOf } from "./LoginMenu";
import { windowShownOf } from "./sidebarNodes";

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

/**
 * The sidebar's Arrange strip (M.ORCH-T5118): one button per arrangement, drawn as its little grid. A press lays this machine's
 * CLI windows out in that many columns and rows over the screen being worked on (cmd.cli.tile with cols and rows; UiHost works
 * the cells out from the screen's resolution), the open ones first; each stays its own window and process.
 */
export function ArrangeStrip() {
  const machines = host.useHostState("sidebar")?.machines;
  const tabs = host.useHostState("tabs");
  const tile = host.useHostCall("cmd.cli.tile");
  const tabIds = terminalTabsOf(machines);
  const arrange = async (cols: number, rows: number) => {
    const order = arrangeOrder(tabIds, (id) => windowShownOf(tabs, id)).slice(0, cols * rows);
    if (order.length === 0) {
      toast({ kind: "info", title: "Arrange", message: "No CLI is running on this machine yet." });
      return;
    }
    const placed = await tile.call({ tabIds: order, cols, rows });
    if (typeof placed !== "number" || placed === 0)
      toast({ kind: "warning", title: "Arrange", message: "No CLI window could be placed; the log says why." });
  };
  return (
    <div className="orch-arrange" role="toolbar" aria-label="Arrange CLI windows">
      <span className="orch-arrange__label">Arrange</span>
      {ARRANGEMENTS.map(({ cols, rows }) => {
        const name = `${String(cols)}x${String(rows)}`;
        return (
          <Tooltip key={name} content={`${name}: ${String(cols)} across, ${String(rows)} down`}>
            <button
              type="button"
              className="orch-arrange__button"
              aria-label={`Arrange CLI windows ${name}`}
              disabled={tabIds.length === 0}
              onClick={() => void arrange(cols, rows)}
            >
              <span
                className="orch-arrange__grid"
                style={{ gridTemplateColumns: `repeat(${String(cols)}, 1fr)`, gridTemplateRows: `repeat(${String(rows)}, 1fr)` }}
              >
                {Array.from({ length: cols * rows }, (_, i) => (
                  <span key={i} className="orch-arrange__cell" />
                ))}
              </span>
              <span className="orch-arrange__name">{name}</span>
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
