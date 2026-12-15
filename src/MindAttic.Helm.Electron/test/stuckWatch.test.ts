// The stuck warning (M.ORCH-T5129): when a busy CLI's screen last changed, and which look stuck. Run only when the owner asks:
// npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { seenOf, STUCK_MS, stuckOf } from "../src/renderer/sidebar/stuckWatch.ts";

void test("a new or changed screen starts again from now; an unchanged one keeps when it last changed; one not read is dropped", () => {
  const first = seenOf(
    new Map(),
    new Map([
      ["a", "x"],
      ["b", "y"],
    ]),
    100,
  );
  assert.deepEqual(
    [...first],
    [
      ["a", { screen: "x", changedAt: 100 }],
      ["b", { screen: "y", changedAt: 100 }],
    ],
  );
  const second = seenOf(
    first,
    new Map([
      ["a", "x"],
      ["b", "y2"],
    ]),
    200,
  );
  assert.deepEqual(
    [...second],
    [
      ["a", { screen: "x", changedAt: 100 }],
      ["b", { screen: "y2", changedAt: 200 }],
    ],
  );
  assert.deepEqual([...seenOf(second, new Map([["b", "y2"]]), 300)], [["b", { screen: "y2", changedAt: 200 }]]);
});

void test("a CLI is stuck once its screen has stood still for the whole stretch", () => {
  const seen = new Map([
    ["old", { screen: "x", changedAt: 0 }],
    ["fresh", { screen: "y", changedAt: STUCK_MS - 1 }],
  ]);
  assert.deepEqual([...stuckOf(seen, STUCK_MS)], ["old"]);
  assert.deepEqual([...stuckOf(seen, STUCK_MS - 1)], []);
  assert.deepEqual(
    [...stuckOf(seen, 10, 5)].sort(),
    ["fresh", "old"].filter((id) => id === "old"),
  );
});
