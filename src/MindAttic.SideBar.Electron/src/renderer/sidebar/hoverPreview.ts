import { useSyncExternalStore } from "react";

// The hover preview's one shared fact (M.ORCH-T5127): which CLI the pointer is over in the tree, or which one Find highlights.

let hovered: string | undefined;
const listeners = new Set<() => void>();

/** Names the CLI to preview (undefined: none). */
export function setHoveredCli(tabId: string | undefined): void {
  if (tabId === hovered) return;
  hovered = tabId;
  for (const listener of listeners) listener();
}

/** The CLI to preview now. */
export const hoveredCli = (): string | undefined => hovered;

/** Calls <paramref name="listener"/> whenever the CLI to preview changes; the returned function stops it. */
export function onHoveredCli(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The CLI to preview, re-rendering when it changes. */
export function useHoveredCli(): string | undefined {
  return useSyncExternalStore(onHoveredCli, hoveredCli);
}

/** How long the pointer rests on a CLI before its screen is read, so sweeping across the tree reads nothing. */
export const PEEK_DELAY_MS = 350;
