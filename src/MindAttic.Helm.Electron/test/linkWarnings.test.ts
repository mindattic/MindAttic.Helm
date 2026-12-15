// The slow-link and packet-size warning, told once per new problem (M.ORCH-T5206). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linkProblemKey, linkSnapshotOf, newLinkNotices } from "../src/renderer/sidebar/linkWarnings";

const slow = "Slow link to Omni: 412 ms (over 300 ms)";
const slowProton = "Slow link to Omni: 412 ms (over 300 ms); ProtonVPN is off";
const mtu = "VPN lowered the network packet size to 1200, so links use the slower fallback";

void test("a problem's key ignores its numbers", () => {
  assert.equal(linkProblemKey(slow), linkProblemKey("Slow link to Omni: 650 ms (over 300 ms)"));
  assert.notEqual(linkProblemKey(slow), linkProblemKey(slowProton));
  assert.equal(linkProblemKey(mtu), "mtu");
});

void test("a new problem is told once, not again while it lasts", () => {
  const rows = [{ nodeId: "omni", name: "Omni", link: slow }];
  const first = newLinkNotices(undefined, rows);
  assert.equal(first.length, 1);
  assert.equal(first[0]?.title, "Slow link to Omni");
  assert.equal(first[0].body, slow);
  const again = [{ nodeId: "omni", name: "Omni", link: "Slow link to Omni: 480 ms (over 300 ms)" }];
  assert.deepEqual(newLinkNotices(linkSnapshotOf(rows), again), []);
});

void test("Proton turning off on a slow link is a new problem; a cleared one comes back as new", () => {
  const before = linkSnapshotOf([{ nodeId: "omni", name: "Omni", link: slow }]);
  assert.equal(newLinkNotices(before, [{ nodeId: "omni", name: "Omni", link: slowProton }]).length, 1);
  const cleared = linkSnapshotOf([{ nodeId: "omni", name: "Omni", link: null }]);
  assert.equal(cleared.size, 0);
  assert.equal(newLinkNotices(cleared, [{ nodeId: "omni", name: "Omni", link: slow }]).length, 1);
});

void test("rows with no line tell nothing", () => {
  assert.deepEqual(
    newLinkNotices(new Map(), [
      { nodeId: "pc", name: "PC" },
      { nodeId: "omni", name: "Omni", link: null },
    ]),
    [],
  );
});

void test("the packet-size line is titled as slowing every link", () => {
  assert.equal(newLinkNotices(undefined, [{ nodeId: "pc", name: "PC", link: mtu }])[0]?.title, "Mesh links slowed");
});
