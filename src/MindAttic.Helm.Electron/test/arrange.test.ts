// The sidebar's Arrange strip (M.ORCH-T5118): which arrangements it offers and which CLIs an arrangement places. Run only
// when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ARRANGEMENTS, arrangementName, arrangeOrder } from "../src/renderer/sidebar/arrange.ts";

void test("the strip offers 2x1, 3x1, 3x2, 6x1 and 6x3, in that order", () => {
  assert.deepEqual(
    ARRANGEMENTS.map(({ cols, rows }) => arrangementName(cols, rows)),
    ["2x1", "3x1", "3x2", "6x1", "6x3"],
  );
});

void test("CLIs whose windows are open go first, then the rest, each keeping tree order", () => {
  const open = new Set(["c", "a"]);
  assert.deepEqual(
    arrangeOrder(["a", "b", "c", "d"], (id) => open.has(id)),
    ["a", "c", "b", "d"],
  );
});

void test("with nothing open, or everything open, tree order stands", () => {
  assert.deepEqual(
    arrangeOrder(["a", "b"], () => false),
    ["a", "b"],
  );
  assert.deepEqual(
    arrangeOrder(["a", "b"], () => true),
    ["a", "b"],
  );
  assert.deepEqual(
    arrangeOrder([], () => true),
    [],
  );
});
