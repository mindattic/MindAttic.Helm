// The slide-in sidebar (M.ORCH-T5117): its geometry, and its settings, the cover switch (M.ORCH-T5119) and the hotkey
// (M.ORCH-T5120). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acceleratorOf,
  ESCAPE_TAKERS,
  escapeTakenScript,
  sameAccelerator,
  slideSettingsChange,
  DEFAULT_SLIDE_SETTINGS,
  edgeDisplay,
  hotkeyLabel,
  edgeArea,
  pointerOff,
  SLIDE_WIDTH,
  slideBounds,
  slideSettingsOf,
  lingerOver,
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
  assert.deepEqual(slideBounds({ x: 2560, y: 40, width: 1920, height: 1000 }, 1), {
    x: 2560,
    y: 40,
    width: SLIDE_WIDTH,
    height: 1000,
  });
  assert.deepEqual(slideBounds({ x: 0, y: 0, width: 200, height: 400 }, 1), { x: 0, y: 0, width: 200, height: 400 });
});

void test("the cover is off, the hotkey is Ctrl+Alt+Space and the next-waiting hotkey Ctrl+Alt+N by default", () => {
  assert.deepEqual(DEFAULT_SLIDE_SETTINGS, {
    cover: false,
    hotkey: "Control+Alt+Space",
    nextHotkey: "Control+Alt+N",
    slideMs: 0,
    lingerMs: 2000,
    dwellMs: 100,
  });
  assert.deepEqual(slideSettingsOf(undefined), DEFAULT_SLIDE_SETTINGS);
  assert.deepEqual(slideSettingsOf("nonsense"), DEFAULT_SLIDE_SETTINGS);
  assert.deepEqual(slideSettingsOf({}), DEFAULT_SLIDE_SETTINGS);
});

void test("slide.json's values are taken when they're the right type, and the defaults stand in when not", () => {
  assert.deepEqual(slideSettingsOf({ cover: true, hotkey: " Alt+F1 ", nextHotkey: "Control+Alt+N", slideMs: 400 }), {
    cover: true,
    hotkey: "Alt+F1",
    nextHotkey: "Control+Alt+N",
    slideMs: 400,
    lingerMs: 2000,
    dwellMs: 100,
  });
  assert.deepEqual(slideSettingsOf({ cover: "yes", hotkey: 5 }), DEFAULT_SLIDE_SETTINGS);
  // An empty hotkey is kept: it turns the hotkey off.
  assert.deepEqual(slideSettingsOf({ hotkey: "", nextHotkey: "Control+Alt+N" }), {
    cover: false,
    hotkey: "",
    nextHotkey: "Control+Alt+N",
    slideMs: 0,
    lingerMs: 2000,
    dwellMs: 100,
  });
});

void test("an unpinned sidebar holds still for its linger, then snaps shut (M.ORCH-T5424)", () => {
  assert.equal(lingerOver(0, 2000), false);
  assert.equal(lingerOver(1999, 2000), false);
  assert.equal(lingerOver(2000, 2000), true);
  assert.equal(lingerOver(0, 0), true);
  assert.equal(slideSettingsOf({ lingerMs: 1500 }).lingerMs, 1500);
  assert.equal(slideSettingsOf({ lingerMs: -1 }).lingerMs, 2000);
});

void test("the hotkey reads as people write it", () => {
  assert.equal(hotkeyLabel("Control+Alt+Space"), "Ctrl+Alt+Space");
  assert.equal(hotkeyLabel("CommandOrControl+Shift+K"), "Ctrl+Shift+K");
  assert.equal(hotkeyLabel("Alt+F1"), "Alt+F1");
  assert.equal(hotkeyLabel(""), "off");
});

const press = (
  code: string,
  mods: Partial<{ ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }> = {},
  key = code,
) => ({
  key,
  code,
  ctrl: mods.ctrl ?? false,
  alt: mods.alt ?? false,
  shift: mods.shift ?? false,
  meta: mods.meta ?? false,
});

void test("pressing keys gives the hotkey in Electron's form, modifiers first in Electron's order (M.ORCH-T5128)", () => {
  assert.equal(acceleratorOf(press("Space", { ctrl: true, alt: true }, " ")), "Control+Alt+Space");
  assert.equal(acceleratorOf(press("KeyH", { ctrl: true, shift: true }, "H")), "Control+Shift+H");
  assert.equal(acceleratorOf(press("Digit1", { alt: true }, "!")), "Alt+1");
  assert.equal(acceleratorOf(press("ArrowLeft", { meta: true, ctrl: true })), "Control+Super+Left");
  assert.equal(acceleratorOf(press("Numpad5", { ctrl: true }, "5")), "Control+num5");
});

