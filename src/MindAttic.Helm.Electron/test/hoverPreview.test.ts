// The hover preview's shared fact (M.ORCH-T5127): which CLI to preview, and who hears when it changes. Run only when the
// owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hoveredCli, onHoveredCli, setHoveredCli } from "../src/renderer/sidebar/hoverPreview.ts";

void test("naming a CLI to preview is heard; naming the same one again isn't; clearing it is", () => {
  setHoveredCli(undefined);
  let heard = 0;
  const stop = onHoveredCli(() => {
    heard++;
  });
  try {
    setHoveredCli("t1");
    assert.equal(hoveredCli(), "t1");
    setHoveredCli("t1");
    assert.equal(heard, 1);
    setHoveredCli("t2");
    setHoveredCli(undefined);
    assert.equal(hoveredCli(), undefined);
    assert.equal(heard, 3);
  } finally {
    stop();
  }
  setHoveredCli("t3");
  assert.equal(heard, 3);
  setHoveredCli(undefined);
});
