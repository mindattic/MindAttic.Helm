// The slide-in sidebar (M.ORCH-T5117): its geometry, and its settings, the cover switch (M.ORCH-T5119) and the hotkey
// (M.ORCH-T5120). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_SLIDE_SETTINGS,
  edgeDisplay,
  hotkeyLabel,
  SLIDE_WIDTH,
  slideBounds,
  slideSettingsOf,
} from "../src/shared/slide.ts";

const screenAt = (x: number, y: number, width: number, height: number) => ({ bounds: { x, y, width, height } });

void test("the pointer on a screen's leftmost column finds that screen", () => {
  const wide = screenAt(0, 0, 5120, 1440);
  assert.equal(edgeDisplay({ x: 0, y: 700 }, [wide]), wide);
  assert.equal(edgeDisplay({ x: 1, y: 700 }, [wide]), undefined);
  assert.equal(edgeDisplay({ x: 0, y: 1440 }, [wide]), undefined);
});

void test("the seam between two side-by-side screens is not a left edge, but the leftmost screen's edge is", () => {
  const left = screenAt(-1920, 0, 1920, 1080);
  const right = screenAt(0, 0, 2560, 1440);
  assert.equal(edgeDisplay({ x: 0, y: 500 }, [left, right]), undefined);
  assert.equal(edgeDisplay({ x: -1920, y: 500 }, [left, right]), left);
  // Below the left screen's height, the right screen's edge is open again.
  assert.equal(edgeDisplay({ x: 0, y: 1200 }, [left, right]), right);
});

void test("the screen found is the one the pointer is on, whatever order the screens are listed in", () => {
  const left = screenAt(-1920, 0, 1920, 1080);
  const right = screenAt(0, 0, 2560, 1440);
  assert.equal(edgeDisplay({ x: -1920, y: 500 }, [right, left]), left);
  assert.equal(edgeDisplay({ x: 0, y: 1200 }, [right, left]), right);
  assert.equal(edgeDisplay({ x: 0, y: 500 }, [right, left]), undefined);
});

void test("the sidebar slides from just off the work area's left to its place, full height", () => {
  const work = { x: 0, y: 0, width: 5120, height: 1392 };
  assert.deepEqual(slideBounds(work, 0), { x: -SLIDE_WIDTH, y: 0, width: SLIDE_WIDTH, height: 1392 });
  assert.deepEqual(slideBounds(work, 1), { x: 0, y: 0, width: SLIDE_WIDTH, height: 1392 });
  assert.equal(slideBounds(work, 0.5).x, -SLIDE_WIDTH / 2);
});

void test("on a second screen and on a screen narrower than the sidebar it still fits", () => {
  assert.deepEqual(slideBounds({ x: 2560, y: 40, width: 1920, height: 1000 }, 1), { x: 2560, y: 40, width: SLIDE_WIDTH, height: 1000 });
  assert.deepEqual(slideBounds({ x: 0, y: 0, width: 200, height: 400 }, 1), { x: 0, y: 0, width: 200, height: 400 });
});

void test("the cover is off and the hotkey is Ctrl+Alt+Space by default", () => {
  assert.deepEqual(DEFAULT_SLIDE_SETTINGS, { cover: false, hotkey: "Control+Alt+Space" });
  assert.deepEqual(slideSettingsOf(undefined), DEFAULT_SLIDE_SETTINGS);
  assert.deepEqual(slideSettingsOf("nonsense"), DEFAULT_SLIDE_SETTINGS);
  assert.deepEqual(slideSettingsOf({}), DEFAULT_SLIDE_SETTINGS);
});

void test("slide.json's values are taken when they're the right type, and the defaults stand in when not", () => {
  assert.deepEqual(slideSettingsOf({ cover: true, hotkey: " Alt+F1 " }), { cover: true, hotkey: "Alt+F1" });
  assert.deepEqual(slideSettingsOf({ cover: "yes", hotkey: 5 }), DEFAULT_SLIDE_SETTINGS);
  // An empty hotkey is kept: it turns the hotkey off.
  assert.deepEqual(slideSettingsOf({ hotkey: "" }), { cover: false, hotkey: "" });
});

void test("the hotkey reads as people write it", () => {
  assert.equal(hotkeyLabel("Control+Alt+Space"), "Ctrl+Alt+Space");
  assert.equal(hotkeyLabel("CommandOrControl+Shift+K"), "Ctrl+Shift+K");
  assert.equal(hotkeyLabel("Alt+F1"), "Alt+F1");
  assert.equal(hotkeyLabel(""), "off");
});
