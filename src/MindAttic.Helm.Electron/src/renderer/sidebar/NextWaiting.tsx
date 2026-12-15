import { useEffect, useMemo, useRef } from "react";
import { NEXT_WAITING_EVENT } from "../../shared/slide";
import { host } from "../host";
import { cliPrefs, isSnoozed } from "./cliPrefs";
import { findableClis } from "./finder";
import { nextWaiting, noteStatuses, waitStarts } from "./waitClock";

/**
 * Keeps the waiting clock (M.ORCH-T5129) up to date with this PC's CLIs, and answers the next-waiting hotkey: each press brings
 * forward the CLI that has waited longest, then the next, round again, skipping snoozed ones. Mounted outside the tree's panel so
 * it works with the panel collapsed and with the sidebar away. Draws nothing.
 */
export function NextWaiting() {
  const machines = host.useHostState("sidebar")?.machines;
  const focusWindow = host.useHostCall("cmd.cli.focus");
  const clis = useMemo(() => findableClis(machines), [machines]);
  const last = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (machines) noteStatuses(clis);
  }, [machines, clis]);

  useEffect(() => {
    const onNext = () => {
      const now = Date.now();
      const tabId = nextWaiting(waitStarts(), last.current, (id) => isSnoozed(cliPrefs().snoozed, id, now));
      if (tabId === undefined) return;
      last.current = tabId;
      void focusWindow.call({ tabId });
    };
    globalThis.addEventListener(NEXT_WAITING_EVENT, onNext);
    return () => {
      globalThis.removeEventListener(NEXT_WAITING_EVENT, onNext);
    };
  }, [focusWindow]);

  return null;
}
