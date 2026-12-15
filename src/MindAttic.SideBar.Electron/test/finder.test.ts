// The slide-in sidebar's Find (M.ORCH-T5121): waiting CLIs with nothing typed, matches by title or person when typed.
// Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FIND_LIMIT,
  findableClis,
  findClis,
  findWordMatches,
  findHeading,
  finderKeyAction,
  machinesSettled,
  waitingCountOf,
  waitingNotices,
  newlyWaiting,
  snapshotOf,
  waitingNotice,
  type FoundCli,
} from "../src/renderer/sidebar/finder.ts";
import type { SidebarMachine } from "../src/renderer/sidebar/sidebarNodes.ts";

const found = (tabId: string, title: string, person: string, status: string | null = "idle"): FoundCli => ({
  tabId,
  title,
  person,
  status,
  asking: null,
});

const clis = [
  found("1", "MindAttic.SideBar", "Erin", "busy"),
  found("2", "MindAttic.Docs", "Jordan", "asking"),
  found("3", "Prose", "Amy"),
  found("4", "MindAttic.Tickets", "Amy", "asking"),
];

void test("with nothing typed it lists only the CLIs waiting on you", () => {
  assert.deepEqual(
    findClis(clis, "").map((c) => c.tabId),
    ["2", "4"],
  );
  assert.deepEqual(
    findClis(clis, "   ").map((c) => c.tabId),
    ["2", "4"],
  );
});

void test("typing matches the title or the person, any case, every word, waiting ones first", () => {
  assert.deepEqual(
    findClis(clis, "mindattic").map((c) => c.tabId),
    ["2", "4", "1"],
  );
  assert.deepEqual(
    findClis(clis, "AMY").map((c) => c.tabId),
    ["4", "3"],
  );
  assert.deepEqual(
    findClis(clis, "amy prose").map((c) => c.tabId),
    ["3"],
  );
  assert.deepEqual(findClis(clis, "nothing-like-it"), []);
});

void test("it lists at most one per number key", () => {
  const many = Array.from({ length: 20 }, (_, i) => found(String(i), `Repo${String(i)}`, "Erin"));
  assert.equal(findClis(many, "repo").length, FIND_LIMIT);
});

void test("the heading says how many wait on you or how many match", () => {
  assert.equal(findHeading("", findClis(clis, ""), clis), "2 waiting on you");
  assert.equal(findHeading("", [], [found("1", "A", "B")]), "Nothing is waiting on you");
  assert.equal(findHeading("prose", findClis(clis, "prose"), clis), "1 match");
  assert.equal(findHeading("mindattic", findClis(clis, "mindattic"), clis), "3 matches");
  assert.equal(findHeading("zzz", [], clis), "No CLI matches");
});

void test("only this machine's terminal CLIs are findable, with the person's name or email and what a waiting one asks", () => {
  const login = (email: string, name: string, list: SidebarMachine["logins"][number]["clis"]) =>
    ({ email, name, clis: list }) as unknown as SidebarMachine["logins"][number];
  const machines = [
    {
      isThis: true,
      logins: [
        login("erin@example.com", "Erin", [
          { tabId: "t1", title: "SideBar", status: "asking", kind: "terminal", askingText: "Proceed?" },
          { tabId: "c1", title: "A chat", status: "idle", kind: "chat" },
        ]),
        login("jr@example.com", " ", [
          { tabId: "t2", title: "Docs", status: "busy", kind: "terminal", askingText: "stale" },
        ]),
      ],
    },
    {
      isThis: false,
      logins: [login("x@example.com", "X", [{ tabId: "p1", title: "Peer", status: "idle", kind: "terminal" }])],
    },
  ] as unknown as SidebarMachine[];
  assert.deepEqual(findableClis(machines), [
    { tabId: "t1", title: "SideBar", person: "Erin", status: "asking", asking: "Proceed?" },
    { tabId: "t2", title: "Docs", person: "jr", status: "busy", asking: null },
  ]);
  assert.deepEqual(findableClis(undefined), []);
});

void test("a notification goes out only for a CLI that has just started waiting, never for everything at start (M.ORCH-T5123)", () => {
  const before = snapshotOf([
    found("1", "A", "Erin", "busy"),
    found("2", "B", "Jordan", "asking"),
    found("3", "C", "Amy", "idle"),
  ]);
  const now = [
    found("1", "A", "Erin", "asking"),
    found("2", "B", "Jordan", "asking"),
    found("3", "C", "Amy", "busy"),
    found("4", "D", "Amy", "asking"),
  ];
  assert.deepEqual(
    newlyWaiting(before, now).map((c) => c.tabId),
    ["1", "4"],
  );
  assert.deepEqual(newlyWaiting(undefined, now), []);
  assert.deepEqual(newlyWaiting(snapshotOf(now), now), []);
});

