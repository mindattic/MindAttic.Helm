import { useEffect, useMemo, useRef } from "react";
import { host } from "../host";
import { cliPrefs, isSnoozed, withPins } from "./cliPrefs";
import { findableClis, newlyWaiting, snapshotOf, waitingNotices, type StatusSnapshot } from "./finder";

/** Whether waiting notifications are on: unless localStorage orch.waitingNotifications is "off". */
const notificationsOn = (): boolean => {
  try {
    return globalThis.localStorage.getItem("orch.waitingNotifications") !== "off";
  } catch {
    return true;
  }
};

/**
 * A Windows notification each time one of this PC's CLIs starts waiting on you (M.ORCH-T5123, the Legion panel's fifth pick):
 * it names the CLI, its person and what it asks, and a click brings that CLI's own window forward, with no need to slide the
 * sidebar in. SideBar runs hidden, so this is how a waiting CLI reaches you. Draws nothing.
 */
export function WaitingNotifier() {
  const machines = host.useHostState("sidebar")?.machines;
  const focusWindow = host.useHostCall("cmd.cli.focus");
  const clis = useMemo(() => findableClis(machines), [machines]);
  const before = useRef<StatusSnapshot | undefined>(undefined);

  useEffect(() => {
    // The first snapshot is taken only once the sidebar slice has arrived, so a start doesn't count as everything changing.
    if (!machines) return;
    const fresh = newlyWaiting(before.current, clis);
    before.current = snapshotOf(clis);
    if (fresh.length === 0 || !notificationsOn() || typeof Notification === "undefined") return;
    // A snoozed CLI (M.ORCH-T5129) stays quiet until its snooze ends.
    const now = Date.now();
    // Several at once are one notification (M.ORCH-T5130); a snoozed CLI stays quiet.
    const loud = fresh.filter((each) => !isSnoozed(cliPrefs().snoozed, each.tabId, now));
    for (const { title, body, tabId, tag } of waitingNotices(loud)) {
      const notice = new Notification(title, { body, tag });
      notice.onclick = () => {
        void focusWindow.call(withPins({ tabId }));
        notice.close();
      };
    }
  }, [machines, clis, focusWindow]);

  return null;
}
