// The slide-in sidebar's CLI preferences (M.ORCH-T5129): pins, snoozes, waiting first and dense rows. Run only when the
// owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DENSE_KEY,
  GROUP_BY_KEY,
  isSnoozed,
  orderClis,
  PINNED_KEY,
  prefsOf,
  SNOOZE_MS,
  SNOOZED_KEY,
  togglePinned,
  WAITING_FIRST_KEY,
  withSnooze,
} from "../src/renderer/sidebar/cliPrefs.ts";

const cli = (tabId: string, status: string | null = "idle") => ({ tabId, status });

void test("pinning toggles, and never changes the set it was given", () => {
  const none = new Set<string>();
  const one = togglePinned(none, "a");
  assert.deepEqual([...one], ["a"]);
  assert.equal(none.size, 0);
  assert.deepEqual([...togglePinned(one, "a")], []);
});

void test("pinned CLIs come first, then (when asked) those waiting on you, each keeping the order they came in", () => {
  const clis = [cli("a"), cli("b", "asking"), cli("c"), cli("d", "asking"), cli("e")];
  const ids = (list: readonly { tabId: string }[]) => list.map((each) => each.tabId);
  assert.deepEqual(ids(orderClis(clis, new Set(), false)), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(ids(orderClis(clis, new Set(["e", "c"]), false)), ["c", "e", "a", "b", "d"]);
  assert.deepEqual(ids(orderClis(clis, new Set(), true)), ["b", "d", "a", "c", "e"]);
  assert.deepEqual(ids(orderClis(clis, new Set(["e", "d"]), true)), ["d", "e", "b", "a", "c"]);
});

void test("a snooze lasts until its end, and adding or waking one drops every snooze that has ended", () => {
  const now = 1_000_000;
  const snoozed = withSnooze({ old: now - 1, live: now + 5 }, now, "new", now + SNOOZE_MS);
  assert.deepEqual(snoozed, { live: now + 5, new: now + SNOOZE_MS });
  assert.equal(isSnoozed(snoozed, "new", now), true);
  assert.equal(isSnoozed(snoozed, "new", now + SNOOZE_MS), false);
  assert.equal(isSnoozed(snoozed, "other", now), false);
  assert.deepEqual(withSnooze(snoozed, now, "new"), { live: now + 5 });
  assert.deepEqual(withSnooze(snoozed, now, "new", now - 1), { live: now + 5 });
});

void test("stored preferences read back, and anything missing or broken is its default", () => {
  const stored: Record<string, string> = {
    [PINNED_KEY]: JSON.stringify(["a", 5, "b"]),
    [SNOOZED_KEY]: JSON.stringify({ a: 10, b: "soon" }),
    [WAITING_FIRST_KEY]: "on",
    [DENSE_KEY]: "on",
    [GROUP_BY_KEY]: "repo",
  };
  const prefs = prefsOf((key) => stored[key] ?? null);
  assert.deepEqual([...prefs.pinned], ["a", "b"]);
  assert.deepEqual(prefs.snoozed, { a: 10 });
  assert.equal(prefs.waitingFirst, true);
  assert.equal(prefs.dense, true);
  assert.equal(prefs.byRepo, true);

  const broken = prefsOf((key) => (key === PINNED_KEY ? "{not json" : key === SNOOZED_KEY ? "[1,2]" : null));
  assert.equal(broken.pinned.size, 0);
  assert.deepEqual(broken.snoozed, {});
  assert.equal(broken.waitingFirst, false);
  assert.equal(broken.dense, false);
  assert.equal(broken.byRepo, false);
});
