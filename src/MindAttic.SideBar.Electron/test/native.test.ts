// The native seam (M.ORCH-T4161): Electron's calls go to the preload, and a shell with none has every capability off. Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  capabilitiesOf,
  electronNative,
  nativeCapabilities,
  orchestratorNative,
  setOrchestratorNative,
  type HostInstruction,
} from "../src/renderer/native/index.ts";

void test("electronNative maps each call to the preload", async () => {
  const seen: unknown[][] = [];
  const instruction = { kind: "openFile" } as unknown as HostInstruction;
  const native = electronNative({
    carryOut: (given) => {
      seen.push(["carryOut", given]);
      return Promise.resolve(null);
    },
    windowHandle: () => {
      seen.push(["windowHandle"]);
      return Promise.resolve("1234");
    },
    captureWindow: () => {
      seen.push(["captureWindow"]);
      return Promise.resolve("png");
    },
    openAdminShell: (exe, root) => {
      seen.push(["openAdminShell", exe, root]);
      return Promise.resolve("refused");
    },
    trayDaemon: (daemonRunning) => {
      seen.push(["trayDaemon", daemonRunning]);
      return Promise.resolve();
    },
  });
  assert.equal(await native?.carryOut?.(instruction), null);
  assert.equal(await native?.windowHandle?.(), "1234");
  assert.equal(await native?.captureWindow?.(), "png");
  assert.equal(await native?.openAdminShell?.("cmd.exe", "D:\\Projects"), "refused");
  await native?.trayDaemon?.(false);
  assert.deepEqual(seen, [
    ["carryOut", instruction],
    ["windowHandle"],
    ["captureWindow"],
    ["openAdminShell", "cmd.exe", "D:\\Projects"],
    ["trayDaemon", false],
  ]);
  assert.deepEqual(capabilitiesOf(native), {
    hostInstructions: true,
    desktopPin: true,
    timelapse: true,
    adminShell: true,
  });
});

void test("a preload without a call leaves it out", () => {
  const native = electronNative({ carryOut: () => Promise.resolve(null) });
  assert.deepEqual(capabilitiesOf(native), {
    hostInstructions: true,
    desktopPin: false,
    timelapse: false,
    adminShell: false,
  });
});

void test("with no native every capability is off", () => {
  const off = { hostInstructions: false, desktopPin: false, timelapse: false, adminShell: false };
  assert.equal(electronNative(undefined), undefined);
  assert.deepEqual(capabilitiesOf(undefined), off);
  setOrchestratorNative(undefined);
  assert.equal(orchestratorNative(), undefined);
  assert.deepEqual(nativeCapabilities(), off);
});

void test("another shell supplies its own native calls", () => {
  const own = { windowHandle: () => Promise.resolve("77") };
  setOrchestratorNative(own);
  assert.equal(orchestratorNative(), own);
  assert.deepEqual(nativeCapabilities(), {
    hostInstructions: false,
    desktopPin: true,
    timelapse: false,
    adminShell: false,
  });
});

void test("the slide-in settings calls go through to the preload (M.ORCH-T5128)", async () => {
  const seen: unknown[] = [];
  const native = electronNative({
    slideSettings: () =>
      Promise.resolve({ cover: false, hotkey: "Control+Alt+Space", nextHotkey: "Control+Alt+N", slideMs: 0, lingerMs: 2000, dwellMs: 100 }),
    setSlideSettings: (change) => {
      seen.push(change);
      return Promise.resolve({ cover: true, hotkey: "Control+Alt+Space", nextHotkey: "Control+Alt+N", slideMs: 0, lingerMs: 2000, dwellMs: 100 });
    },
  });
  assert.deepEqual(await native?.slideSettings?.(), {
    cover: false,
    hotkey: "Control+Alt+Space",
    nextHotkey: "Control+Alt+N",
    slideMs: 0,
    lingerMs: 2000,
    dwellMs: 100,
  });
  assert.deepEqual(await native?.setSlideSettings?.({ cover: true }), {
    cover: true,
    hotkey: "Control+Alt+Space",
    nextHotkey: "Control+Alt+N",
    slideMs: 0,
    lingerMs: 2000,
    dwellMs: 100,
  });
  assert.deepEqual(seen, [{ cover: true }]);
  assert.equal(electronNative({ carryOut: () => Promise.resolve(null) })?.slideSettings, undefined);
});
