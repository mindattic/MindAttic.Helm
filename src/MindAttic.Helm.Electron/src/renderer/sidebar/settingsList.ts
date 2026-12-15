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

/** The settings the cog edits with a slider, by name: their step and unit (M.ORCH-T5206). */
const SLIDERS: Readonly<Record<string, { readonly step: number; readonly unit: string }>> = {
  MeshSlowLinkWarnMs: { step: 50, unit: "ms" },
};

/** The slider a whole-number setting with a range shows as, if it is one of SLIDERS; undefined for a number box. */
export function sliderOf(
  row: SettingRow,
): { readonly min: number; readonly max: number; readonly step: number; readonly unit: string } | undefined {
  const slider = Object.hasOwn(SLIDERS, row.name) ? SLIDERS[row.name] : undefined;
  if (!slider || row.kind !== "int" || row.min === null || row.max === null) return undefined;
  return { min: row.min, max: row.max, ...slider };
}

/** A value as the panel shows it: Empty for none. */
export const shownValue = (value: string | null): string => (value === null || value === "" ? "Empty" : value);

/**
 * How many decimal places a number setting shows (M.ORCH-T5148): as many as its value or its default (text) has, at most 6,
 * so 50 reads "50" and 0.25 reads "0.25".
 */
export function placesOf(value: number | null | undefined, defaultValue?: string | number | null): number {
  const places = (n: string | number | null | undefined): number => {
    const text = n === null || n === undefined ? "" : String(n).trim();
    if (text === "" || !Number.isFinite(Number(text))) return 0;
    const dot = text.indexOf(".");
    return dot < 0 ? 0 : text.length - dot - 1;
  };
  return Math.min(6, Math.max(places(value), places(defaultValue)));
}
