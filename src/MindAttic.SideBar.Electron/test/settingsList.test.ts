// The settings cog's grouping, search and value checks (M.ORCH-T5131). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  draftProblem,
  filterSettings,
  groupSettings,
  isDefault,
  shownValue,
  type SettingRow,
  placesOf,
} from "../src/renderer/sidebar/settingsList.ts";

const row = (over: Partial<SettingRow> & Pick<SettingRow, "name">): SettingRow => ({
  label: over.name,
  section: "General",
  kind: "text",
  value: null,
  defaultValue: null,
  nullable: false,
  min: null,
  max: null,
  choices: null,
  description: null,
  readOnly: false,
  ...over,
});

const warn = row({
  name: "WarnPercent",
  label: "Warn at (%)",
  section: "Budget",
  kind: "int",
  value: "80",
  defaultValue: "80",
  min: 1,
  max: 100,
  description: "Percent of a budget at which the dashboard warns.",
});
const block = row({
  name: "BlockBudget",
  label: "Tokens per 5-hour block",
  section: "Budget",
  kind: "int",
  nullable: true,
  min: 1,
  max: 1e15,
});
const pace = row({
  name: "PaceToReset",
  label: "Pace to the reset",
  section: "Pacing",
  kind: "bool",
  value: "true",
  defaultValue: "false",
});
const theme = row({ name: "Theme", section: "Look", choices: ["Light", "Dark"], value: "Dark", defaultValue: "Dark" });
const ratio = row({ name: "Ratio", section: "Budget", kind: "number", value: "0.5", min: 0, max: 1 });

void test("sections keep the order they first appear in, and rows theirs", () => {
  const groups = groupSettings([warn, pace, block, theme, ratio]);
  assert.deepEqual(
    groups.map((group) => [group.section, group.rows.map((r) => r.name)]),
    [
      ["Budget", ["WarnPercent", "BlockBudget", "Ratio"]],
      ["Pacing", ["PaceToReset"]],
      ["Look", ["Theme"]],
    ],
  );
  assert.deepEqual(groupSettings([]), []);
});

void test("search matches every word against label, name, section and help, ignoring case", () => {
  const rows = [warn, block, pace, theme];
  assert.equal(filterSettings(rows, "").length, 4);
  assert.equal(filterSettings(rows, "   ").length, 4);
  assert.deepEqual(
    filterSettings(rows, "budget").map((r) => r.name),
    ["WarnPercent", "BlockBudget"],
  );
  assert.deepEqual(
    filterSettings(rows, "WARN dashboard").map((r) => r.name),
    ["WarnPercent"],
  );
  assert.deepEqual(
    filterSettings(rows, "theme").map((r) => r.name),
    ["Theme"],
  );
  assert.deepEqual(
    filterSettings(rows, "pacing reset").map((r) => r.name),
    ["PaceToReset"],
  );
  assert.deepEqual(filterSettings(rows, "nothing like it"), []);
});

void test("a typed value is checked as the engine checks it", () => {
  assert.equal(draftProblem(warn, "65"), undefined);
  assert.equal(draftProblem(warn, " 65 "), undefined);
  assert.equal(draftProblem(warn, "101"), "WarnPercent is 1 to 100, not 101.");
  assert.equal(draftProblem(warn, "7.5"), "WarnPercent is a whole number, not 7.5.");
  assert.equal(draftProblem(warn, "lots"), 'WarnPercent is a number, not "lots".');
  assert.equal(draftProblem(warn, ""), "WarnPercent can't be empty.");
  assert.equal(draftProblem(block, ""), undefined);
  assert.equal(draftProblem(ratio, "0.25"), undefined);
  assert.equal(draftProblem(ratio, "2"), "Ratio is 0 to 1, not 2.");
  assert.equal(draftProblem(pace, "false"), undefined);
  assert.equal(draftProblem(pace, "True"), undefined);
  assert.equal(draftProblem(pace, "yes"), 'PaceToReset is true or false, not "yes".');
  assert.equal(draftProblem(theme, "Dark"), undefined);
  assert.equal(draftProblem(theme, "Blue"), "Theme is one of Light, Dark.");
  assert.equal(draftProblem(row({ name: "Note" }), "anything"), undefined);
});

void test("default and shown values", () => {
  assert.equal(isDefault(warn), true);
  assert.equal(isDefault(pace), false);
  assert.equal(isDefault(block), true);
  assert.equal(isDefault(row({ name: "Blank", value: "", defaultValue: null })), true);
  assert.equal(shownValue(null), "Empty");
  assert.equal(shownValue(""), "Empty");
  assert.equal(shownValue("80"), "80");
});

void test("a number setting shows as many places as its value or default has, at most 6 (M.ORCH-T5148)", () => {
  assert.equal(placesOf(50, "50"), 0);
  assert.equal(placesOf(2, null), 0);
  assert.equal(placesOf(0.25, "0.5"), 2);
  assert.equal(placesOf(3, "1.125"), 3);
  assert.equal(placesOf(null, "0.1234567"), 6);
  assert.equal(placesOf(null, "abc"), 0);
});
