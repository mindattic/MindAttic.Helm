// The sidebar's 2026-12-15 changes (M.ORCH-T5254): the login row's one-unit countdown (M.ORCH-T5241), the always-offered
// Login (M.ORCH-T5244), the pin's setting (M.ORCH-T5246), this machine's fold (M.ORCH-T5251) and the clustered Resources
// (M.ORCH-T5242). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { apiKeyEmail } from "../src/renderer/dialogs/newCli.ts";
import { shortCountdown } from "../src/renderer/sidebar/loginCards.ts";
import { loginMenuItems } from "../src/renderer/sidebar/LoginMenu.tsx";
import {
  BARS_PER_RESOURCE_ROW,
  expandedKeysOf,
  sidebarKeys,
  sidebarNodes,
  type SidebarMachine,
  type SidebarSlice,
} from "../src/renderer/sidebar/sidebarNodes.ts";
import { DEFAULT_SLIDE_SETTINGS, slideSettingsChange, slideSettingsOf } from "../src/shared/slide.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const inMinutes = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();

void test("the login row's countdown is one unit, rounded down (M.ORCH-T5241)", () => {
  assert.equal(shortCountdown(inMinutes(6 * 60 + 6), NOW), "6h");
  assert.equal(shortCountdown(inMinutes(2 * 1440 + 300), NOW), "2d");
  assert.equal(shortCountdown(inMinutes(59), NOW), "59m");
  assert.equal(shortCountdown(inMinutes(-5), NOW), "0m");
  assert.equal(shortCountdown(null, NOW), undefined);
  assert.equal(shortCountdown("not a time", NOW), undefined);
});

const noop = () => undefined;
const loginItem = (email: string, signedIn: boolean, signIn: (email: string) => void = noop) =>
  loginMenuItems(email, { signedIn, locked: false }, noop, undefined, undefined, undefined, {
    signIn,
    signInAll: noop,
  }).find((item) => "id" in item && item.id === "login.signIn");

void test("Login is offered whether the login is signed in or not, and signs that login in (M.ORCH-T5244)", () => {
  const out = loginItem("erin@example.com", false);
  const signedIn = loginItem("erin@example.com", true);
  assert.ok(out && "label" in out);
  assert.equal(out.label, "Login");
  assert.ok(signedIn && "label" in signedIn);
  assert.equal(signedIn.label, "Login");
  const asked: string[] = [];
  const item = loginItem("erin@example.com", true, (email) => asked.push(email));
  assert.ok(item && "onSelect" in item && item.onSelect);
  item.onSelect();
  assert.deepEqual(asked, ["erin@example.com"]);
});

void test("the API key has no Login: it isn't a Claude sign-in (M.ORCH-T5244)", () => {
  assert.equal(loginItem(apiKeyEmail, false), undefined);
});

void test("the pin is off unless slide.json says true (M.ORCH-T5246)", () => {
  assert.equal(slideSettingsOf({}).pinned, undefined);
  assert.equal(slideSettingsOf({ pinned: "yes" }).pinned, undefined);
  assert.equal(slideSettingsOf({ pinned: false }).pinned, undefined);
  assert.equal(slideSettingsOf({ pinned: true }).pinned, true);
  assert.equal(DEFAULT_SLIDE_SETTINGS.pinned, undefined);
});

void test("pinning and unpinning are changes; a wrongly typed pin is left out (M.ORCH-T5246)", () => {
  assert.deepEqual(slideSettingsChange(DEFAULT_SLIDE_SETTINGS, { pinned: true }), { pinned: true });
  assert.deepEqual(slideSettingsChange({ ...DEFAULT_SLIDE_SETTINGS, pinned: true }, { pinned: false }), {
    pinned: false,
  });
  assert.deepEqual(slideSettingsChange(DEFAULT_SLIDE_SETTINGS, { pinned: 1 }), {});
});

const machine = (nodeId: string, isThis: boolean, expanded: boolean): SidebarMachine => ({
  name: nodeId,
  nodeId,
  isThis,
  online: true,
  logins: [],
  problem: null,
  note: null,
  colour: null,
  expanded,
  mirror: null,
});

void test("this machine starts open, and its chevron can fold it (M.ORCH-T5251)", () => {
  const here = machine("pc1", true, false);
  const slice: SidebarSlice = { machines: [here] };
  assert.ok(expandedKeysOf(slice).has(sidebarKeys.machine(here)));
  assert.ok(!expandedKeysOf(slice, new Set(), true).has(sidebarKeys.machine(here)));
});

void test("another machine's fold is the mesh's, whatever this machine's is (M.ORCH-T5251)", () => {
  const peer = machine("pc2", false, true);
  const closedPeer = machine("pc3", false, false);
  const slice: SidebarSlice = { machines: [peer, closedPeer] };
  const keys = expandedKeysOf(slice, new Set(), true);
  assert.ok(keys.has(sidebarKeys.machine(peer)));
  assert.ok(!keys.has(sidebarKeys.machine(closedPeer)));
});

const stats = (drives: number) =>
  ({
    drives: Array.from({ length: drives }, (_, i) => ({
      root: `${String.fromCharCode(67 + i)}:\\`,
      freeGb: 100,
      usedPercent: 50,
    })),
    ramFreeGb: 8,
    ramUsedPercent: 60,
    nodes: [],
  }) as unknown as Parameters<typeof sidebarNodes>[4];

void test("Resources draws every bar in its first row, with empty rows after it holding the block's room (M.ORCH-T5242)", () => {
  const here = machine("pc1", true, true);
  const [node] = sidebarNodes({ machines: [here] }, undefined, undefined, undefined, stats(4));
  assert.ok(node);
  // In this machine's Resources pane (M.ORCH-T5414).
  const pane = (node.children ?? []).find((n) => n.data?.kind === "pane" && n.data.pane === "resources");
  const rows = (pane?.children ?? []).filter((n) => n.data?.kind === "resource");
  // Four drives and RAM: five bars, in ceil(5 / 2) rows.
  assert.equal(rows.length, Math.ceil(5 / BARS_PER_RESOURCE_ROW));
  const [first, ...rest] = rows;
  assert.ok(first?.data?.kind === "resource");
  assert.equal(first.data.bars.length, 5);
  assert.ok(rest.every((row) => row.data?.kind === "resource" && row.data.bars.length === 0));
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
});
