// The slide-in sidebar's CLI preferences (M.ORCH-T5129): pins, snoozes, waiting first and dense rows. Run only when the
// owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COLOURS_KEY,
  DEFAULT_PREFS,
  DRAG_THRESHOLD_KEY,
  ONLY_LOGIN_KEY,
  prunedPrefs,
  STUCK_MINUTES_KEY,
  WARM_MINUTES_KEY,
  DENSE_KEY,
  GROUP_BY_KEY,
  isSnoozed,
  orderClis,
  PINNED_KEY,
  prefsOf,
  SNOOZE_MS,
  snoozeUntil,
  SNOOZED_KEY,
  togglePinned,
  WAITING_FIRST_KEY,
  withColour,
  withPins,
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

void test("a colour tag is set, replaced and taken off, and only #RRGGBB is kept (M.ORCH-T5129)", () => {
  const one = withColour({}, "a", "#2e7d32");
  assert.deepEqual(one, { a: "#2E7D32" });
  assert.deepEqual(withColour(one, "a", "#1565C0"), { a: "#1565C0" });
  assert.deepEqual(withColour(one, "b", "#C62828"), { a: "#2E7D32", b: "#C62828" });
  assert.deepEqual(withColour(one, "a", null), {});
  assert.deepEqual(withColour(one, "a", "red"), {});
  assert.deepEqual(
    prefsOf((key) => (key === COLOURS_KEY ? JSON.stringify({ a: "#2E7D32", b: "blue", c: 5 }) : null)).colours,
    { a: "#2E7D32" },
  );
});

void test("a snooze lasts 15 minutes, 30 minutes, an hour, or until 8:00 the next morning (M.ORCH-T5130)", () => {
  const now = new Date(2026, 11, 15, 22, 30).getTime();
  assert.equal(snoozeUntil("15m", now), now + 15 * 60_000);
  assert.equal(snoozeUntil("30m", now), now + SNOOZE_MS);
  assert.equal(snoozeUntil("1h", now), now + 60 * 60_000);
  assert.equal(snoozeUntil("tomorrow", now), new Date(2026, 11, 16, 8, 0).getTime());
  // Just after midnight, tomorrow is still the next calendar day.
  assert.equal(
    snoozeUntil("tomorrow", new Date(2026, 11, 16, 0, 10).getTime()),
    new Date(2026, 11, 17, 8, 0).getTime(),
  );
});

void test("the warm and stuck thresholds read back only as one of their choices (M.ORCH-T5130)", () => {
  const read = (warm: string | null, stuck: string | null) =>
    prefsOf((key) => (key === WARM_MINUTES_KEY ? warm : key === STUCK_MINUTES_KEY ? stuck : null));
  assert.equal(read(null, null).warmMinutes, 10);
  assert.equal(read(null, null).stuckMinutes, 15);
  assert.equal(read("30", "0").warmMinutes, 30);
  assert.equal(read("30", "0").stuckMinutes, 0);
  assert.equal(read("7", "abc").warmMinutes, 10);
  assert.equal(read("7", "abc").stuckMinutes, 15);
});

void test("pins, snoozes and colours of CLIs that are gone are dropped; nothing to drop changes nothing (M.ORCH-T5130)", () => {
  const prefs = {
    ...DEFAULT_PREFS,
    pinned: new Set(["a", "gone"]),
    snoozed: { gone: 5, a: 9 },
    colours: { gone: "#2E7D32" },
  };
  const change = prunedPrefs(prefs, (tabId) => tabId !== "gone");
  assert.ok(change);
  assert.deepEqual([...(change.pinned ?? [])], ["a"]);
  assert.deepEqual(change.snoozed, { a: 9 });
  assert.deepEqual(change.colours, {});
  assert.equal(
    prunedPrefs(prefs, () => true),
    undefined,
  );
});

void test("Reset puts every preference back to how it starts", () => {
  assert.equal(DEFAULT_PREFS.pinned.size, 0);
  assert.deepEqual(DEFAULT_PREFS.snoozed, {});
  assert.deepEqual(DEFAULT_PREFS.colours, {});
  assert.equal(DEFAULT_PREFS.waitingFirst || DEFAULT_PREFS.dense || DEFAULT_PREFS.byRepo, false);
  assert.equal(DEFAULT_PREFS.warmMinutes, 10);
  assert.equal(DEFAULT_PREFS.stuckMinutes, 15);
});

void test("the one person shown reads back lower-case, and blank or missing means everyone (M.ORCH-T5130)", () => {
  const read = (value: string | null) => prefsOf((key) => (key === ONLY_LOGIN_KEY ? value : null)).onlyLogin;
  assert.equal(read(" Amy@X.com "), "amy@x.com");
  assert.equal(read(""), null);
  assert.equal(read(null), null);
  assert.equal(DEFAULT_PREFS.onlyLogin, null);
});

void test("window calls carry the pinned CLIs' tab ids, leaving the arguments they were given alone", () => {
  const args = { tabIds: ["c"], cols: 3, rows: 1 };
  assert.deepEqual(withPins(args, new Set(["a", "b"])), { tabIds: ["c"], cols: 3, rows: 1, pinned: ["a", "b"] });
  assert.deepEqual(withPins({ tabId: "c" }, new Set()), { tabId: "c", pinned: [] });
  assert.equal("pinned" in args, false);
});

void test("the drag threshold reads back as whole px held to 2..30, and missing or broken is 8 (M.ORCH-T5140)", () => {
  const read = (value: string | null) => prefsOf((key) => (key === DRAG_THRESHOLD_KEY ? value : null)).dragThreshold;
  assert.equal(DEFAULT_PREFS.dragThreshold, 8);
  assert.equal(read(null), 8);
  assert.equal(read(""), 8);
  assert.equal(read("abc"), 8);
  assert.equal(read("12"), 12);
  assert.equal(read("12.6"), 13);
  assert.equal(read("1"), 2);
  assert.equal(read("-5"), 2);
  assert.equal(read("99"), 30);
});
