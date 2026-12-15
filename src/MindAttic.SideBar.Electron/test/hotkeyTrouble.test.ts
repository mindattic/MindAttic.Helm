// A hotkey Main couldn't bind, told to the owner (M.ORCH-T5220). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  firstFreeHotkey,
  HOTKEY_FALLBACKS,
  HOTKEY_TROUBLE_EVENT,
  HOTKEY_TROUBLE_GLOBAL,
  hotkeyTroubleKey,
  hotkeyTroubleNotice,
  hotkeyTroubleScript,
  hotkeyTroublesOf,
  hotkeyTroubleText,
} from "../src/shared/hotkeyTrouble.ts";

void test("the banner says plainly which keys are taken, that the hotkey isn't working, and that the left edge still works", () => {
  assert.equal(
    hotkeyTroubleText({ which: "hotkey", wanted: "Control+Alt+Space", reason: "taken" }),
    "Ctrl+Alt+Space is taken by another app, so the slide-in hotkey isn't working. Resting the pointer on a screen's left edge still slides the sidebar in.",
  );
  assert.equal(
    hotkeyTroubleText({ which: "nextHotkey", wanted: "Control+Alt+N", reason: "taken", kept: "Control+Alt+M" }),
    "Ctrl+Alt+N is taken by another app, so the next-waiting hotkey stays Ctrl+Alt+M.",
  );
  assert.ok(
    hotkeyTroubleText({ which: "hotkey", wanted: "Bogus+Q", reason: "invalid" }).startsWith(
      `"Bogus+Q" isn't a key combination SideBar can use`,
    ),
  );
});

void test("the notification names the free key when one was found", () => {
  const notice = hotkeyTroubleNotice({
    which: "hotkey",
    wanted: "Control+Alt+Space",
    reason: "taken",
    free: "Control+Alt+`",
  });
  assert.equal(notice.title, "SideBar's slide-in hotkey isn't bound");
  assert.ok(notice.body.endsWith("Ctrl+Alt+` is free: the sidebar's banner switches to it."));
  assert.ok(
    !hotkeyTroubleNotice({ which: "hotkey", wanted: "Control+Alt+Space", reason: "taken" }).body.includes("free"),
  );
});

void test("the first free fallback is offered, in order, skipping the hotkeys slide.json already names", () => {
  assert.equal(HOTKEY_FALLBACKS[0], "Control+Alt+`");
  const probed: string[] = [];
  const free = firstFreeHotkey(HOTKEY_FALLBACKS, ["control+alt+`", "Control+Alt+N"], (accelerator) => {
    probed.push(accelerator);
    return accelerator !== "Control+Alt+H";
  });
  assert.equal(free, "Control+Alt+J");
  assert.deepEqual(probed, ["Control+Alt+H", "Control+Alt+J"]);
  assert.equal(
    firstFreeHotkey(HOTKEY_FALLBACKS, [], () => false),
    undefined,
  );
});

void test("a trouble's key changes with the keys or the reason, not with case, spaces, the free key or the kept one", () => {
  const base = { which: "hotkey" as const, wanted: "Control+Alt+Space", reason: "taken" as const };
  assert.equal(
    hotkeyTroubleKey(base),
    hotkeyTroubleKey({ ...base, wanted: "control + alt + space", free: "Control+Alt+H" }),
  );
  assert.notEqual(hotkeyTroubleKey(base), hotkeyTroubleKey({ ...base, wanted: "Control+Alt+K" }));
  assert.notEqual(hotkeyTroubleKey(base), hotkeyTroubleKey({ ...base, which: "nextHotkey" }));
  assert.notEqual(hotkeyTroubleKey(base), hotkeyTroubleKey({ ...base, reason: "invalid" }));
});

void test("the page script sets the global and fires the event, and the page reads back only well-formed troubles", () => {
  const troubles = [
    { which: "hotkey" as const, wanted: "Control+Alt+Space", reason: "taken" as const, free: "Control+Alt+H" },
  ];
  const script = hotkeyTroubleScript(troubles);
  assert.ok(script.includes(JSON.stringify(HOTKEY_TROUBLE_GLOBAL)));
  assert.ok(script.includes(JSON.stringify(HOTKEY_TROUBLE_EVENT)));
  assert.ok(script.includes(`= ${JSON.stringify(troubles)};`));
  assert.ok(script.indexOf("dispatchEvent") > script.indexOf(JSON.stringify(troubles)));
  assert.deepEqual(hotkeyTroublesOf(JSON.parse(JSON.stringify(troubles))), troubles);
  assert.deepEqual(hotkeyTroublesOf(undefined), []);
  assert.deepEqual(
    hotkeyTroublesOf([
      { which: "other", wanted: "A", reason: "taken" },
      { which: "hotkey", wanted: 5, reason: "taken" },
      { which: "nextHotkey", wanted: "Control+Alt+N", reason: "busy" },
      { which: "nextHotkey", wanted: "Control+Alt+N", reason: "invalid", kept: "", free: 7 },
    ]),
    [{ which: "nextHotkey", wanted: "Control+Alt+N", reason: "invalid" }],
  );
});
