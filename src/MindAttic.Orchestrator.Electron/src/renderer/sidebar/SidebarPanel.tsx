import type { ReactNode } from "react";
import type { PanelDragProps } from "./panelLayout";
import "./sidebarPanel.css";

export interface SidebarPanelProps extends PanelDragProps {
  readonly title: string;
  readonly collapsed: boolean;
  readonly onToggleCollapsed: () => void;
  readonly children: ReactNode;
  /** "orch-panel--grow" for the one panel that should take the sidebar's remaining height (the machine tree's). */
  readonly className?: string;
  /** False while it's the only panel showing: no grip, since there's nothing to reorder it against. */
  readonly reorderable: boolean;
}

/**
 * One of the sidebar's panels (M.ORCH-T4921): a grip (drag to reorder it against the group's other panels), the
 * expand/collapse chevron, its title, and its body, as WPF's MaPanel/MaPanelGroup header. Collapsing hides the whole
 * body at once, so whatever lives inside it (the machine tree and its Resources alike) folds away together.
 */
export function SidebarPanel({ title, collapsed, onToggleCollapsed, dragOver, onDragStart, onDragEnd, onDragOver, onDrop, className, reorderable, children }: SidebarPanelProps) {
  return (
    <section
      className={["orch-panel", className, dragOver && "orch-panel--drop-target"].filter(Boolean).join(" ")}
      aria-label={title}
    >
      <div className="orch-panel__header" onDragOver={onDragOver} onDrop={onDrop}>
        {reorderable && (
          <span
            className="orch-panel__grip"
            role="button"
            tabIndex={-1}
            draggable
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            title={`Drag to reorder ${title}`}
            aria-label={`Drag to reorder ${title}`}
          >
            {"⋮⋮"}
          </span>
        )}
        <button
          type="button"
          className="orch-panel__chevron"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        <span className="orch-panel__title">{title}</span>
      </div>
      {!collapsed && <div className="orch-panel__body">{children}</div>}
    </section>
  );
}
