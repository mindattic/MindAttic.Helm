import { useState, type DragEvent } from "react";

/**
 * The sidebar's panel group (M.ORCH-T4921), as WPF's MaPanelGroup/PanelKey: which panels there are, in what order, and
 * whether each is collapsed. WPF synced this through its own settings file; this window has no backend command for it
 * (the contract carries no panel-order state), so it's kept per-window in localStorage, the same degrade-to-this-run-only
 * pattern TicketsArea's view already uses. A panel key this window has never seen (new) joins at the end; one the saved
 * order names that no longer exists is dropped.
 */

const ORDER_KEY = "orchestrator.sidebar.panelOrder";
const collapsedKey = (panel: string): string => `orchestrator.sidebar.panelCollapsed.${panel}`;

/** The saved order of `defaultOrder`'s keys, missing ones appended at the end in their default place. */
export function readPanelOrder(defaultOrder: readonly string[]): string[] {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    if (!raw) return [...defaultOrder];
    const saved: unknown = JSON.parse(raw);
    if (!Array.isArray(saved)) return [...defaultOrder];
    const known = saved.filter((key): key is string => typeof key === "string" && defaultOrder.includes(key));
    const missing = defaultOrder.filter((key) => !known.includes(key));
    return [...known, ...missing];
  } catch {
    return [...defaultOrder];
  }
}

export function writePanelOrder(order: readonly string[]): void {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify(order));
  } catch {
    // Kept for this run only.
  }
}

export function readPanelCollapsed(panel: string): boolean {
  try {
    return localStorage.getItem(collapsedKey(panel)) === "1";
  } catch {
    return false;
  }
}

export function writePanelCollapsed(panel: string, collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(collapsedKey(panel), "1");
    else localStorage.removeItem(collapsedKey(panel));
  } catch {
    // Kept for this run only.
  }
}

/** `dragged` moved onto `target`'s place in `order`: after it when dragged down, before it when dragged up; unchanged
 * when either isn't in it or they're the same. */
export function reordered(order: readonly string[], dragged: string, target: string): string[] {
  if (dragged === target || !order.includes(dragged) || !order.includes(target)) return [...order];
  const down = order.indexOf(dragged) < order.indexOf(target);
  const without = order.filter((key) => key !== dragged);
  const at = without.indexOf(target) + (down ? 1 : 0);
  return [...without.slice(0, at), dragged, ...without.slice(at)];
}

export interface PanelDragProps {
  readonly dragOver: boolean;
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
  readonly onDragOver: (event: DragEvent) => void;
  readonly onDrop: (event: DragEvent) => void;
}

/**
 * The panel group's order and each panel's own grip's drag handlers (M.ORCH-T4921): a grip's dragstart marks it the one
 * moving, another panel's header dragover shows it as the drop target (never its own), and the drop there reorders and
 * persists. Collapse is independent, per panel, also persisted.
 */
export function usePanelGroup(defaultOrder: readonly string[]) {
  const [order, setOrder] = useState<string[]>(() => readPanelOrder(defaultOrder));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(defaultOrder.map((key) => [key, readPanelCollapsed(key)])),
  );
  const [dragging, setDragging] = useState<string | undefined>(undefined);
  const [dragOver, setDragOver] = useState<string | undefined>(undefined);

  const toggleCollapsed = (panel: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [panel]: !prev[panel] };
      writePanelCollapsed(panel, next[panel] ?? false);
      return next;
    });
  };

  const dragPropsFor = (panel: string): PanelDragProps => ({
    dragOver: dragOver === panel,
    onDragStart: () => {
      setDragging(panel);
    },
    onDragEnd: () => {
      setDragging(undefined);
      setDragOver(undefined);
    },
    onDragOver: (event) => {
      if (!dragging || dragging === panel) return;
      event.preventDefault();
      setDragOver(panel);
    },
    onDrop: (event) => {
      event.preventDefault();
      setDragOver(undefined);
      setDragging(undefined);
      if (!dragging || dragging === panel) return;
      setOrder((prev) => {
        const next = reordered(prev, dragging, panel);
        writePanelOrder(next);
        return next;
      });
    },
  });

  return { order, isCollapsed: (panel: string) => collapsed[panel] ?? false, toggleCollapsed, dragPropsFor };
}
