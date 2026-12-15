// The sidebar's Arrange strip (M.ORCH-T5118, M.ORCH-T5132, M.ORCH-T5216): the table-size picker's maths, its own layer's
// sizes, and which CLIs an arrangement places. Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cellAt,
  gridSizeOf,
  pagePoint,
  PICKER_PAD,
  PICKER_PITCH,
  pickerAnchor,
  pickerBounds,
  pickerRoom,
  PICKER_GAP,
  pickerCap,
  pickerLayout,
  pickerParamsOf,
  pickerRoute,
  visibleGrid,
} from "../src/shared/arrangePicker.ts";
import { arrangeOrder, clampGrid, GRID_MAX, gridAt, gridLabel, gridStep } from "../src/renderer/sidebar/arrange.ts";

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

void test("the picker starts as one cell and always shows one column and one row past the highlight, up to its cap", () => {
  assert.deepEqual(visibleGrid({ cols: 1, rows: 1 }, GRID_MAX), { cols: 2, rows: 2 });
  assert.deepEqual(visibleGrid({ cols: 3, rows: 2 }, GRID_MAX), { cols: 4, rows: 3 });
  assert.deepEqual(visibleGrid({ cols: 12, rows: 6 }, GRID_MAX), GRID_MAX);
  assert.deepEqual(visibleGrid({ cols: 4, rows: 2 }, { cols: 4, rows: 6 }), { cols: 4, rows: 3 });
  assert.deepEqual(visibleGrid({ cols: 1, rows: 1 }, { cols: 1, rows: 1 }), { cols: 1, rows: 1 });
});

/** The page point at the centre of the zero-based cell. */
const centre = (col: number, row: number) => ({
  x: PICKER_PAD + col * PICKER_PITCH + PICKER_PITCH / 2 - 2,
  y: PICKER_PAD + row * PICKER_PITCH + PICKER_PITCH / 2 - 2,
});

void test("the pointer picks every cell from the first to the one under it, growing from where it is", () => {
  assert.deepEqual(cellAt(centre(0, 0), GRID_MAX), { cols: 1, rows: 1 });
  assert.deepEqual(cellAt(centre(2, 1), GRID_MAX), { cols: 3, rows: 2 });
  assert.deepEqual(cellAt(centre(11, 5), GRID_MAX), GRID_MAX);
});

void test("past the cap the pointer keeps the cap for a cell's width, and further out, or above and left, it picks nothing", () => {
  assert.deepEqual(cellAt(centre(12, 2), GRID_MAX), { cols: 12, rows: 3 });
  assert.deepEqual(cellAt(centre(4, 6), GRID_MAX), { cols: 5, rows: 6 });
  assert.equal(cellAt(centre(13, 0), GRID_MAX), undefined);
  assert.equal(cellAt(centre(0, 7), GRID_MAX), undefined);
  assert.equal(cellAt({ x: PICKER_PAD - 1, y: PICKER_PAD + 2 }, GRID_MAX), undefined);
  assert.equal(cellAt({ x: PICKER_PAD + 2, y: PICKER_PAD - 1 }, GRID_MAX), undefined);
  assert.deepEqual(cellAt(centre(2, 2), { cols: 2, rows: 2 }), { cols: 2, rows: 2 });
  assert.equal(cellAt(centre(3, 3), { cols: 2, rows: 2 }), undefined);
});

void test("the panel grows with the grid, and its label sits under the cells at the selection's last column", () => {
  const small = pickerLayout({ cols: 1, rows: 1 }, GRID_MAX);
  const big = pickerLayout({ cols: 3, rows: 2 }, GRID_MAX);
  assert.deepEqual(big.visible, { cols: 4, rows: 3 });
  assert.ok(big.height > small.height);
  assert.ok(big.width >= small.width);
  assert.equal(small.label.x, PICKER_PAD);
  assert.equal(big.label.x, PICKER_PAD + 2 * PICKER_PITCH);
  assert.ok(big.label.y > PICKER_PAD + 2 * PICKER_PITCH, "under the cells");
  assert.ok(big.label.y < big.height);
});

const work = { x: 0, y: 0, width: 1920, height: 1040 };

void test("the cap is the engine's 12 x 6 where the screen has room", () => {
  assert.deepEqual(pickerCap({ x: 100, y: 100 }, work, 1), GRID_MAX);
});

void test("the cap shrinks to what fits the work area right of and below the square, at the page's zoom", () => {
  const cap = pickerCap({ x: 1700, y: 900 }, work, 1);
  assert.ok(cap.cols < 12 && cap.cols >= 1, JSON.stringify(cap));
  assert.ok(cap.rows < 6 && cap.rows >= 1, JSON.stringify(cap));
  const panel = pickerLayout(cap, cap);
  assert.ok(1700 - PICKER_PAD + panel.width <= work.width);
  assert.ok(900 - PICKER_PAD + panel.height <= work.height);
  const zoomed = pickerCap({ x: 1500, y: 100 }, work, 2);
  assert.ok(zoomed.cols < pickerCap({ x: 1500, y: 100 }, work, 1).cols);
  assert.deepEqual(pickerCap({ x: 1915, y: 1035 }, work, 1), { cols: 1, rows: 1 });
});

