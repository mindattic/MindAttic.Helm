import { useEffect } from "react";
import { ESCAPE_TAKEN } from "../../shared/slide";

/** What takes an Escape before the sidebar does: a dialog (Reply, Stop's confirm, a prompt), an open menu, or the hotkey capture. */
const ESCAPE_TAKERS = '[role="dialog"], [role="alertdialog"], [role="menu"], .orch-slide-settings__capture';

/**
 * Notes when a dialog, menu or the hotkey capture takes an Escape (review fix, M.ORCH-T5129), before it closes itself, so Main
 * leaves the sidebar in; an Escape nothing takes slides it away. Draws nothing.
 */
export function EscapeOwner() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector(ESCAPE_TAKERS))
        (globalThis as Record<string, unknown>)[ESCAPE_TAKEN] = Date.now();
    };
    globalThis.addEventListener("keydown", onKey, true);
    return () => {
      globalThis.removeEventListener("keydown", onKey, true);
    };
  }, []);
  return null;
}