void test("a waiting notification names the CLI, its person and what it asks", () => {
  assert.deepEqual(
    waitingNotice({ ...found("1", "MindAttic.Docs", "Jordan", "asking"), asking: " Run the migration? " }),
    {
      title: "MindAttic.Docs is waiting on you",
      body: "Jordan: Run the migration?",
    },
  );
  assert.equal(waitingNotice(found("1", "Prose", "Amy", "asking")).body, "Amy: it's asking something.");
});

void test("the arrows move the highlight round the list, and do nothing harmful when it's empty", () => {
  assert.deepEqual(finderKeyAction("ArrowDown", false, "", 0, 3), { kind: "move", to: 1 });
  assert.deepEqual(finderKeyAction("ArrowDown", false, "", 2, 3), { kind: "move", to: 0 });
  assert.deepEqual(finderKeyAction("ArrowUp", false, "x", 0, 3), { kind: "move", to: 2 });
  assert.deepEqual(finderKeyAction("ArrowUp", false, "", 0, 0), { kind: "move", to: 0 });
});

void test("Enter brings the highlighted CLI forward, Shift+Enter puts it in focus mode, and with nothing listed neither does anything", () => {
  assert.deepEqual(finderKeyAction("Enter", false, "sidebar", 1, 3), { kind: "bring", index: 1 });
  assert.deepEqual(finderKeyAction("Enter", true, "sidebar", 1, 3), { kind: "solo", index: 1 });
  // A highlight left past a list that shrank lands on its last row.
  assert.deepEqual(finderKeyAction("Enter", false, "sidebar", 5, 2), { kind: "bring", index: 1 });
  assert.equal(finderKeyAction("Enter", false, "sidebar", 0, 0), undefined);
});

void test("with nothing typed 1-9 bring that place's CLI; once something is typed they are just typing", () => {
  assert.deepEqual(finderKeyAction("1", false, "", 0, 3), { kind: "bring", index: 0 });
  assert.deepEqual(finderKeyAction("3", false, "", 0, 3), { kind: "bring", index: 2 });
  assert.equal(finderKeyAction("4", false, "", 0, 3), undefined);
  assert.equal(finderKeyAction("0", false, "", 0, 3), undefined);
  assert.equal(finderKeyAction("1", false, "mind", 0, 3), undefined);
  assert.equal(finderKeyAction("a", false, "", 0, 3), undefined);
});

void test("typing also matches a CLI's ticket and what it's doing; pinned ones list after the waiting ones (M.ORCH-T5130)", () => {
  const clis = [
    { tabId: "a", title: "SideBar", person: "amy", status: "idle", asking: null },
    { tabId: "b", title: "Docs", person: "jordan", status: "idle", asking: null },
    { tabId: "c", title: "Prose", person: "erin", status: "asking", asking: "ok?" },
  ];
  const extras = {
    ticketOf: (tabId: string) => (tabId === "b" ? "M.ORCH-T5130" : undefined),
    doingOf: (tabId: string) => (tabId === "a" ? "editing CliWindows.cs" : undefined),
    pinned: new Set(["b"]),
  };
  assert.deepEqual(
    findClis(clis, "t5130", extras).map((cli) => cli.tabId),
    ["b"],
  );
  assert.deepEqual(
    findClis(clis, "cliwindows", extras).map((cli) => cli.tabId),
    ["a"],
  );
  // Waiting first, then pinned, then the rest.
  assert.deepEqual(
    findClis(clis, "o", { pinned: new Set(["b"]) }).map((cli) => cli.tabId),
    ["c", "b"],
  );
});

void test("Ctrl+Y and Ctrl+N answer the highlighted CLI, and Tab moves into the tree (M.ORCH-T5130)", () => {
  assert.deepEqual(finderKeyAction("y", false, "", 1, 3, { ctrl: true }), { kind: "answer", index: 1, yes: true });
  assert.deepEqual(finderKeyAction("N", true, "", 5, 3, { ctrl: true }), { kind: "answer", index: 2, yes: false });
  assert.equal(finderKeyAction("y", false, "", 0, 0, { ctrl: true }), undefined);
  // Without Ctrl, y is typing.
  assert.equal(finderKeyAction("y", false, "", 0, 3), undefined);
  assert.deepEqual(finderKeyAction("Tab", false, "", 0, 3), { kind: "toTree" });
  assert.equal(finderKeyAction("Tab", true, "", 0, 3), undefined);
});

