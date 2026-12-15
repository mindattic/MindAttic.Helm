import { useEffect, useRef } from "react";
import { host } from "../host";
import { linkSnapshotOf, newLinkNotices, type LinkSnapshot } from "./linkWarnings";

/**
 * M.ORCH-T5206: one Windows notification per new slow-link or packet-size problem on a machine row, as WaitingNotifier tells a
 * waiting CLI; the row's own line stays while the problem lasts, and the same problem is never told twice. Draws nothing.
 */
export function LinkNotifier() {
  const machines = host.useHostState("sidebar")?.machines;
  const before = useRef<LinkSnapshot | undefined>(undefined);

  useEffect(() => {
    if (!machines) return;
    const notices = newLinkNotices(before.current, machines);
    before.current = linkSnapshotOf(machines);
    if (typeof Notification === "undefined") return;
    for (const { title, body, tag } of notices) new Notification(title, { body, tag });
  }, [machines]);

  return null;
}
