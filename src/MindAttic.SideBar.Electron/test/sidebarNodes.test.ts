// The sidebar tree built from the sidebar slice (M.ORCH-T3722). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHART_ROWS,
  elbowOf,
  expandedKeysOf,
  expansionChanges,
  peerCliParams,
  peerTabId,
  repoGroupKeys,
  rowOfKey,
  sidebarKeys,
  sidebarNodes,
  tabIdOfKey,
  type SidebarLogin,
  type SidebarMachine,
  type SidebarNode,
  type SidebarSlice,
  loginsShown,
} from "../src/renderer/sidebar/sidebarNodes.ts";

/** Other machines' sections are shuttered unless asked for (M.ORCH-T5117); the tests of them ask. */
const withPeers = { peers: true } as const;

const login = (email: string, over: Partial<SidebarLogin> = {}): SidebarLogin => ({
  email,
  name: email.split("@")[0] ?? email,
  signedInThere: true,
  showBars: true,
  canAdd: true,
  addDimmed: false,
  locked: false,
  off: false,
  expanded: true,
  clis: [],
  statusWord: "",
  said: null,
  ...over,
});

const machine = (nodeId: string, logins: SidebarLogin[], over: Partial<SidebarMachine> = {}): SidebarMachine => ({
  name: nodeId.toUpperCase(),
  nodeId,
  isThis: true,
  online: true,
  logins,
  problem: null,
  note: null,
  colour: null,
  expanded: true,
  mirror: null,
  ...over,
});

const cli = (tabId: string, status: SidebarLogin["clis"][number]["status"] = "idle") => ({
  tabId,
  title: tabId,
  status,
  kind: "terminal" as const,
});

const slice: SidebarSlice = {
  machines: [
    machine("pc1", [
      login("a@example.com", { clis: [cli("t1", "busy"), cli("t2", "asking")] }),
      login("b@example.com"),
      login("c@example.com", { canAdd: false, addDimmed: true, locked: true, statusWord: "Locked" }),
    ]),
    machine("pc2", [login("a@example.com", { clis: [cli("r1")], expanded: false })], {
      isThis: false,
      expanded: false,
    }),
  ],
};

const agents = {
  logins: [
    {
      login: "A@example.com",
      agents: [
        {
          id: "agt-1",
          role: "reviewer",
          state: "idle",
          unit: "",
          heartbeat: "",
          isRunning: false,
          line: "idle",
          tip: "",
          key: "k",
        },
      ],
    },
  ],
};

const childAt = (node: SidebarNode | undefined, index: number): SidebarNode | undefined => node?.children?.at(index);
/** A login's children; its cutoff chart rows (M.ORCH-T5396) and controls line (M.ORCH-T5406) are its lead rows, not among them. */
const belowChart = (node: SidebarNode | undefined) => node?.children ?? [];
const kindsOf = (node: SidebarNode | undefined) => node && belowChart(node).map((child) => child.data?.kind);
const spineOf = (node: SidebarNode) => belowChart(node).filter((child) => child.data?.kind !== "agents");
const elbows = (node: SidebarNode) =>
  spineOf(node).map((child) => (child.data && "elbow" in child.data ? child.data.elbow : undefined));

void test("only the last spine child is the L elbow", () => {
  assert.equal(elbowOf(0, 1), "last");
  assert.equal(elbowOf(0, 3), "tee");
  assert.equal(elbowOf(2, 3), "last");
});

void test("every login's last child is + Add with the L elbow, every other a tee; Agents sit off the spine", () => {
  const nodes = sidebarNodes(slice, agents);
  for (const machineNode of nodes) {
    for (const loginNode of machineNode.children ?? []) {
      const spine = spineOf(loginNode);
      assert.equal(spine.at(-1)?.data?.kind, "add", loginNode.key);
      const marks = elbows(loginNode);
      assert.deepEqual(marks, [...marks.slice(0, -1).map(() => "tee"), "last"], loginNode.key);
    }
  }
  const first = childAt(nodes.at(0), 0);
  assert.deepEqual(kindsOf(first), ["cli", "cli", "add", "agents"]);
  const agentsNode = childAt(first, -1);
  assert.equal(agentsNode?.data?.kind === "agents" ? agentsNode.data.elbow : undefined, "none");
});

