// The sidebar's 2026-12-15 changes in the built app (M.ORCH-T5254). Run only when the owner asks: npm run test:e2e, after
// npx mindattic-electron build.
import type { Page } from "@playwright/test";
import { expect, testWithFakeHost as test } from "@mindattic/electron-testing/playwright";

const erin = "erin@example.com";
const amy = "amy@example.com";

const login = (email: string, name: string, clis: object[]) => ({
  email,
  name,
  signedInThere: true,
  showBars: true,
  canAdd: true,
  addDimmed: false,
  locked: false,
  off: false,
  expanded: true,
  clis,
  statusWord: "",
  said: null,
});

const sidebar = {
  machines: [
    {
      name: "PC1",
      nodeId: "pc1",
      isThis: true,
      online: true,
      logins: [
        login(erin, "Erin", [
          { tabId: "tab-1", title: "MindAttic", status: "idle", kind: "terminal" },
          { tabId: "tab-2", title: "Prose", status: "busy", kind: "terminal" },
        ]),
        login(amy, "Amy", []),
      ],
      problem: null,
      note: null,
      colour: "#4FC3F7",
      expanded: true,
      mirror: null,
    },
  ],
};

const resetIn = (ms: number) => new Date(Date.now() + ms).toISOString();
const card = (email: string, displayName: string, signedIn: boolean) => ({
  email,
  displayName,
  color: null,
  signedIn,
  locked: false,
  off: false,
  fiveHour: { used: 22, resetAt: resetIn(5 * 3_600_000 + 40 * 60_000), bar: 22, band: "low" },
  weekly: { used: 37, resetAt: resetIn(2 * 86_400_000 + 3_600_000), bar: 37, band: "low" },
  billing: null,
  org: null,
});
// Erin is signed out (the broken link); Amy is signed in.
const logins = { logins: [card(erin, "Erin", false), card(amy, "Amy", true)] };

const tab = (id: string, title: string, status: string) => ({
  id,
  kind: "terminal",
  title,
  status,
  color: null,
  order: id,
  node: null,
  provider: null,
  repo: null,
});
const tabs = {
  logins: [{ login: erin, tabs: [tab("tab-1", "MindAttic", "idle"), tab("tab-2", "Prose", "busy")] }],
  pendingMoves: [],
};

const hostStats = {
  drives: [
    { root: "C:\\", freeGb: 102.37, usedPercent: 89 },
    { root: "D:\\", freeGb: 67.54, usedPercent: 96 },
  ],
  ramUsedPercent: 80,
  ramFreeGb: 6.5,
  memory: null,
  allocatePaused: false,
  diskHold: null,
  connectedMembers: [],
  nodes: [],
};

test.use({
  appPath: ".",
  appName: "Orchestrator",
  fakeHostOptions: {
    state: { sidebar, logins, tabs, hostStats },
    methods: { "cmd.tab.rename": () => true, "cmd.cli.focus": () => true, "cmd.sidebar.setExpanded": () => true },
  },
});

const tree = (window: Page) => window.getByRole("tree", { name: "Machines, logins and CLIs" });

test("the top bar has Find, Arrange, the settings cog and the pin, the pin right-most (M.ORCH-T5237, M.ORCH-T5246)", async ({
  window,
}) => {
  const find = window.getByRole("button", { name: "Find a CLI" });
  const arrange = window.getByRole("button", { name: "Pick a grid to arrange CLI windows" });
  const cog = window.getByRole("button", { name: "Settings" });
  const pin = window.getByRole("button", { name: "Pin the sidebar" });
  for (const button of [find, arrange, cog, pin]) await expect(button).toBeVisible();
  const [cogBox, pinBox] = [await cog.boundingBox(), await pin.boundingBox()];
  expect(cogBox && pinBox && pinBox.x > cogBox.x).toBe(true);
  expect(pinBox && Math.abs(pinBox.y - (cogBox?.y ?? 0)) < 2).toBe(true);
  await expect(pin).toHaveAttribute("aria-pressed", "false");
});

test("Find opens its modal (M.ORCH-T5237)", async ({ window }) => {
  await window.getByRole("button", { name: "Find a CLI" }).click();
  await expect(window.getByRole("dialog", { name: "Find a CLI" })).toBeVisible();
});

test("there's no Machines panel header and no Layouts row (M.ORCH-T5249)", async ({ window }) => {
  await expect(tree(window)).toBeVisible();
  await expect(window.locator(".orch-panel__title", { hasText: "Machines" })).toHaveCount(0);
  await expect(window.getByRole("toolbar", { name: "Saved layouts" })).toHaveCount(0);
});

