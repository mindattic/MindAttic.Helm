import { useEffect, useMemo, useRef } from "react";
import { NEXT_WAITING_EVENT } from "../../shared/slide";
import { host } from "../host";
import { cliPrefs, isSnoozed, prunedPrefs, setCliPrefs, useSnoozedIds, withPins } from "./cliPrefs";
import { findableClis, machinesSettled, waitingCountOf } from "./finder";
import { orchestratorNative } from "../native";
import { nextWaiting, noteStatuses, waitStarts } from "./waitClock";

/** How long a CLI must be gone, with every machine online, before its pin, snooze and colour are dropped (M.ORCH-T5130). */
export const PRUNE_AFTER_MS = 60 * 60_000;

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
  // When each CLI with a preference was last seen running (M.ORCH-T5130): one gone for PRUNE_AFTER_MS loses its pin, snooze
  // and colour. The grace stops a slow start or a restart, before every CLI is listed again, from wiping them.
  const lastSeen = useRef(new Map<string, number>());

  const snoozedIds = useSnoozedIds();
  const waitingNow = waitingCountOf(clis, snoozedIds);
  useEffect(() => {
    if (machines) noteStatuses(clis);
  }, [machines, clis]);

  // The tray's tooltip says how many wait on you (M.ORCH-T5130).
  useEffect(() => {
    void orchestratorNative()?.trayWaiting?.(waitingNow);
  }, [waitingNow]);

  useEffect(() => {
    if (!machines) return;
    const now = Date.now();
    // A machine offline, troubled or not yet listed: its CLIs are out of sight, not gone. Nothing is dropped, and the time
    // gone starts again once the list is whole (review fix).
    if (!machinesSettled(machines)) {
      lastSeen.current.clear();
      return;
    }
    const running = new Set(
      machines.flatMap((machine) => machine.logins.flatMap((login) => login.clis.map((cli) => cli.tabId))),
    );
    for (const tabId of running) lastSeen.current.set(tabId, now);
    const change = prunedPrefs(cliPrefs(), (tabId) => {
      if (running.has(tabId)) return true;
      const seen = lastSeen.current.get(tabId);
      if (seen === undefined) lastSeen.current.set(tabId, now);
      return now - (seen ?? now) < PRUNE_AFTER_MS;
    });
    if (change) setCliPrefs(change);
    // Keep only what may still be dropped later.
    const kept = cliPrefs();
    for (const tabId of lastSeen.current.keys())
      if (!running.has(tabId) && !kept.pinned.has(tabId) && !(tabId in kept.snoozed) && !(tabId in kept.colours))
        lastSeen.current.delete(tabId);
  }, [machines]);

  useEffect(() => {
    const onNext = () => {
      const now = Date.now();
      const tabId = nextWaiting(waitStarts(), last.current, (id) => isSnoozed(cliPrefs().snoozed, id, now));
      if (tabId === undefined) {
        // Say so rather than do nothing (M.ORCH-T5130); a quiet notice, since the sidebar may be away.
        if (typeof Notification !== "undefined")
          new Notification("Nothing is waiting on you", { silent: true, tag: "orch-next-waiting-none" });
        return;
      }
      last.current = tabId;
      void focusWindow.call(withPins({ tabId }));
    };
    globalThis.addEventListener(NEXT_WAITING_EVENT, onNext);
    return () => {
      globalThis.removeEventListener(NEXT_WAITING_EVENT, onNext);
    };
  }, [focusWindow]);

  return null;
}