void test("each login leads with its cutoff chart rows then its controls line, shown open or closed, with no chevron of its own; the API key has no chart (M.ORCH-T5396, M.ORCH-T5406)", () => {
  const first = childAt(sidebarNodes(slice, agents).at(0), 0);
  const of = first?.data?.kind === "login" ? first.data : undefined;
  const lead = first?.lead ?? [];
  assert.equal(first?.chevron, false);
  assert.ok(!(kindsOf(first) ?? []).some((kind) => kind === "chart" || kind === "controls"));
  assert.deepEqual(
    lead.map((child) => child.data),
    [
      ...Array.from({ length: CHART_ROWS }, (_, i) => ({ kind: "chart", login: of?.login, first: i === 0, elbow: "pass" })),
      { kind: "controls", machine: of?.machine, login: of?.login, elbow: "pass" },
    ],
  );
  assert.ok(lead.every((child) => child.disabled));
  const closed: SidebarSlice = { machines: [machine("pc9", [login("c@example.com", { expanded: false })])] };
  assert.ok((childAt(sidebarNodes(closed).at(0), 0)?.lead ?? []).every((child) => child.data && "elbow" in child.data && child.data.elbow === "none"));
  const key: SidebarSlice = { machines: [machine("pc9", [login("api-key@mindattic.vault")])] };
  assert.deepEqual(
    (childAt(sidebarNodes(key).at(0), 0)?.lead ?? []).map((child) => child.data?.kind),
    ["controls"],
  );
});

void test("no login shows a General Prompt stand-in any more, only + Add (M.ORCH-T5135)", () => {
  const pc1 = sidebarNodes(slice).at(0);
  assert.deepEqual(kindsOf(childAt(pc1, 1)), ["add"]);
  assert.deepEqual(kindsOf(childAt(pc1, 2)), ["add"]);
});

void test("+ Add is disabled when the login can't add", () => {
  const pc1 = sidebarNodes(slice).at(0);
  const addOf = (index: number) => childAt(pc1, index)?.children?.find((child) => child.data?.kind === "add");
  assert.equal(addOf(0)?.disabled, false);
  assert.equal(addOf(2)?.disabled, true);
  const row = addOf(2)?.data;
  assert.equal(row?.kind === "add" ? row.login.addDimmed : undefined, true);
});

void test("only this machine's logins carry their agents", () => {
  const nodes = sidebarNodes(slice, agents, undefined, undefined, undefined, withPeers);
  assert.ok(!kindsOf(childAt(nodes.at(1), 0))?.includes("agents"));
});

void test("expansion comes from the slice and a chevron becomes cmd.sidebar.setExpanded calls", () => {
  const [pc1, pc2] = slice.machines as [SidebarMachine, SidebarMachine];
  const open = expandedKeysOf(slice);
  assert.ok(open.has(sidebarKeys.machine(pc1)));
  assert.ok(!open.has(sidebarKeys.machine(pc2)));
  assert.deepEqual(expansionChanges(slice, open), []);

  const next = new Set(open);
  const someone = pc1.logins.at(0);
  assert.ok(someone);
  next.delete(sidebarKeys.login(pc1, someone));
  next.add(sidebarKeys.machine(pc2));
  assert.deepEqual(expansionChanges(slice, next), [
    { machine: "pc1", login: "a@example.com", expanded: false },
    { machine: "pc2", expanded: true },
  ]);
});

void test("a CLI key carries its tab id", () => {
  const [pc1] = slice.machines as [SidebarMachine];
  assert.equal(tabIdOfKey(sidebarKeys.cli(pc1, cli("t|1"))), "t|1");
  assert.equal(tabIdOfKey(sidebarKeys.machine(pc1)), undefined);
});

// Other nodes' sections (M.ORCH-T3724), over a two-node fixture: this PC and pc2 with a locked and a signed-out login.
const twoNodes: SidebarSlice = {
  machines: [
    machine("pc1", [login("a@example.com", { clis: [cli("t1", "busy")] })]),
    machine(
      "pc2",
      [
        login("a@example.com", { clis: [cli("pc2/s1", "asking"), cli("pc2/s2")] }),
        login("l@example.com", { canAdd: false, addDimmed: true, locked: true, statusWord: "Locked on PC2" }),
        login("o@example.com", {
          signedInThere: false,
          showBars: false,
          canAdd: false,
          addDimmed: true,
          off: true,
          statusWord: "Signed out",
        }),
      ],
      { isThis: false, colour: "#336699" },
    ),
  ],
};

