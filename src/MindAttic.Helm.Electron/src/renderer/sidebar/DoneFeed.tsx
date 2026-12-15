import { useState } from "react";
import { carryOut } from "../app/hostInstruction";
import { host } from "../host";
import { agoLabel, doneFeed } from "./cliActivity";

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
  const feed = doneFeed(rows ?? []);
  if (feed.length === 0) return null;
  return (
    <details
      className="orch-done"
      onToggle={() => {
        setNow(Date.now());
      }}
    >
      <summary>Recent ({feed.length})</summary>
      <ul className="orch-done__list">
        {feed.map((row) => (
          <li key={`${row.at}|${row.title}|${row.tab ?? ""}`}>
            <button
              type="button"
              className="orch-done__item"
              title={row.text}
              onClick={() => {
                if (row.tab) void focusWindow.call({ tabId: row.tab });
                else if (row.ticket)
                  void openTicket.call({ id: row.ticket }).then((instruction) => carryOut(instruction));
              }}
            >
              <span className="orch-done__title">{row.title}</span>
              <span className="orch-done__ago">{agoLabel(row.at, now)}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