void test("the physical key counts, so Shift or the keyboard layout doesn't change it", () => {
  assert.equal(acceleratorOf(press("KeyA", { ctrl: true }, "q")), "Control+A");
  assert.equal(acceleratorOf(press("Slash", { ctrl: true, shift: true }, "?")), "Control+Shift+/");
});

void test("an F-key alone is a hotkey, but an ordinary key needs Ctrl, Alt or Win", () => {
  assert.equal(acceleratorOf(press("F9")), "F9");
  assert.equal(acceleratorOf(press("F24", { shift: true })), "Shift+F24");
  assert.equal(acceleratorOf(press("KeyK")), undefined);
  assert.equal(acceleratorOf(press("KeyK", { shift: true }, "K")), undefined);
});

void test("modifiers alone, or a key it can't name, give no hotkey yet", () => {
  assert.equal(acceleratorOf(press("ControlLeft", { ctrl: true }, "Control")), undefined);
  assert.equal(acceleratorOf(press("ShiftLeft", { ctrl: true, shift: true }, "Shift")), undefined);
  assert.equal(acceleratorOf(press("IntlRo", { ctrl: true }, "ro")), undefined);
});

void test("the next-waiting hotkey is read like the other: trimmed, empty turns it off, anything else is the default (M.ORCH-T5129)", () => {
  assert.equal(slideSettingsOf({ nextHotkey: " Alt+F3 " }).nextHotkey, "Alt+F3");
  assert.equal(slideSettingsOf({ nextHotkey: "" }).nextHotkey, "");
  assert.equal(slideSettingsOf({ nextHotkey: 7 }).nextHotkey, "Control+Alt+N");
  assert.equal(slideSettingsOf({}).nextHotkey, "Control+Alt+N");
});

void test("a settings write takes only rightly typed fields, and never one hotkey that the other already holds (review fix, M.ORCH-T5129)", () => {
  const current = { cover: false, hotkey: "Control+Alt+Space", nextHotkey: "Control+Alt+N", slideMs: 0, lingerMs: 2000, dwellMs: 100 };
  assert.deepEqual(slideSettingsChange(current, { cover: true }), { cover: true });
  // A wrongly typed field is left out rather than reset to its default.
  assert.deepEqual(slideSettingsChange(current, { hotkey: 5, cover: "yes" }), {});
  assert.deepEqual(slideSettingsChange(current, { hotkey: " Alt+F1 " }), { hotkey: "Alt+F1" });
  // The other hotkey's keys aren't taken...
  assert.deepEqual(slideSettingsChange(current, { nextHotkey: "Control+Alt+Space" }), {});
  assert.deepEqual(slideSettingsChange(current, { hotkey: "Control+Alt+N" }), {});
  // ...but swapping the two in one write is fine, and off is always allowed.
  assert.deepEqual(slideSettingsChange(current, { hotkey: "Control+Alt+N", nextHotkey: "Control+Alt+Space" }), {
    hotkey: "Control+Alt+N",
    nextHotkey: "Control+Alt+Space",
  });
  assert.deepEqual(slideSettingsChange({ ...current, nextHotkey: "", slideMs: 0 }, { hotkey: "" }), {
    hotkey: "",
  });
  assert.deepEqual(slideSettingsChange(current, null), {});
});

void test("two hotkeys that differ only in case or spaces are the same keys, and a write can't give both of them (review fix)", () => {
  assert.equal(sameAccelerator("control+alt+n", "Control+Alt+N"), true);
  assert.equal(sameAccelerator("Control + Alt + N", "Control+Alt+N"), true);
  assert.equal(sameAccelerator("Control+Alt+M", "Control+Alt+N"), false);
  const current = { cover: false, hotkey: "Control+Alt+Space", nextHotkey: "Control+Alt+N", slideMs: 0, lingerMs: 2000, dwellMs: 100 };
  assert.deepEqual(slideSettingsChange(current, { hotkey: "control+alt+n" }), {});
});

void test("Escape is looked for in the page's open dialogs, menus, hotkey capture and open Arrange picker, shown ones only", () => {
  for (const taker of [
    '[role="dialog"]',
    '[role="alertdialog"]',
    '[role="menu"]',
    ".orch-slide-settings__capture",
    '.orch-arrange__open[aria-expanded="true"]',
  ])
    assert.ok(ESCAPE_TAKERS.includes(taker), taker);
  const script = escapeTakenScript();
  assert.ok(script.includes(JSON.stringify(ESCAPE_TAKERS)));
  assert.ok(script.includes("getClientRects"));
});

