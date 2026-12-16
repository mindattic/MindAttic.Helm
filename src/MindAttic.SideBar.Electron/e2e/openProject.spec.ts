// Open Project opens the ticked repos on a login through cmd.project.open (M.ORCH-T3742, M.ORCH-T4053). Run only when the owner asks:
// npm run test:e2e, after npx mindattic-electron build.
import type { Page } from "@playwright/test";
import { expect, testWithFakeHost as test } from "@mindattic/electron-testing/playwright";

const window5 = { used: 10, resetAt: null, bar: 10, band: "low" };
const logins = {
  logins: [
    {
      email: "ryan@example.com",
      displayName: "Ryan",
      color: null,
      signedIn: true,
      locked: false,
      off: false,
      fiveHour: window5,
      weekly: window5,
      billing: null,
      org: null,
    },
  ],
};
const project = (name: string) => ({ name, path: `D:/Projects/MindAttic/${name}`, notCloned: false });
const projects = {
  projects: [project("MindAttic.Orchestrator"), project("MindAttic.Tickets"), project("GTFO.EZ")],
  loaded: true,
  emptyReason: null,
};

test.use({
  appPath: ".",
  appName: "Orchestrator",
  fakeHostOptions: {
    state: { logins, projects },
    methods: {
      "cmd.project.open": () => true,
      "cmd.projects.refresh": () => true,
      // New Repo: null is made; a string is why not (M.ORCH-T5239).
      "cmd.project.create": (params: unknown) =>
        (params as { name?: string }).name === "taken" ? "That repo already exists." : null,
    },
  },
});

const openDialog = async (window: Page) => {
  await window
    .getByRole("menubar", { name: "Application menu" })
    .getByRole("menuitem", { name: "Projects", exact: true })
    .click();
  await window.getByRole("menuitem", { name: "Open Project…", exact: true }).click();
  return window.getByRole("dialog", { name: "Open Project" });
};

test("Open Project lists the repos and filters them by name", async ({ window }) => {
  const dialog = await openDialog(window);
  const tree = dialog.getByRole("tree", { name: "Projects" });
  await expect(tree.getByRole("treeitem", { name: /EZ/ })).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /General Prompt/ })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Filter" }).fill("tick");
  await expect(tree.getByRole("treeitem", { name: /Tickets/ })).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /EZ/ })).toHaveCount(0);
});

test("Open Project reads the roster again as it opens, and has no Refresh or Cancel (M.ORCH-T5263)", async ({
  window,
  fakeHost,
}) => {
  const dialog = await openDialog(window);
  await fakeHost.calls.waitFor("cmd.projects.refresh");
  await expect(dialog.getByRole("button", { name: "Refresh" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Cancel" })).toHaveCount(0);
});

test("Add opens every ticked repo on the login", async ({ window, fakeHost }) => {
  const dialog = await openDialog(window);
  await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();
  await dialog
    .getByRole("tree", { name: "Projects" })
    .getByRole("treeitem", { name: /EZ/ })
    .getByRole("checkbox")
    .check();
  await dialog.getByRole("button", { name: "Add" }).click();
  const call = await fakeHost.calls.waitFor("cmd.project.open");
  expect(call.params).toEqual({ login: "ryan@example.com", repo: "GTFO.EZ", kind: "Claude" });
  await expect(dialog).toBeHidden();
});

test("New Repo asks only for a name, makes it through cmd.project.create and closes (M.ORCH-T5239)", async ({
  window,
  fakeHost,
}) => {
  const dialog = await openDialog(window);
  await expect(dialog.getByRole("textbox", { name: "New repo name" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "New Repo" }).click();
  const name = dialog.getByRole("textbox", { name: "New repo name" });
  await expect(name).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Create" })).toBeDisabled();
  await name.fill("Fresh.Repo");
  await dialog.getByRole("button", { name: "Create" }).click();
  const call = await fakeHost.calls.waitFor("cmd.project.create");
  expect(call.params).toMatchObject({ login: "ryan@example.com", name: "Fresh.Repo" });
  await expect(dialog).toBeHidden();
});

test("New Repo that the host refuses stays open and says why (M.ORCH-T5239)", async ({ window }) => {
  const dialog = await openDialog(window);
  await dialog.getByRole("button", { name: "New Repo" }).click();
  await dialog.getByRole("textbox", { name: "New repo name" }).fill("taken");
  await dialog.getByRole("button", { name: "Create" }).click();
  await expect(dialog.getByTestId("open-project-problem")).toHaveText("That repo already exists.");
  await expect(dialog).toBeVisible();
});