void test("the window puts its first cell over the square and stays inside the work area", () => {
  assert.deepEqual(pickerBounds({ x: 100, y: 200 }, { width: 150, height: 90 }, 1, work), {
    x: 100 - PICKER_PAD,
    y: 200 - PICKER_PAD,
    width: 150,
    height: 90,
  });
  assert.deepEqual(pickerBounds({ x: 100, y: 200 }, { width: 150, height: 90 }, 1.5, work), {
    x: 100 - PICKER_PAD * 1.5,
    y: 200 - PICKER_PAD * 1.5,
    width: 225,
    height: 135,
  });
  const clamped = pickerBounds({ x: 1900, y: 1030 }, { width: 150, height: 90 }, 1, work);
  assert.deepEqual(clamped, { x: 1770, y: 950, width: 150, height: 90 });
  const offset = pickerBounds({ x: 2, y: 2 }, { width: 150, height: 90 }, 1, { x: 0, y: 0, width: 800, height: 600 });
  assert.equal(offset.x, 0);
  assert.equal(offset.y, 0);
});

void test("a screen point reads as a page point in the picker at its zoom", () => {
  assert.deepEqual(pagePoint({ x: 150, y: 260 }, { x: 100, y: 200 }, 1), { x: 50, y: 60 });
  assert.deepEqual(pagePoint({ x: 150, y: 260 }, { x: 100, y: 200 }, 2), { x: 25, y: 30 });
});

void test("the picker's route carries what it starts with, and only its route is read as one", () => {
  const params = { running: 7, cap: { cols: 9, rows: 4 }, dragging: true };
  assert.deepEqual(pickerParamsOf(`#${pickerRoute(params)}`), params);
  assert.deepEqual(pickerParamsOf(pickerRoute({ ...params, dragging: false })), { ...params, dragging: false });
  assert.equal(pickerParamsOf("#/terminal"), undefined);
  assert.equal(pickerParamsOf(""), undefined);
  assert.deepEqual(pickerParamsOf("#/arrange-picker?running=x&cols=40&rows=0"), {
    running: 0,
    cap: { cols: 12, rows: 1 },
    dragging: false,
  });
});

void test("a pick from the picker page is held to its cap; anything else is no pick", () => {
  assert.deepEqual(gridSizeOf({ cols: 3, rows: 2 }), { cols: 3, rows: 2 });
  assert.deepEqual(gridSizeOf({ cols: 30, rows: 2.7 }, { cols: 8, rows: 6 }), { cols: 8, rows: 2 });
  assert.equal(gridSizeOf(null), undefined);
  assert.equal(gridSizeOf({ cols: "3", rows: 2 }), undefined);
  assert.equal(gridSizeOf({ cols: Number.NaN, rows: 2 }), undefined);
});

void test("the label says the size and how many CLIs it places, capped by how many run", () => {
  assert.equal(gridLabel({ cols: 3, rows: 2 }, 10), "3 x 2 · 6 CLIs");
  assert.equal(gridLabel({ cols: 3, rows: 2 }, 4), "3 x 2 · 4 CLIs");
  assert.equal(gridLabel({ cols: 2, rows: 2 }, 1), "2 x 2 · 1 CLI");
  assert.equal(gridLabel({ cols: 1, rows: 1 }, 0), "1 x 1 · 0 CLIs");
});

void test("arrows grow and shrink the selection by one cell, held to the grid or the picker's cap", () => {
  const at = { cols: 3, rows: 2 };
  assert.deepEqual(gridStep(at, "ArrowRight"), { cols: 4, rows: 2 });
  assert.deepEqual(gridStep(at, "ArrowLeft"), { cols: 2, rows: 2 });
  assert.deepEqual(gridStep(at, "ArrowDown"), { cols: 3, rows: 3 });
  assert.deepEqual(gridStep(at, "ArrowUp"), { cols: 3, rows: 1 });
  assert.deepEqual(gridStep({ cols: 1, rows: 1 }, "ArrowLeft"), { cols: 1, rows: 1 });
  assert.deepEqual(gridStep(GRID_MAX, "ArrowRight"), GRID_MAX);
  const cap = { cols: 4, rows: 3 };
  assert.deepEqual(gridStep({ cols: 4, rows: 2 }, "ArrowRight", cap), { cols: 4, rows: 2 });
  assert.deepEqual(gridStep({ cols: 4, rows: 3 }, "ArrowDown", cap), cap);
  assert.deepEqual(gridStep({ cols: 1, rows: 1 }, "End", cap), cap);
});

void test("Home and End jump to 1 x 1 and the maximum; nothing picked starts at 1 x 1; other keys do nothing", () => {
  assert.deepEqual(gridStep({ cols: 5, rows: 4 }, "Home"), { cols: 1, rows: 1 });
  assert.deepEqual(gridStep(undefined, "End"), GRID_MAX);
  assert.deepEqual(gridStep(undefined, "ArrowDown"), { cols: 1, rows: 1 });
  assert.equal(gridStep({ cols: 2, rows: 2 }, "a"), undefined);
});

void test("the picker opens just below the Arrange square, its left edge on the square's (M.ORCH-T5261)", () => {
  const square = { x: 40, y: 8, height: 28 };
  assert.deepEqual(pickerAnchor({ x: 0, y: 0 }, square, 1), { x: 40, y: 8 + 28 + PICKER_GAP });
  assert.deepEqual(pickerAnchor({ x: 100, y: 50 }, square, 1.5), { x: 160, y: 50 + (8 + 28 + PICKER_GAP) * 1.5 });
});

void test("a pinned sidebar's strip counts as room: the picker may open over it", () => {
  const screenBounds = { x: 0, y: 0, width: 1920, height: 1080 };
  const workArea = { x: 360, y: 0, width: 1560, height: 1040 };
  assert.deepEqual(pickerRoom(screenBounds, workArea), { x: 0, y: 0, width: 1920, height: 1040 });
});
