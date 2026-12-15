import { useEffect, useMemo, useRef } from "react";
import { host } from "../host";
import { findableClis } from "./finder";
import { CHECK_MS, noteScreens } from "./stuckWatch";
import { cliPrefs } from "./cliPrefs";

/**
 * Reads each busy CLI's last lines once a minute and feeds the stuck warning (M.ORCH-T5129). Mounted outside the tree's panel,
 * so it keeps watching with the panel collapsed and the sidebar away. Draws nothing.
 */
export function StuckWatcher() {
  const machines = host.useHostState("sidebar")?.machines;
  const peek = host.useHostCall("cmd.cli.peek");
  const busy = useMemo(
    () =>
      findableClis(machines)
        .filter((cli) => cli.status === "busy")
        .map((cli) => cli.tabId),
    [machines],
  );
  const latest = useRef(busy);
  useEffect(() => {
    latest.current = busy;
  });

  useEffect(() => {
    let reading = false;
    const check = async () => {
      if (reading) return;
      reading = true;
      try {
        const screens = new Map<string, string>();
        // The watch is off (M.ORCH-T5130): read nothing, and clear any mark.
        const busyNow = cliPrefs().stuckMinutes > 0 ? latest.current : [];
        for (const tabId of busyNow) {
          let lines: unknown;
          try {
            lines = await peek.call({ tabId });
          } catch {
            lines = undefined;
          }
          // An unreadable CLI is left out, so it is never marked stuck on a failed read.
          if (Array.isArray(lines) && lines.length > 0) screens.set(tabId, lines.join("\n"));
        }
        noteScreens(screens);
      } finally {
        reading = false;
      }
    };
    const timer = setInterval(() => void check(), CHECK_MS);
    return () => {
      clearInterval(timer);
    };
    // peek is a stable host call; the busy list is read through the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
