// What each CLI is about (M.ORCH-T5129), from slices the engine already publishes: the ticket a CLI is on (the newest one its
// shared notifications named), what it's doing (the live-activity summary of a session no ticket is attributed to), and the
// done feed (the newest ticket and gone-quiet notifications). Pure, so it can be tested alone.

/** A shared notification, as the notifications slice lists it (newest first). */
export interface NoticeRow {
  readonly title: string;
  readonly text: string;
  readonly kind: string;
  readonly at: string;
  readonly repo: string | null;
  readonly ticket: string | null;
  readonly tab: string | null;
}

/** The notification kinds the done feed shows: ticket events and CLIs that went quiet after working. */
export const DONE_KINDS: ReadonlySet<string> = new Set(["tickets", "quiet"]);

/** The most the done feed lists. */
export const DONE_LIMIT = 6;

/** Each tab's ticket: the newest notification that names both. <paramref name="rows"/> are newest first. */
export function ticketsByTab(rows: readonly NoticeRow[]): Map<string, string> {
  const tickets = new Map<string, string>();
  for (const row of rows) if (row.tab && row.ticket && !tickets.has(row.tab)) tickets.set(row.tab, row.ticket);
  return tickets;
}

/** Each session's live-activity summary, by session id (a terminal CLI's session id is its tab id); blanks left out. */
export function doingBySession(
  rows: readonly { readonly sessionId: string; readonly summary: string }[],
): Map<string, string> {
  return new Map(rows.filter((row) => row.summary.trim() !== "").map((row) => [row.sessionId, row.summary.trim()]));
}

/** The done feed: the newest DONE_LIMIT ticket and gone-quiet notifications, newest first. */
export const doneFeed = (rows: readonly NoticeRow[], limit = DONE_LIMIT): NoticeRow[] =>
  rows.filter((row) => DONE_KINDS.has(row.kind)).slice(0, limit);

/** Where the done feed remembers when it was last opened (M.ORCH-T5130), so it can mark what came after. */
export const DONE_SEEN_KEY = "orch.doneSeenAt";

/** Whether <paramref name="row"/> came after the feed was last opened at <paramref name="seenAt"/> (ms; 0: never opened). */
export const isNewSince = (row: NoticeRow, seenAt: number): boolean => {
  const at = Date.parse(row.at);
  return !Number.isNaN(at) && at > seenAt;
};

/** The feed's summary: "Recent (6)", or "Recent (6, 2 new)" when some came after it was last opened. */
export function doneSummary(feed: readonly NoticeRow[], seenAt: number): string {
  const fresh = feed.filter((row) => isNewSince(row, seenAt)).length;
  return fresh > 0 ? `Recent (${String(feed.length)}, ${String(fresh)} new)` : `Recent (${String(feed.length)})`;
}

/** How long ago <paramref name="at"/> (ISO) was, from <paramref name="now"/>: "now", "5m", "2h", "3d". */
export function agoLabel(at: string, now: number): string {
  const then = Date.parse(at);
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${String(hours)}h` : `${String(Math.floor(hours / 24))}d`;
}

/** A ticket id as its chip shows it: the part after the last "-" ("M.ORCH-T5129" reads "T5129"). */
export const ticketChipText = (ticket: string): string => ticket.slice(ticket.lastIndexOf("-") + 1) || ticket;
