// Helm's saved state carried over to SideBar's folders (M.ORCH-T5258). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { helmStateMoves, moveHelmState } from "../src/main/migrateHelm.ts";

void test("Electron's state and slide.json's folder each move from Helm's name to SideBar's", () => {
  const moves = helmStateMoves("A", "L");
  assert.deepEqual(moves, [
    { from: join("A", "MindAttic Helm"), to: join("A", "MindAttic SideBar") },
    { from: join("L", "MindAttic", "Helm"), to: join("L", "MindAttic", "SideBar") },
  ]);
  assert.equal(helmStateMoves("A", undefined).length, 1);
});

void test("a folder is copied only when Helm's is there and SideBar's isn't", () => {
  const there = new Set(["old1", "old2", "new2"]);
  const copied: string[] = [];
  const done = moveHelmState(
    [
      { from: "old1", to: "new1" },
      { from: "old2", to: "new2" },
      { from: "old3", to: "new3" },
    ],
    (from) => copied.push(from),
    (path) => there.has(path),
  );
  assert.deepEqual(copied, ["old1"]);
  assert.deepEqual(done, [{ from: "old1", to: "new1" }]);
});

void test("a copy that fails partway never stops SideBar starting", () => {
  assert.doesNotThrow(() =>
    moveHelmState(
      [{ from: "old", to: "new" }],
      () => {
        throw new Error("locked");
      },
      (path) => path === "old",
    ),
  );
});