void test("one CLI starting to wait gets its own notification; several at once get one together (M.ORCH-T5130)", () => {
  const cli = (tabId: string, title: string) => ({ tabId, title, person: "amy", status: "asking", asking: "ok?" });
  assert.deepEqual(waitingNotices([]), []);
  const [one] = waitingNotices([cli("a", "SideBar")]);
  assert.ok(one);
  assert.equal(one.title, "SideBar is waiting on you");
  assert.equal(one.tabId, "a");
  assert.equal(one.tag, "orch-waiting-a");
  const many = waitingNotices([cli("a", "SideBar"), cli("b", "Docs")]);
  assert.equal(many.length, 1);
  const [together] = many;
  assert.ok(together);
  assert.equal(together.title, "2 CLIs are waiting on you");
  assert.equal(together.body, "SideBar (amy), Docs (amy)");
  assert.equal(together.tabId, "a");
  const [lots] = waitingNotices(["a", "b", "c", "d", "e"].map((id) => cli(id, id.toUpperCase())));
  assert.equal(lots?.body, "A (amy), B (amy), C (amy) and 2 more");
});

void test("the person and machine rows count only the CLIs asking (M.ORCH-T5130)", () => {
  assert.equal(waitingCountOf([{ status: "asking" }, { status: "busy" }, { status: "asking" }, { status: null }]), 2);
  assert.equal(waitingCountOf([]), 0);
});

void test("the waiting counts leave out chat CLIs and snoozed ones, the same way everywhere (review fix)", () => {
  const clis = [
    { status: "asking", tabId: "a" },
    { status: "asking", tabId: "b", kind: "chat" },
    { status: "asking", tabId: "c" },
  ];
  assert.equal(waitingCountOf(clis), 2);
  assert.equal(waitingCountOf(clis, new Set(["c"])), 1);
});

void test("only a whole list with every machine online and untroubled lets a missing CLI count as gone (review fix)", () => {
  assert.equal(machinesSettled(undefined), false);
  assert.equal(machinesSettled([]), false);
  assert.equal(machinesSettled([{ online: true, problem: null }]), true);
  assert.equal(
    machinesSettled([
      { online: true, problem: null },
      { online: false, problem: null },
    ]),
    false,
  );
  assert.equal(machinesSettled([{ online: true, problem: "no reply" }]), false);
});

void test("each batch of waiting CLIs is its own notification, tagged by who is in it (review fix)", () => {
  const cli = (tabId: string) => ({ tabId, title: tabId, person: "amy", status: "asking", asking: null });
  const [first] = waitingNotices([cli("b"), cli("a")]);
  const [second] = waitingNotices([cli("c"), cli("d")]);
  assert.ok(first && second);
  assert.equal(first.tag, "orch-waiting-many-a,b");
  assert.notEqual(first.tag, second.tag);
});

void test("Find filters by state with is: and by person with @, alongside plain words (M.ORCH-T5130)", () => {
  const cli = (tabId: string, title: string, person: string, status: string) => ({
    tabId,
    title,
    person,
    status,
    asking: null,
  });
  const all = [
    cli("1", "SideBar", "Amy", "idle"),
    cli("2", "Docs", "Amy", "busy"),
    cli("3", "SideBar", "Bo", "asking"),
    cli("4", "Tickets", "Bo", "idle"),
  ];
  const ids = (query: string, pinned: string[] = []) =>
    findClis(all, query, { pinned: new Set(pinned) }).map((each) => each.tabId);
  assert.deepEqual(ids("is:idle"), ["1", "4"]);
  assert.deepEqual(ids("is:busy"), ["2"]);
  assert.deepEqual(ids("is:waiting"), ["3"]);
  assert.deepEqual(ids("@amy"), ["1", "2"]);
  assert.deepEqual(ids("@bo is:idle"), ["4"]);
  assert.deepEqual(ids("sidebar is:idle"), ["1"]);
  assert.deepEqual(ids("is:pinned", ["2"]), ["2"]);
  // A typo'd state matches nothing rather than everything.
  assert.deepEqual(ids("is:sleepy"), []);
  assert.equal(findWordMatches("@", all[0] ?? cli("x", "", "", ""), "@", new Set()), true);
});
