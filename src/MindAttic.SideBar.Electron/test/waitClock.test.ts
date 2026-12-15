// How long each CLI has waited on you, and the next-waiting hotkey's pick (M.ORCH-T5129). Run only when the owner asks:
// npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { longestWaitingFirst, nextWaiting, waitLabel, waitStartsOf } from "../src/renderer/sidebar/waitClock.ts";

const cli = (tabId: string, status: string | null) => ({ tabId, status });

void test("a CLI still asking keeps when it started; a newly asking one starts now; one that stopped is forgotten", () => {
  const first = waitStartsOf(new Map(), [cli("a", "asking"), cli("b", "busy")], 100);
  assert.deepEqual([...first], [["a", 100]]);
  const later = waitStartsOf(first, [cli("a", "asking"), cli("b", "asking")], 500);
  assert.deepEqual(
    [...later],
    [
      ["a", 100],
      ["b", 500],
    ],
  );
  const after = waitStartsOf(later, [cli("a", "idle"), cli("b", "asking")], 900);
  assert.deepEqual([...after], [["b", 500]]);
  // Asking again starts from zero.
  assert.deepEqual(
    [...waitStartsOf(after, [cli("a", "asking"), cli("b", "asking")], 1000)],
    [
      ["a", 1000],
      ["b", 500],
    ],
  );
});

void test("a wait reads in minutes, then hours and minutes", () => {
  assert.equal(waitLabel(0), "just now");
  assert.equal(waitLabel(59_999), "just now");
  assert.equal(waitLabel(60_000), "1m");
  assert.equal(waitLabel(12 * 60_000 + 30_000), "12m");
  assert.equal(waitLabel(60 * 60_000), "1h");
  assert.equal(waitLabel(65 * 60_000), "1h 5m");
  assert.equal(waitLabel(-5), "just now");
});

void test("the longest wait comes first, ties by tab id", () => {
  assert.deepEqual(
    longestWaitingFirst(
      new Map([
        ["b", 300],
        ["c", 100],
        ["a", 300],
      ]),
    ),
    ["c", "a", "b"],
  );
});

void test("the next-waiting hotkey goes longest first, then on round, skipping what it's told to", () => {
  const starts = new Map([
    ["late", 300],
    ["first", 100],
    ["mid", 200],
  ]);
  assert.equal(nextWaiting(starts, undefined), "first");
  assert.equal(nextWaiting(starts, "first"), "mid");
  assert.equal(nextWaiting(starts, "mid"), "late");
  assert.equal(nextWaiting(starts, "late"), "first");
  // One that stopped waiting since starts again at the top.
  assert.equal(nextWaiting(starts, "gone"), "first");
  assert.equal(
    nextWaiting(starts, undefined, (id) => id === "first"),
    "mid",
  );
  assert.equal(nextWaiting(new Map(), undefined), undefined);
  assert.equal(
    nextWaiting(starts, undefined, () => true),
    undefined,
  );
});
