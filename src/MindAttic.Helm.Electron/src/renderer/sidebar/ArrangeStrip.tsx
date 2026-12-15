import { toast, Tooltip } from "@mindattic/electron-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { providerChoices } from "../app/providers";
import { OPEN_PROJECT_PROVIDER } from "../dialogs/openProject";
import { host } from "../host";
import { terminalTabsOf } from "./LoginMenu";
import { arrangeOrder, gridAt, gridLabel, gridStep, visibleGrid, type GridSize } from "./arrange";
import "./arrangeGrid.css";
import { cliPrefs, withPins } from "./cliPrefs";
import { findableClis, waitingOnYou } from "./finder";
import {
  LAST_GRID_KEY,
  LAYOUTS_KEY,
  layoutFrom,
  layoutsOf,
  planRestore,
  runningClis,
  withLayout,
  type SavedLayout,
} from "./layouts";
import { windowShownOf } from "./sidebarNodes";

/**
 * The sidebar's Arrange strip (M.ORCH-T5118): a table-size picker (M.ORCH-T5132) whose pick lays this machine's CLI windows
 * out in that many columns and rows over the screen being worked on (cmd.cli.tile with cols and rows; UiHost works the cells
 * out from the screen's resolution), the open ones first; each stays its own window and process. Pinned CLIs (M.ORCH-T5144)
 * are left out and passed as pinned, so their windows stay put and the grid fills the screen they leave free.
 */
export function ArrangeStrip() {
  const machines = host.useHostState("sidebar")?.machines;
  const tabs = host.useHostState("tabs");
  const tile = host.useHostCall("cmd.cli.tile");
  const tabIds = terminalTabsOf(machines);
  // M.ORCH-T5130: just the CLIs waiting on you, laid out in a grid picked from how many there are.
  const waitingIds = findableClis(machines)
    .filter((cli) => waitingOnYou(cli.status) && !cliPrefs().pinned.has(cli.tabId))
    .map((cli) => cli.tabId);
  const arrangeWaiting = async () => {
    const placed = await tile.call(withPins({ tabIds: waitingIds }));
    if (typeof placed !== "number" || placed === 0)
      toast({ kind: "warning", title: "Arrange", message: "No CLI window could be placed; the log says why." });
  };
  const arrange = async (cols: number, rows: number) => {
    const { pinned } = cliPrefs();
    const order = arrangeOrder(
      tabIds.filter((id) => !pinned.has(id)),
      (id) => windowShownOf(tabs, id),
    ).slice(0, cols * rows);
    if (order.length === 0) {
      toast({
        kind: "info",
        title: "Arrange",
        message: tabIds.length === 0 ? "No CLI is running on this machine yet." : "Every CLI here is pinned.",
      });
      return;
    }
    remember(LAST_GRID_KEY, JSON.stringify({ cols, rows }));
    const placed = await tile.call(withPins({ tabIds: order, cols, rows }, pinned));
    if (typeof placed !== "number" || placed === 0)
      toast({ kind: "warning", title: "Arrange", message: "No CLI window could be placed; the log says why." });
  };
  return (
    <>
      <div className="orch-arrange" role="toolbar" aria-label="Arrange CLI windows">
        <span className="orch-arrange__label">Arrange</span>
        <GridPicker running={tabIds.length} onPick={(size) => void arrange(size.cols, size.rows)} />
        <Tooltip
          content={
            waitingIds.length === 0
              ? "Nothing is waiting on you"
              : `Lay out the ${String(waitingIds.length)} CLIs waiting on you`
          }
        >
          <button
            type="button"
            className="orch-arrange__button orch-arrange__button--waiting"
            aria-label="Arrange the CLIs waiting on you"
            disabled={waitingIds.length === 0}
            onClick={() => void arrangeWaiting()}
          >
            <span className="orch-arrange__name">Waiting</span>
          </button>
        </Tooltip>
      </div>
      <SavedLayouts />
    </>
  );
}

/**
 * The table-size picker (M.ORCH-T5132): hover or drag from the top-left to highlight columns x rows, as a rich-text editor's
 * table picker does, and click or release to arrange that many CLIs. The visible cells grow toward 12 x 6 as the selection
 * nears their edge. Arrows grow and shrink the selection, Home and End jump to 1 x 1 and 12 x 6, Enter applies.
 */
