// Saved layouts (M.ORCH-T5124): saving the open CLIs and a grid, and restoring them over what's running. Run only when the
// owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  gridFor,
  LAYOUT_LIMIT,
  layoutFrom,
  layoutName,
  layoutsOf,
  planRestore,
  runningClis,
  withLayout,
  type RunningCli,
  type SavedLayout,
} from "../src/renderer/sidebar/layouts.ts";

const run = (tabId: string, login: string, repo: string, shown = false): RunningCli => ({ tabId, login, repo, shown });

void test("a layout keeps the CLIs whose windows are open, in the grid last arranged with", () => {
  const running = [run("1", "e@x", "MindAttic.SideBar", true), run("2", "j@x", "Docs"), run("3", "a@x", "Prose", true)];
  assert.deepEqual(layoutFrom(running, { cols: 3, rows: 1 }), {
    name: "SideBar, Prose",
    cols: 3,
    rows: 1,
    clis: [
      { login: "e@x", repo: "MindAttic.SideBar" },
      { login: "a@x", repo: "Prose" },
    ],
  });
});

void test("with no window open it keeps every running CLI, and a grid too small for them gives way to one that fits", () => {
  const running = [run("1", "e@x", "A"), run("2", "e@x", "B"), run("3", "e@x", "C"), run("4", "e@x", "D")];
  const layout = layoutFrom(running, { cols: 2, rows: 1 });
  assert.ok(layout);
  assert.equal(layout.clis.length, 4);
  assert.deepEqual([layout.cols, layout.rows], [2, 2]);
  assert.equal(layoutFrom([]), undefined);
});

void test("the grid for n CLIs: one row up to three, two up to eight, three beyond", () => {
  assert.deepEqual(gridFor(1), { cols: 1, rows: 1 });
  assert.deepEqual(gridFor(3), { cols: 3, rows: 1 });
  assert.deepEqual(gridFor(6), { cols: 3, rows: 2 });
  assert.deepEqual(gridFor(18), { cols: 6, rows: 3 });
});

void test("a layout is named after its repos, without the MindAttic prefix, shortened past three", () => {
  assert.equal(layoutName([{ login: "e", repo: "MindAttic.SideBar" }]), "SideBar");
  assert.equal(layoutName(["A", "B", "C", "D", "E"].map((repo) => ({ login: "e", repo }))), "A, B +3 more");
});

const layout: SavedLayout = {
  name: "work",
  cols: 3,
  rows: 1,
  clis: [
    { login: "e@x", repo: "SideBar" },
    { login: "j@x", repo: "Docs" },
    { login: "e@x", repo: "SideBar" },
  ],
};

void test("restoring reuses running CLIs of the same person and repo, open windows first, each once, and starts the rest", () => {
  const plan = planRestore(layout, [run("a", "E@X", "sidebar"), run("b", "e@x", "SideBar", true), run("c", "a@x", "Docs")]);
  assert.deepEqual(plan.tabIds, ["b", undefined, "a"]);
  assert.deepEqual(plan.start, [{ login: "j@x", repo: "Docs" }]);
});

void test("with nothing running, every CLI of the layout is started", () => {
  const plan = planRestore(layout, []);
  assert.deepEqual(plan.tabIds, [undefined, undefined, undefined]);
  assert.equal(plan.start.length, 3);
});

void test("stored layouts read back, malformed ones dropped; saving puts the new one first, replaces a same-named one and keeps the limit", () => {
  assert.deepEqual(layoutsOf(JSON.stringify([layout, { name: 1 }, { ...layout, name: "x", cols: 0 }])), [layout]);
  assert.deepEqual(layoutsOf("not json"), []);
  assert.deepEqual(layoutsOf(null), []);
  const many = Array.from({ length: LAYOUT_LIMIT }, (_, i) => ({ ...layout, name: String(i) }));
  const next = withLayout(many, { ...layout, name: "new" });
  assert.equal(next.length, LAYOUT_LIMIT);
  assert.equal(next[0]?.name, "new");
  assert.equal(withLayout([layout], { ...layout, cols: 2 }).length, 1);
});