void test("other machines are left out unless peers are asked for, and this machine always opens", () => {
  assert.deepEqual(
    sidebarNodes(twoNodes).map((n) => n.label),
    ["PC1"],
  );
  assert.deepEqual(
    sidebarNodes(twoNodes, undefined, undefined, undefined, undefined, withPeers).map((n) => n.label),
    ["PC1", "PC2"],
  );
  const [here] = twoNodes.machines;
  assert.ok(here);
  assert.ok(expandedKeysOf({ machines: [{ ...here, expanded: false }] }).has(sidebarKeys.machine(here)));
});

void test("another node is its own section with its logins, their CLIs and + Add last", () => {
  const peer = sidebarNodes(twoNodes, undefined, undefined, undefined, undefined, withPeers)[1];
  assert.ok(peer);
  assert.equal(peer.label, "PC2");
  const logins = peer.children ?? [];
  assert.deepEqual(
    logins.map((n) => n.label),
    ["a", "l", "o"],
  );
  assert.deepEqual(
    belowChart(logins[0]).map((n) => n.label),
    ["pc2/s1", "pc2/s2", "Add"],
  );
});

void test("another node's + Add is disabled while that login is locked or signed out there, and no General Prompt stands in", () => {
  const peer = sidebarNodes(twoNodes, undefined, undefined, undefined, undefined, withPeers)[1];
  assert.ok(peer);
  const [, locked, off] = peer.children ?? [];
  assert.ok(locked && off);
  assert.deepEqual(
    belowChart(locked).map((n) => [n.label, n.disabled]),
    [["Add", true]],
  );
  assert.deepEqual(
    belowChart(off).map((n) => [n.label, n.disabled]),
    [["Add", true]],
  );
  const row = locked.data;
  assert.ok(row?.kind === "login" && row.login.locked && !row.login.off);
  const offRow = off.data;
  assert.ok(offRow?.kind === "login" && offRow.login.off && !offRow.login.showBars);
});

void test("a key finds its row, and a peer CLI's key is not this machine's", () => {
  const nodes = sidebarNodes(twoNodes, undefined, undefined, undefined, undefined, withPeers);
  const [here, peer] = twoNodes.machines;
  assert.ok(here && peer);
  const own = rowOfKey(nodes, sidebarKeys.cli(here, cli("t1")));
  assert.ok(own?.kind === "cli" && own.machine.isThis);
  const remote = rowOfKey(nodes, sidebarKeys.cli(peer, cli("pc2/s1")));
  assert.ok(remote?.kind === "cli" && !remote.machine.isThis);
  const add = rowOfKey(nodes, sidebarKeys.add(peer, login("a@example.com")));
  assert.ok(add?.kind === "add" && add.machine.nodeId === "pc2");
  assert.equal(rowOfKey(nodes, "c|nowhere|x"), undefined);
});

void test("a peer's Stop and open name its gateway and session", () => {
  const peer = twoNodes.machines[1];
  assert.ok(peer);
  assert.deepEqual(peerCliParams(peer, cli("pc2/s1")), { gateway: "pc2", sessionId: "s1" });
  assert.deepEqual(peerCliParams(peer, cli("bare")), { gateway: "pc2", sessionId: "bare" });
  assert.equal(peerTabId(peer, cli("pc2/s1")), "pc2/s1");
  assert.equal(peerTabId(peer, cli("bare")), "pc2/bare");
});

// Resources (M.ORCH-T5117): inside this machine's listing, after its logins, a heading then one bar per drive and RAM.
const statsHere = {
  drives: [{ root: "C:\\", freeGb: 120, usedPercent: 60 }],
  ramFreeGb: 9.4,
  ramUsedPercent: 70,
  nodes: [],
} as unknown as Parameters<typeof sidebarNodes>[4];

void test("this machine's listing ends with Resources: its heading, then one block of a bar for each drive and RAM", () => {
  const [here] = sidebarNodes(twoNodes, undefined, undefined, undefined, statsHere);
  assert.ok(here);
  const kinds = (here.children ?? []).map((n) => n.data?.kind);
  // Two bars fit one row since they're clustered (M.ORCH-T5242); no capacity lines follow them (M.ORCH-T5388).
  const at = kinds.indexOf("resources");
  assert.ok(at >= 0);
  const block = (here.children ?? []).slice(at);
  assert.deepEqual(kinds.slice(at, at + 2), ["resources", "resource"]);
  assert.ok(!kinds.includes("capacity"));
  assert.ok(block.every((n) => n.disabled === true));
  const barsRow = block[1];
  assert.ok(barsRow?.data?.kind === "resource");
  assert.deepEqual(
    barsRow.data.bars.map((bar) => bar.label),
    ["C:", "RAM"],
  );
});

