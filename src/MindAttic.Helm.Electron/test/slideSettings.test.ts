// slide.json, the slide-in sidebar's settings file (M.ORCH-T5119, M.ORCH-T5120): read, written, created and watched.
// Run only when the owner asks: npm test. Each test points LOCALAPPDATA at its own temporary folder.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { DEFAULT_SLIDE_SETTINGS } from "../src/shared/slide.ts";
import {
  ensureSlideSettingsFile,
  readSlideSettings,
  slideSettingsFile,
  watchSlideSettings,
  writeSlideSettings,
} from "../src/main/slideSettings.ts";

let folder = "";
let before: string | undefined;

beforeEach(() => {
  before = process.env.LOCALAPPDATA;
  folder = mkdtempSync(join(tmpdir(), "helm-slide-"));
  process.env.LOCALAPPDATA = folder;
});

afterEach(() => {
  if (before === undefined) delete process.env.LOCALAPPDATA;
  else process.env.LOCALAPPDATA = before;
  rmSync(folder, { recursive: true, force: true });
});

void test("the file is %LOCALAPPDATA%\\MindAttic\\Helm\\slide.json", () => {
  assert.equal(slideSettingsFile(), join(folder, "MindAttic", "Helm", "slide.json"));
});

void test("with no file the settings are the defaults, and ensuring one writes the defaults out", () => {
  assert.deepEqual(readSlideSettings(), DEFAULT_SLIDE_SETTINGS);
  ensureSlideSettingsFile();
  assert.deepEqual(JSON.parse(readFileSync(slideSettingsFile(), "utf8")), DEFAULT_SLIDE_SETTINGS);
});

void test("ensuring a file that exists leaves it as it is", () => {
  mkdirSync(dirname(slideSettingsFile()), { recursive: true });
  writeFileSync(slideSettingsFile(), JSON.stringify({ cover: true, hotkey: "Alt+F1", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 }));
  ensureSlideSettingsFile();
  assert.deepEqual(readSlideSettings(), { cover: true, hotkey: "Alt+F1", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 });
});

void test("a write changes only what it names and keeps the rest", () => {
  writeSlideSettings({ hotkey: "Alt+F2", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 });
  assert.deepEqual(writeSlideSettings({ cover: true }), { cover: true, hotkey: "Alt+F2", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 });
  assert.deepEqual(readSlideSettings(), { cover: true, hotkey: "Alt+F2", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 });
});

void test("a broken file reads as the defaults rather than failing", () => {
  mkdirSync(dirname(slideSettingsFile()), { recursive: true });
  writeFileSync(slideSettingsFile(), "{ not json");
  assert.deepEqual(readSlideSettings(), DEFAULT_SLIDE_SETTINGS);
});

void test("a change to the file reaches the watcher, and stopping the watcher stops it", async () => {
  ensureSlideSettingsFile();
  const seen: unknown[] = [];
  const stop = watchSlideSettings((settings) => {
    seen.push(settings);
  });
  try {
    // watchFile polls once a second; the change is written after the first poll so its time stamp moves.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    writeSlideSettings({ hotkey: "Control+Shift+H", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 });
    const until = Date.now() + 5000;
    while (seen.length === 0 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(seen.at(-1), { cover: false, hotkey: "Control+Shift+H", nextHotkey: "Control+Alt+N", slideMs: 150, fadeMs: 120 });
  } finally {
    stop();
  }
  const count = seen.length;
  writeSlideSettings({ cover: true });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(seen.length, count);
});
