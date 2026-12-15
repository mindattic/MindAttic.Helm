import type { ResultOf } from "@mindattic/electron-bridge/contract";
import type contract from "@mindattic/orchestrator-contract";

// The settings cog's pure parts (M.ORCH-T5131): cmd.settings.list's rows grouped by section and filtered by the search box, and
// a typed value checked as the engine checks it, so a bad one is named before it is sent. The panel is SettingsCog.tsx.

/** One row of cmd.settings.list: a Vault setting cmd.settings.set can set. */
export type SettingRow = ResultOf<typeof contract, "cmd.settings.list">[number];

/** The rows of one section, in the engine's order. */
export interface SettingSection {
  readonly section: string;
  readonly rows: readonly SettingRow[];
}

/** The rows by section, sections in the order they first appear and rows in theirs. */
export function groupSettings(rows: readonly SettingRow[]): SettingSection[] {
  const sections: { section: string; rows: SettingRow[] }[] = [];
  for (const row of rows) {
    const found = sections.find((entry) => entry.section === row.section);
    if (found) found.rows.push(row);
    else sections.push({ section: row.section, rows: [row] });
  }
  return sections;
}

/** The rows whose label, name, section or help hold every word of the query, ignoring case; all of them for a blank one. */
export function filterSettings(rows: readonly SettingRow[], query: string): SettingRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const text = [row.label, row.name, row.section, row.description ?? ""].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** What's wrong with text as the value of row, worded as the engine words it; undefined when the engine would take it. */
export function draftProblem(row: SettingRow, text: string): string | undefined {
  const value = text.trim();
  if (value === "") return row.nullable ? undefined : `${row.name} can't be empty.`;
  if (row.choices && !row.choices.includes(value)) return `${row.name} is one of ${row.choices.join(", ")}.`;
  if (row.kind === "bool")
    return ["true", "false"].includes(value.toLowerCase())
      ? undefined
      : `${row.name} is true or false, not "${value}".`;
  if (row.kind !== "int" && row.kind !== "number") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) return `${row.name} is a number, not "${value}".`;
  if (row.kind === "int" && !Number.isInteger(number)) return `${row.name} is a whole number, not ${value}.`;
  if ((row.min !== null && number < row.min) || (row.max !== null && number > row.max))
    return `${row.name} is ${String(row.min)} to ${String(row.max)}, not ${value}.`;
  return undefined;
}

/** Whether row holds its fresh install's value. */
export const isDefault = (row: SettingRow): boolean => (row.value ?? "") === (row.defaultValue ?? "");

/** A value as the panel shows it: Empty for none. */
export const shownValue = (value: string | null): string => (value === null || value === "" ? "Empty" : value);