void test("running CLIs come from this machine's terminal rows, with the tab's repo and window state", () => {
  const machines = [
    {
      isThis: true,
      logins: [
        {
          email: "e@x",
          clis: [
            { tabId: "t1", title: "SideBar title", kind: "terminal" },
            { tabId: "c1", title: "chat", kind: "chat" },
            { tabId: "t2", title: "Prose", kind: "terminal" },
          ],
        },
      ],
    },
    { isThis: false, logins: [{ email: "p@x", clis: [{ tabId: "p1", title: "Peer", kind: "terminal" }] }] },
  ];
  const tabs = { logins: [{ tabs: [{ id: "t1", repo: "MindAttic.SideBar", windowShown: true }] }] };
  assert.deepEqual(runningClis(machines, tabs), [
    { tabId: "t1", login: "e@x", repo: "MindAttic.SideBar", shown: true },
    { tabId: "t2", login: "e@x", repo: "Prose", shown: false },
  ]);
});

const liteMachines = [
  {
    isThis: true,
    logins: [
      {
        email: "e@x",
        clis: [
          { tabId: "t1", title: "Prose", kind: "terminal" },
          { tabId: "l1", title: "chat", kind: "chat" },
          { tabId: "c1", title: "chat", kind: "chat" },
          { tabId: "l9", title: "chat", kind: "chat" },
        ],
      },
    ],
  },
];

void test("a CliLite chat is listed as open and lite, its repo the working folder's name; other chats are left out", () => {
  const chats = [
    { chatId: "l1", cwd: "D:\\Projects\\MindAttic\\MindAttic.Docs\\", provider: "Lite" },
    { chatId: "c1", cwd: "D:\\Projects\\Other", provider: "Claude" },
  ];
  assert.deepEqual(runningClis(liteMachines, undefined, chats), [
    { tabId: "t1", login: "e@x", repo: "Prose", shown: false },
    { tabId: "l1", login: "e@x", repo: "MindAttic.Docs", lite: true, shown: true },
  ]);
  assert.deepEqual(runningClis(liteMachines, undefined), [{ tabId: "t1", login: "e@x", repo: "Prose", shown: false }]);
});

void test("a layout keeps a CliLite's lite mark, and restoring pairs only like kinds", () => {
  const running: RunningCli[] = [
    { tabId: "term", login: "e@x", repo: "Docs", shown: true },
    { tabId: "lite", login: "e@x", repo: "Docs", lite: true, shown: true },
  ];
  const saved = layoutFrom(running);
  assert.ok(saved);
  assert.deepEqual(saved.clis, [
    { login: "e@x", repo: "Docs" },
    { login: "e@x", repo: "Docs", lite: true },
  ]);
  const plan = planRestore({ name: "n", cols: 2, rows: 1, clis: [{ login: "E@X", repo: "docs", lite: true }, { login: "e@x", repo: "Docs" }] }, running);
  assert.deepEqual(plan.tabIds, ["lite", "term"]);
  assert.deepEqual(plan.start, []);
});

void test("a Lite entry never takes a running terminal, nor a terminal entry a running Lite; the unmatched is started", () => {
  const onlyTerm: RunningCli[] = [{ tabId: "term", login: "e@x", repo: "Docs", shown: true }];
  const lite = { login: "e@x", repo: "Docs", lite: true };
  const planLite = planRestore({ name: "n", cols: 1, rows: 1, clis: [lite] }, onlyTerm);
  assert.deepEqual(planLite.tabIds, [undefined]);
  assert.deepEqual(planLite.start, [lite]);
  const onlyLite: RunningCli[] = [{ tabId: "lite", login: "e@x", repo: "Docs", lite: true, shown: true }];
  const planTerm = planRestore({ name: "n", cols: 1, rows: 1, clis: [{ login: "e@x", repo: "Docs" }] }, onlyLite);
  assert.deepEqual(planTerm.tabIds, [undefined]);
  assert.equal(planTerm.start.length, 1);
});

void test("a stored layout's lite flag must be a boolean", () => {
  const ok = { ...layout, clis: [{ login: "e@x", repo: "Docs", lite: true }] };
  assert.deepEqual(layoutsOf(JSON.stringify([ok, { ...layout, clis: [{ login: "e@x", repo: "Docs", lite: "yes" }] }])), [ok]);
});
