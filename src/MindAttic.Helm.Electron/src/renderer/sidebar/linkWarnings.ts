// M.ORCH-T5206: the engine puts a slow-link or packet-size line on a machine row (SidebarMachine.link); the sidebar shows it
// and tells the owner once per new problem with a Windows notification, never again while the same problem lasts.

/** What a machine row carries for the warning: its key, name and line. */
export interface LinkRow {
  readonly nodeId: string;
  readonly name: string;
  readonly link?: string | null;
}

/** The problems on the rows now, by machine key: what kind each is, so a changing number isn't a new problem. */
export type LinkSnapshot = ReadonlyMap<string, string>;

/** What tells two lines apart: the slow-link line's kind and whether Proton is off, or the packet-size line, never its numbers. */
export function linkProblemKey(line: string): string {
  if (line.startsWith("Slow link")) return line.includes("ProtonVPN is off") ? "slow+proton" : "slow";
  return line.startsWith("VPN lowered") ? "mtu" : line;
}

/** The rows' problems as a snapshot. */
export function linkSnapshotOf(rows: readonly LinkRow[]): LinkSnapshot {
  return new Map(rows.flatMap((row) => (row.link ? [[row.nodeId, linkProblemKey(row.link)] as const] : [])));
}

/** A notification per row whose problem is new since <paramref name="before"/> (a problem already there at start counts once). */
export function newLinkNotices(
  before: LinkSnapshot | undefined,
  rows: readonly LinkRow[],
): { title: string; body: string; tag: string }[] {
  return rows.flatMap((row) => {
    if (!row.link) return [];
    const key = linkProblemKey(row.link);
    if (before?.get(row.nodeId) === key) return [];
    return [
      {
        title: key === "mtu" ? "Mesh links slowed" : `Slow link to ${row.name}`,
        body: row.link,
        tag: `orch-link-${row.nodeId}`,
      },
    ];
  });
}
