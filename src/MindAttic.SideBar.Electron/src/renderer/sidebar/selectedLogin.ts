import { useSyncExternalStore } from "react";

// The login the tree last selected a row of (M.ORCH-T5393): the pacing graph follows it, since a selection in the sidebar
// window doesn't change the route.
let selected: string | undefined;
const listeners = new Set<() => void>();

export function selectLogin(email: string | undefined): void {
  if (email === undefined || email === selected) return;
  selected = email;
  for (const listener of listeners) listener();
}

export function useSelectedLogin(): string | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => selected,
  );
}