void test("slide and fade are instant by default (one speed, 0); slide.json may ask 0 to 2000 ms, anything else is instant (M.ORCH-T5147)", () => {
  assert.equal(DEFAULT_SLIDE_SETTINGS.slideMs, 0);
  assert.equal(slideSettingsOf({ slideMs: 0 }).slideMs, 0);
  assert.equal(slideSettingsOf({ slideMs: 600.4 }).slideMs, 600);
  assert.equal(slideSettingsOf({ slideMs: -5 }).slideMs, 0);
  assert.equal(slideSettingsOf({ slideMs: 5000 }).slideMs, 0);
  assert.equal(slideSettingsOf({ slideMs: "fast" }).slideMs, 0);
  const current = { cover: false, hotkey: "Control+Alt+Space", nextHotkey: "Control+Alt+N", slideMs: 0, lingerMs: 2000, dwellMs: 100 };
  assert.deepEqual(slideSettingsChange(current, { slideMs: 400 }), { slideMs: 400, slideMsChosen: true });
  assert.deepEqual(slideSettingsChange(current, { slideMs: "slow" }), {});
  // The fade has no speed of its own any more: a fadeMs is ignored.
  assert.deepEqual(slideSettingsChange(current, { fadeMs: 60 }), {});
});

void test("a slide.json an older build wrote keeps neither its fadeMs nor its old default speed (M.ORCH-T5221)", () => {
  const old = { cover: false, hotkey: "Control+Alt+Space", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 };
  assert.deepEqual(slideSettingsOf(old), { ...DEFAULT_SLIDE_SETTINGS });
  assert.equal("fadeMs" in slideSettingsOf(old), false);
  // Any other speed was the owner's, marker or not.
  assert.equal(slideSettingsOf({ ...old, slideMs: 400 }).slideMs, 400);
  // The owner moved the slider to 150: slideMsChosen keeps it.
  assert.deepEqual(slideSettingsOf({ ...old, slideMsChosen: true }), {
    ...DEFAULT_SLIDE_SETTINGS,
    slideMs: 150,
    slideMsChosen: true,
  });
  assert.equal(slideSettingsOf({ ...old, slideMsChosen: "yes" }).slideMs, 0);
  // A slider move records the choice, so it survives the next read.
  const change = slideSettingsChange(DEFAULT_SLIDE_SETTINGS, { slideMs: 150 });
  assert.equal(slideSettingsOf({ ...DEFAULT_SLIDE_SETTINGS, ...change }).slideMs, 150);
});

void test("the sidebar slides in from the screen's left edge, never beside a bar's strip (M.ORCH-T5270, M.ORCH-T5273)", () => {
  // Windows has taken a 360-wide strip out of the work area; the reveal still lands at the screen's left edge.
  const area = edgeArea({ x: 0, y: 0, width: 5120, height: 1440 }, { x: 360, y: 0, width: 4760, height: 1392 });
  assert.deepEqual(area, { x: 0, y: 0, width: 5120, height: 1392 });
  assert.equal(slideBounds(area, 1).x, 0);
  // Out by exactly its width, in by exactly its width.
  assert.equal(slideBounds(area, 0).x, -SLIDE_WIDTH);
  assert.equal(slideBounds(area, 1).width, SLIDE_WIDTH);
});

void test("the unpinned sidebar slides out once the pointer is off it, past its right edge or any other (M.ORCH-T5298)", () => {
  const bar = { x: 0, y: 0, width: SLIDE_WIDTH, height: 1392 };
  assert.equal(pointerOff({ x: 0, y: 500 }, bar), false);
  assert.equal(pointerOff({ x: SLIDE_WIDTH - 1, y: 500 }, bar), false);
  assert.equal(pointerOff({ x: SLIDE_WIDTH, y: 500 }, bar), true);
  assert.equal(pointerOff({ x: 100, y: 1392 }, bar), true);
});

void test("docked right, it rests on the screen's rightmost column and slides in and out by its width from there (M.ORCH-T5301)", () => {
  const wide = screenAt(0, 0, 3600, 1440);
  assert.equal(edgeDisplay({ x: 3599, y: 700 }, [wide], "right"), wide);
  assert.equal(edgeDisplay({ x: 0, y: 700 }, [wide], "right"), undefined);
  const area = edgeArea(wide.bounds, { x: 0, y: 0, width: 3240, height: 1392 }, "right");
  assert.deepEqual(area, { x: 0, y: 0, width: 3600, height: 1392 });
  assert.equal(slideBounds(area, 1, "right").x, 3600 - SLIDE_WIDTH);
  assert.equal(slideBounds(area, 0, "right").x, 3600);
  assert.equal(slideSettingsOf({ side: "right" }).side, "right");
  assert.equal(slideSettingsOf({ side: "up" }).side, undefined);
});