void test("with no host stats there are no Resources rows, and a peer's section has none while the mesh has no reading of it (M.ORCH-T5329)", () => {
  const [here] = sidebarNodes(twoNodes);
  assert.ok(here);
  assert.ok(!(here.children ?? []).some((n) => n.data?.kind === "resources"));
  const peer = sidebarNodes(twoNodes, undefined, undefined, undefined, statsHere, withPeers)[1];
  assert.ok(peer);
  assert.ok(!(peer.children ?? []).some((n) => n.data?.kind === "resources" || n.data?.kind === "resource"));
});

void test("a person's CLIs list pinned first, then waiting on you when asked (M.ORCH-T5129)", () => {
  const ordered: SidebarSlice = {
    machines: [machine("pc9", [login("r@example.com", { clis: [cli("A"), cli("B", "asking"), cli("C")] })])],
  };
  const titles = (options: Parameters<typeof sidebarNodes>[5]) =>
    (sidebarNodes(ordered, undefined, undefined, undefined, undefined, options)[0]?.children?.[0]?.children ?? [])
      .filter((node) => node.data?.kind === "cli")
      .map((node) => node.label);
  assert.deepEqual(titles({}), ["A", "B", "C"]);
  assert.deepEqual(titles({ pinned: new Set(["C"]) }), ["C", "A", "B"]);
  assert.deepEqual(titles({ waitingFirst: true }), ["B", "A", "C"]);
  assert.deepEqual(titles({ pinned: new Set(["C"]), waitingFirst: true }), ["C", "B", "A"]);
});

void test("grouped by repo, this machine's CLIs list under a heading per repo, A to Z, each row naming its person (M.ORCH-T5129)", () => {
  const grouped: SidebarSlice = {
    machines: [
      machine("pc8", [
        login("amy@example.com", { clis: [cli("SideBar"), cli("Docs", "asking")] }),
        login("jordan@example.com", { clis: [cli("sidebar")] }),
        login("erin@example.com"),
      ]),
    ],
  };
  const [pc] = sidebarNodes(grouped, undefined, undefined, undefined, undefined, { byRepo: true });
  const groups = (pc?.children ?? []).filter((node) => node.data?.kind === "repoGroup");
  assert.deepEqual(
    groups.map((group) => group.label),
    ["Docs", "SideBar"],
  );
  const sidebar = groups[1];
  assert.equal(sidebar?.data?.kind === "repoGroup" ? sidebar.data.count : -1, 2);
  assert.deepEqual(
    (sidebar?.children ?? []).map((node) => node.label),
    ["amy", "jordan"],
  );
  const rows = (sidebar?.children ?? []).map((node) => node.data);
  assert.ok(rows.every((row) => row?.kind === "cli" && row.byRepo === true));
  assert.deepEqual(
    rows.map((row) => (row?.kind === "cli" ? row.elbow : undefined)),
    ["tee", "last"],
  );
  // No person rows, no + Add, in the repo view.
  assert.equal(
    (pc?.children ?? []).some((node) => node.data?.kind === "login"),
    false,
  );
  assert.deepEqual(repoGroupKeys(sidebarNodes(grouped, undefined, undefined, undefined, undefined, { byRepo: true })), [
    "rg|pc8|docs",
    "rg|pc8|sidebar",
  ]);
  // The person view is unchanged.
  assert.equal(repoGroupKeys(sidebarNodes(grouped)).length, 0);
});

void test("Show only this person keeps just their CLIs on this machine, and everyone when they aren't listed (M.ORCH-T5130)", () => {
  const amy = login("amy@x.com");
  const bo = login("Bo@x.com");
  const here = machine("n1", [amy, bo]);
  assert.deepEqual(loginsShown(here, "bo@x.com"), [bo]);
  assert.deepEqual(loginsShown(here, null), [amy, bo]);
  // Someone who has gone doesn't leave the tree empty.
  assert.deepEqual(loginsShown(here, "gone@x.com"), [amy, bo]);
  // Another machine is never filtered.
  assert.deepEqual(loginsShown(machine("n2", [amy, bo], { isThis: false }), "bo@x.com"), [amy, bo]);
});
