// The sidebar's panel group order (M.ORCH-T4921, M.ORCH-T4922). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { reordered } from "../src/renderer/sidebar/panelLayout.ts";

void test("dragging the top panel onto the one below moves it after", () => {
  assert.deepEqual(reordered(["orgs", "machines"], "orgs", "machines"), ["machines", "orgs"]);
});

void test("dragging the bottom panel onto the one above moves it before", () => {
  assert.deepEqual(reordered(["orgs", "machines"], "machines", "orgs"), ["machines", "orgs"]);
});

void test("a drop on itself or on an unknown panel changes nothing", () => {
  assert.deepEqual(reordered(["a", "b", "c"], "b", "b"), ["a", "b", "c"]);
  assert.deepEqual(reordered(["a", "b", "c"], "b", "z"), ["a", "b", "c"]);
});

void test("in a longer group a panel lands on its target's place either way", () => {
  assert.deepEqual(reordered(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]);
  assert.deepEqual(reordered(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]);
});
