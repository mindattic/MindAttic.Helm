import { useState } from "react";
import { carryOut } from "../app/hostInstruction";
import { host } from "../host";
import { agoLabel, DONE_SEEN_KEY, doneFeed, doneSummary, isNewSince } from "./cliActivity";
import { withPins } from "./cliPrefs";

/** When the feed was last opened, from localStorage; 0 when never. */
function readSeen(): number {
  try {
    const stored = globalThis.localStorage.getItem(DONE_SEEN_KEY);
    // First run: what is already there isn't new (review fix).
    if (stored === null) {
      const now = Date.now();
      globalThis.localStorage.setItem(DONE_SEEN_KEY, String(now));
      return now;
    }
    const value = Number(stored);
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

/**
 * The done feed (M.ORCH-T5129) at the sidebar's foot: the newest ticket events and CLIs that went quiet after working, each with
 * how long ago. A row with a CLI brings its window forward; one with only a ticket opens it. Closed until opened; absent while
 * nothing has happened.
 */
export function DoneFeed() {
  const rows = host.useHostState("notifications")?.toasts.map((toast) => toast.row);
  const focusWindow = host.useHostCall("cmd.cli.focus");
  const openTicket = host.useHostCall("cmd.tickets.open");
  const [now, setNow] = useState(() => Date.now());
  // M.ORCH-T5130: rows newer than the last opening are marked new; the mark stays while open, and closing it clears them.
  const [seenAt, setSeenAt] = useState(readSeen);
  const feed = doneFeed(rows ?? []);
  if (feed.length === 0) return null;
  return (
    <details
      className="orch-done"
      onToggle={(event) => {
        const at = Date.now();
        setNow(at);
        if (event.currentTarget.open) return;
        setSeenAt(at);
        try {
          globalThis.localStorage.setItem(DONE_SEEN_KEY, String(at));
        } catch {
          // No storage: the marks last only this session.
        }
      }}
    >
      <summary>{doneSummary(feed, seenAt)}</summary>
      <ul className="orch-done__list">
        {feed.map((row, index) => (
          <li key={`${String(index)}|${row.at}|${row.title}|${row.tab ?? ""}`}>
            <button
              type="button"
              className={isNewSince(row, seenAt) ? "orch-done__item orch-done__item--new" : "orch-done__item"}
              title={row.text}
              onClick={() => {
                if (row.tab) void focusWindow.call(withPins({ tabId: row.tab }));
                else if (row.ticket)
                  void openTicket.call({ id: row.ticket }).then((instruction) => carryOut(instruction));
              }}
            >
              <span className="orch-done__title">{row.title}</span>
              {row.repo && <span className="orch-done__repo">{row.repo}</span>}
              <span className="orch-done__ago">{agoLabel(row.at, now)}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
