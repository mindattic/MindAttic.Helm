// Pacing and allocation over the unattended slice (M.ORCH-T3773). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocateAction,
  allocateOf,
  allocateText,
  allowAction,
  allowanceText,
  lockAction,
  masterAction,
  usageText,
} from "../src/renderer/pacing/pacing.ts";

void test("usage reads against the login's own cutoff", () => {
  assert.equal(usageText(41.6, 98), "42% of 98%");
  assert.equal(usageText(null, 90), "? of 90%");
});

void test("the lock button locks an unlocked login and unlocks a locked one", () => {
  assert.deepEqual(lockAction({ state: "locked" }), { label: "Unlock", locked: false });
  assert.deepEqual(lockAction({ state: "working" }), { label: "Lock", locked: true });
  assert.deepEqual(lockAction({ state: "weeklyCutoff" }), { label: "Lock", locked: true });
});

void test("the allowance button allows a held login and takes an allowance back", () => {
  assert.deepEqual(allowAction({ allowedPastWeek: false }), { label: "Allow past target", allow: true });
  assert.deepEqual(allowAction({ allowedPastWeek: true }), { label: "Disallow", allow: false });
});

void test("the allowance and each CLI's /allocate read as the CLI says them", () => {
  assert.equal(allowanceText({ allowedPastWeek: true }), "Allowed past its weekly target until the reset");
  assert.equal(allowanceText({ allowedPastWeek: false }), "Stops at its weekly cutoff");
  assert.equal(allocateText({ allocate: false, allocateRepos: ["A"] }), "/allocate off");
  assert.equal(allocateText({ allocate: true, allocateRepos: [] }), "/allocate on");
  assert.equal(allocateText({ allocate: true, allocateRepos: ["A", "B"] }), "/allocate on: A, B");
});

void test("the master switch pauses while on and resumes while off", () => {
  assert.deepEqual(masterAction(true), { label: "Pause all", pause: true });
  assert.deepEqual(masterAction(false), { label: "Resume all", pause: false });
});

void test("a CLI's /allocate button turns it off while on and on while off, for that CLI alone (M.ORCH-T4286)", () => {
  assert.deepEqual(allocateAction({ sessionId: "s1", allocate: true }), {
    label: "/allocate off",
    params: { sessionIds: ["s1"], on: false },
  });
  assert.deepEqual(allocateAction({ sessionId: "s2", allocate: false }), {
    label: "/allocate on",
    params: { sessionIds: ["s2"], on: true },
  });
});

void test("a sidebar CLI finds its /allocate state by its tab id, across every login (M.ORCH-T5129)", () => {
  const slice = {
    logins: [
      { clis: [{ sessionId: "a1", allocate: true }] },
      { clis: [{ sessionId: "b1", allocate: false }, { sessionId: "b2", allocate: true }] },
    ],
  } as unknown as Parameters<typeof allocateOf>[0];
  assert.equal(allocateOf(slice, "b1")?.allocate, false);
  assert.equal(allocateOf(slice, "a1")?.allocate, true);
  assert.equal(allocateOf(slice, "zz"), undefined);
  assert.equal(allocateOf(undefined, "a1"), undefined);
});
