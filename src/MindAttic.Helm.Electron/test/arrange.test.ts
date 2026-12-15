// The sidebar's Arrange strip (M.ORCH-T5118, M.ORCH-T5132): the table-size picker's maths and which CLIs an arrangement
// places. Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  arrangeOrder,
  clampGrid,
  GRID_MAX,
  GRID_START,
  gridAt,
  gridLabel,
  gridStep,
  visibleGrid,
} from "../src/renderer/sidebar/arrange.ts";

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

void test("the picker goes up to what the engine lays out: 12 across, 6 down", () => {
  assert.deepEqual(GRID_MAX, { cols: 12, rows: 6 });
  assert.deepEqual(clampGrid(20, 9), { cols: 12, rows: 6 });
  assert.deepEqual(clampGrid(0, -3), { cols: 1, rows: 1 });
  assert.deepEqual(clampGrid(3.7, 2.2), { cols: 3, rows: 2 });
});

void test("a cell picks everything from the top-left to it", () => {
  assert.deepEqual(gridAt(0, 0), { cols: 1, rows: 1 });
  assert.deepEqual(gridAt(2, 1), { cols: 3, rows: 2 });
  assert.deepEqual(gridAt(15, 10), GRID_MAX);
});

void test("the visible area starts small and grows one past the selection, up to the maximum", () => {
  assert.deepEqual(visibleGrid(undefined), GRID_START);
  assert.deepEqual(visibleGrid({ cols: 3, rows: 2 }), GRID_START);
  assert.deepEqual(visibleGrid({ cols: 6, rows: 3 }), { cols: 7, rows: 4 });
  assert.deepEqual(visibleGrid({ cols: 12, rows: 6 }), GRID_MAX);
});

void test("the label says the size and how many CLIs it places, capped by how many run", () => {
  assert.equal(gridLabel({ cols: 3, rows: 2 }, 10), "3 x 2 · 6 CLIs");
  assert.equal(gridLabel({ cols: 3, rows: 2 }, 4), "3 x 2 · 4 CLIs");
  assert.equal(gridLabel({ cols: 2, rows: 2 }, 1), "2 x 2 · 1 CLI");
  assert.equal(gridLabel({ cols: 1, rows: 1 }, 0), "1 x 1 · 0 CLIs");
});

void test("arrows grow and shrink the selection by one cell, held to the grid", () => {
  const at = { cols: 3, rows: 2 };
  assert.deepEqual(gridStep(at, "ArrowRight"), { cols: 4, rows: 2 });
  assert.deepEqual(gridStep(at, "ArrowLeft"), { cols: 2, rows: 2 });
  assert.deepEqual(gridStep(at, "ArrowDown"), { cols: 3, rows: 3 });
  assert.deepEqual(gridStep(at, "ArrowUp"), { cols: 3, rows: 1 });
  assert.deepEqual(gridStep({ cols: 1, rows: 1 }, "ArrowLeft"), { cols: 1, rows: 1 });
  assert.deepEqual(gridStep(GRID_MAX, "ArrowRight"), GRID_MAX);
});

void test("Home and End jump to 1 x 1 and the maximum; nothing picked starts at 1 x 1; other keys do nothing", () => {
  assert.deepEqual(gridStep({ cols: 5, rows: 4 }, "Home"), { cols: 1, rows: 1 });
  assert.deepEqual(gridStep(undefined, "End"), GRID_MAX);
  assert.deepEqual(gridStep(undefined, "ArrowDown"), { cols: 1, rows: 1 });
  assert.equal(gridStep({ cols: 2, rows: 2 }, "a"), undefined);
});