function GridPicker({ running, onPick }: { running: number; onPick: (size: GridSize) => void }) {
  const [selection, setSelection] = useState<GridSize | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const latest = useRef(selection);
  useEffect(() => {
    latest.current = selection;
  });
  // A drag released outside the cells still applies what it highlighted.
  useEffect(() => {
    if (!dragging) return;
    const up = () => {
      setDragging(false);
      if (latest.current) onPick(latest.current);
    };
    globalThis.addEventListener("pointerup", up);
    return () => {
      globalThis.removeEventListener("pointerup", up);
    };
  }, [dragging, onPick]);

  const disabled = running === 0;
  const visible = visibleGrid(selection);
  const label = selection ? gridLabel(selection, running) : disabled ? "No CLI running" : "Drag to pick a grid";
  const cellId = (col: number, row: number) => `orch-arrange-cell-${String(col)}-${String(row)}`;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === "Enter" || e.key === " ") && selection) {
      e.preventDefault();
      onPick(selection);
      return;
    }
    const next = gridStep(selection, e.key);
    if (!next) return;
    e.preventDefault();
    setSelection(next);
  };

  return (
    <div className="orch-arrange-grid">
      <div
        className="orch-arrange-grid__cells"
        role="grid"
        aria-multiselectable="true"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={`Arrange CLI windows: ${label}`}
        aria-activedescendant={selection ? cellId(selection.cols - 1, selection.rows - 1) : undefined}
        style={{ gridTemplateColumns: `repeat(${String(visible.cols)}, auto)` }}
        onKeyDown={disabled ? undefined : onKeyDown}
        onPointerLeave={() => {
          if (!dragging) setSelection(undefined);
        }}
        onBlur={() => {
          if (!dragging) setSelection(undefined);
        }}
      >
        {Array.from({ length: visible.rows }, (_, row) => (
          <div key={row} role="row" className="orch-arrange-grid__row">
            {Array.from({ length: visible.cols }, (_, col) => (
              <div
                key={col}
                id={cellId(col, row)}
                role="gridcell"
                aria-selected={selection !== undefined && col < selection.cols && row < selection.rows}
                className="orch-arrange-grid__cell"
                onPointerEnter={() => {
                  if (!disabled) setSelection(gridAt(col, row));
                }}
                onPointerDown={(e) => {
                  if (disabled || e.button !== 0) return;
                  e.preventDefault();
                  setSelection(gridAt(col, row));
                  setDragging(true);
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <span className="orch-arrange-grid__label" aria-hidden="true">
        {label}
      </span>
    </div>
  );
}

/** Reads localStorage, or null where there is none. */
function recall(key: string): string | null {
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes localStorage; nothing where there is none. */
function remember(key: string, value: string): void {
  try {
    globalThis.localStorage.setItem(key, value);
  } catch {
    // No storage: the layout lasts until Helm closes.
  }
}

/** How long a restore waits for the CLIs it started to show up before arranging what it has. */
const RESTORE_WAIT_MS = 20_000;

/**
 * Saved layouts (M.ORCH-T5124): Save keeps the CLIs whose windows are open, each as its person and repo, in the grid last
 * arranged with; a layout's button reuses those running, starts the missing ones as + Add would, waits for them, then arranges
 * them all in the saved order. × forgets a layout.
 */
function SavedLayouts() {
  const machines = host.useHostState("sidebar")?.machines;
  const tabs = host.useHostState("tabs");
  const tile = host.useHostCall("cmd.cli.tile");
  const open = host.useHostCall("cmd.project.open");
  const [layouts, setLayouts] = useState<SavedLayout[]>(() => layoutsOf(recall(LAYOUTS_KEY)));
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const running = runningClis(machines, tabs);
  const latest = useRef(running);
  useEffect(() => {
    latest.current = running;
  });

  const keep = (next: SavedLayout[]) => {
    setLayouts(next);
    remember(LAYOUTS_KEY, JSON.stringify(next));
  };

  const save = () => {
    const grid = ((): { cols: number; rows: number } | undefined => {
      try {
        const raw: unknown = JSON.parse(recall(LAST_GRID_KEY) ?? "null");
        const o = raw as { cols?: unknown; rows?: unknown } | null;
        return typeof o?.cols === "number" && typeof o.rows === "number" ? { cols: o.cols, rows: o.rows } : undefined;
      } catch {
        return undefined;
      }
    })();
    const layout = layoutFrom(running, grid);
    if (!layout) {
      toast({
        kind: "info",
        title: "Layouts",
        message: "Open a CLI first; a layout keeps the CLIs whose windows are open.",
      });
      return;
    }
    keep(withLayout(layouts, layout));
    toast({
      kind: "success",
      title: "Layout saved",
      message: `${layout.name}, ${String(layout.cols)}x${String(layout.rows)}`,
    });
  };

  const restore = async (layout: SavedLayout) => {
    if (busy) return;
    setBusy(layout.name);
    try {
      const kind = providerChoices()?.default ?? OPEN_PROJECT_PROVIDER;
      for (const cli of planRestore(layout, latest.current).start) {
        if ((await open.call({ login: cli.login, repo: cli.repo, kind })) === false)
          toast({
            kind: "warning",
            title: "Layouts",
            message: `${cli.repo} didn't start for ${cli.login}; the log says why.`,
          });
      }
      // The started CLIs reach the tree a moment later: wait until every one is matched, or give up and arrange what's there.
      const until = Date.now() + RESTORE_WAIT_MS;
      let plan = planRestore(layout, latest.current);
      while (plan.start.length > 0 && Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        plan = planRestore(layout, latest.current);
      }
      const tabIds = plan.tabIds.filter((id): id is string => id !== undefined);
      if (tabIds.length === 0) {
        toast({ kind: "warning", title: "Layouts", message: "None of its CLIs is running; the log says why." });
        return;
      }
      await tile.call({ tabIds, cols: layout.cols, rows: layout.rows });
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <div className="orch-layouts" role="toolbar" aria-label="Saved layouts">
      <span className="orch-arrange__label">Layouts</span>
      <Tooltip content="Save the CLIs whose windows are open, in the grid last arranged with">
        <button type="button" className="orch-layouts__save" onClick={save} disabled={running.length === 0}>
          Save
        </button>
      </Tooltip>
      {layouts.map((layout) => (
        <span key={layout.name} className="orch-layouts__chip">
          <Tooltip
            content={`${String(layout.cols)}x${String(layout.rows)}: ${layout.clis.map((c) => `${c.repo} (${c.login.split("@")[0] ?? c.login})`).join(", ")}`}
          >
            <button
              type="button"
              className="orch-layouts__open"
              disabled={busy !== undefined}
              aria-busy={busy === layout.name}
              onClick={() => void restore(layout)}
            >
              {busy === layout.name ? "Opening…" : layout.name}
            </button>
          </Tooltip>
          <button
            type="button"
            className="orch-layouts__forget"
            aria-label={`Forget the layout ${layout.name}`}
            onClick={() => {
              keep(layouts.filter((l) => l.name !== layout.name));
            }}
          >
            <span className="ma-icon" aria-hidden="true">
              {"\uE8BB"}
            </span>
          </button>
        </span>
      ))}
    </div>
  );
}