test("a user's row has no avatar (M.ORCH-T5253)", async ({ window }) => {
  await expect(tree(window).getByText("Erin", { exact: true }).first()).toBeVisible();
  await expect(tree(window).locator(".ma-avatar")).toHaveCount(0);
});

test("a signed-out user shows a broken link, a signed-in one doesn't (M.ORCH-T5244)", async ({ window }) => {
  const rows = tree(window);
  await expect(rows.getByRole("img", { name: "Signed out" })).toHaveCount(1);
  // Erin's row in Users (M.ORCH-T5414); her Pacing header is a disabled row.
  const erinRow = window.getByRole("treeitem", { name: /Erin/, disabled: false });
  await expect(erinRow.getByRole("img", { name: "Signed out" })).toBeVisible();
});

test("the countdowns are one unit each (M.ORCH-T5241)", async ({ window }) => {
  // The bars and their countdowns are on Erin's row in Users (M.ORCH-T5415).
  const erinRow = window.getByRole("treeitem", { name: /Erin/, disabled: false });
  await expect(erinRow).toContainText("5h");
  await expect(erinRow).toContainText("2d");
  await expect(erinRow).not.toContainText(/\d+h \d+m/);
});

test("an Add icon is the size of the other row icons (M.ORCH-T5252)", async ({ window }) => {
  const add = tree(window).locator(".orch-sidebar-leaf__add").first();
  await expect(add).toBeVisible();
  const box = await add.boundingBox();
  expect(box?.width).toBe(20);
  expect(box?.height).toBe(20);
});

test("an idle CLI's badge is the zzz icon (M.ORCH-T5248)", async ({ window }) => {
  await expect(tree(window).locator("svg.orch-badge__zzz")).toHaveCount(1);
});

test("Resources is one cluster of bars (M.ORCH-T5242)", async ({ window }) => {
  const cluster = tree(window).locator(".orch-resources__cluster");
  await expect(cluster).toHaveCount(1);
  await expect(cluster).toContainText("C:");
  await expect(cluster).toContainText("RAM");
});

test("this machine's chevron folds it to one line, and unfolds it (M.ORCH-T5251)", async ({ window }) => {
  await expect(tree(window).getByText("Erin", { exact: true }).first()).toBeVisible();
  await window.getByRole("treeitem", { name: /PC1/ }).click();
  await expect(tree(window).getByText("Erin", { exact: true })).toHaveCount(0);
  await expect(tree(window).locator(".orch-resources__cluster")).toHaveCount(0);
  await window.getByRole("treeitem", { name: /PC1/ }).click();
  await expect(tree(window).getByText("Erin", { exact: true }).first()).toBeVisible();
});

test("a click on the tree draws no blue focus box (M.ORCH-T5251)", async ({ window }) => {
  await window.getByRole("treeitem", { name: /Amy/, disabled: false }).click();
  await window.keyboard.press("ArrowDown");
  const outline = await tree(window).evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).toBe("none");
});

test("F2 on a CLI row renames it, and the rename goes to Core (M.ORCH-T5247)", async ({ window, fakeHost }) => {
  await window.getByRole("treeitem", { name: /MindAttic/ }).click();
  await window.keyboard.press("F2");
  const dialog = window.getByRole("dialog", { name: "Rename tab" });
  await expect(dialog).toBeVisible();
  const name = dialog.getByRole("textbox");
  await name.fill("Pin work");
  await dialog.getByRole("button", { name: "Rename" }).click();
  const call = await fakeHost.calls.waitFor("cmd.tab.rename");
  expect(call.params).toEqual({ tabId: "tab-1", title: "Pin work" });
});

test("the settings panel keeps 5px off its right side (M.ORCH-T5245)", async ({ window }) => {
  await window.getByRole("button", { name: "Settings" }).click();
  const body = window.locator(".orch-settings-cog__body");
  await expect(body).toBeVisible();
  expect(await body.evaluate((el) => getComputedStyle(el).paddingRight)).toBe("5px");
});

test("tooltips have rounded corners (M.ORCH-T5236)", async ({ window }) => {
  await window.getByRole("button", { name: "Settings" }).hover();
  const tip = window.locator(".orch-title-tip, .ma-tooltip").first();
  await expect(tip).toBeVisible();
  expect(await tip.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThan(0);
});
