// The top bar's version label (M.ORCH-T5268). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { appVersionLabel } from "../src/renderer/sidebar/versionLabel.ts";

void test("a release says SideBar and its vN, a dev run says dev", () => {
  assert.equal(appVersionLabel({ version: "v196", build: "Release" }), "SideBar v196");
  assert.equal(appVersionLabel({ build: "Debug" }), "SideBar dev");
});
