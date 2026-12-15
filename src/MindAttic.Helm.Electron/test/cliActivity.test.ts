// What each CLI is about (M.ORCH-T5129): its ticket chip, what it's doing and the done feed. Run only when the owner asks:
// npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  agoLabel,
  DONE_LIMIT,
  doingBySession,
  doneFeed,
  ticketChipText,
  ticketsByTab,
  type NoticeRow,
} from "../src/renderer/sidebar/cliActivity.ts";

const row = (over: Partial<NoticeRow>): NoticeRow => ({
  title: "t",
  text: "x",
  kind: "other",
  at: "2026-12-14T10:00:00Z",
  repo: null,
  ticket: null,
  tab: null,
  ...over,
});

void test("each tab's ticket is the newest notification naming both", () => {
  const rows = [
    row({ tab: "a", ticket: "M.ORCH-T2" }),
    row({ tab: "a", ticket: "M.ORCH-T1" }),
    row({ tab: "b" }),
    row({ ticket: "M.ORCH-T9" }),
    row({ tab: "c", ticket: "MAT-T7" }),
  ];
  assert.deepEqual(
    [...ticketsByTab(rows)],
    [
      ["a", "M.ORCH-T2"],
      ["c", "MAT-T7"],
    ],
  );
});

void test("what each session is doing leaves out blank summaries and trims", () => {
  assert.deepEqual(
    [
      ...doingBySession([
        { sessionId: "a", summary: " editing CliWindows.cs " },
        { sessionId: "b", summary: "  " },
      ]),
    ],
    [["a", "editing CliWindows.cs"]],
  );
});

void test("the done feed keeps ticket and gone-quiet notifications, newest first, up to its limit", () => {
  const rows = [
    row({ kind: "working", title: "w" }),
    row({ kind: "tickets", title: "closed T1" }),
    row({ kind: "quiet", title: "Helm went quiet" }),
    row({ kind: "waiting", title: "asks" }),
  ];
  assert.deepEqual(
    doneFeed(rows).map((each) => each.title),
    ["closed T1", "Helm went quiet"],
  );
  const many = Array.from({ length: DONE_LIMIT + 3 }, (_, i) => row({ kind: "tickets", title: String(i) }));
  assert.equal(doneFeed(many).length, DONE_LIMIT);
  assert.equal(doneFeed(many, 2).length, 2);
});

void test("how long ago reads in minutes, hours, then days", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  assert.equal(agoLabel("2026-12-14T11:59:30Z", now), "now");
  assert.equal(agoLabel("2026-12-14T11:55:00Z", now), "5m");
  assert.equal(agoLabel("2026-12-14T10:00:00Z", now), "2h");
  assert.equal(agoLabel("2026-12-11T12:00:00Z", now), "3d");
  assert.equal(agoLabel("not a time", now), "");
});

void test("a ticket chip shows the part after the last dash", () => {
  assert.equal(ticketChipText("M.ORCH-T5129"), "T5129");
  assert.equal(ticketChipText("MAT-T7"), "T7");
  assert.equal(ticketChipText("plain"), "plain");
});
