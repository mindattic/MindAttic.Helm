// A CLI row's state marks (M.ORCH-T5309): pacing, /allocate, its goal and its repo's uncommitted files, so a glance at the
// sidebar says what the Orchestrator is doing with each CLI. Pure: the row component (rows/CliStateMarks.tsx) reads the slices.

import type { UnattendedLogin, UnattendedSlice } from "../pacing/pacing";

/** How a mark reads: its text, its tone and its tip. */
export interface Mark {
  readonly text: string;
  readonly tone: "on" | "off" | "held";
  readonly tip: string;
}

/** A count in at most four characters: 104, 1.2k, 11k, 3.4M. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const short = (value: number, unit: string) =>
    `${value < 10 ? (Math.floor(value * 10) / 10).toFixed(1).replace(/\.0$/, "") : String(Math.floor(value))}${unit}`;
  return n < 1_000_000 ? short(n / 1000, "k") : short(n / 1_000_000, "M");
}

/** The login states in which pacing (or the machine) holds a login's CLIs back. */
const HELD_STATES: ReadonlySet<UnattendedLogin["state"]> = new Set(["weeklyCutoff", "waitingReset", "memoryHold"]);

/**
 * The pace mark: off when this CLI's own /pacing is off; held while the pace gate holds this CLI (`heldText`) or its login is at a cutoff,
 * waiting for a reset or held for memory; else on, its tip the login's own line. None before the unattended slice is read.
 */
export function paceMark(
  slice: UnattendedSlice | undefined,
  login: UnattendedLogin | undefined,
  heldText: string | null | undefined,
  cli?: { readonly unthrottled: boolean },
): Mark | undefined {
  if (!slice) return undefined;
  if (cli?.unthrottled) return { text: "pace", tone: "off", tip: "/pacing off in this CLI: nothing holds its turns until it closes or /pacing on" };
  if (heldText) return { text: "held", tone: "held", tip: heldText };
  if (login && HELD_STATES.has(login.state)) return { text: "held", tone: "held", tip: login.line };
  return { text: "pace", tone: "on", tip: login?.line ? `Pacing on: ${login.line}` : "Pacing on" };
}

/** The /allocate mark: on (and for which repos) or off; a click turns it the other way. */
export function allocateMark(allocate: boolean, repos: readonly string[], masterOn: boolean): Mark {
  if (!allocate) return { text: "alloc", tone: "off", tip: "/allocate off: click to turn it on for this CLI" };
  const which = repos.length ? `: ${repos.join(", ")}` : "";
  return masterOn
    ? { text: "alloc", tone: "on", tip: `/allocate on${which}: click to turn it off for this CLI` }
    : {
        text: "alloc",
        tone: "held",
        tip: `/allocate on${which}, but every CLI's allocation is paused: click to turn it off here`,
      };
}

/** The goal mark, while its CLI works toward a /goal. */
export const goalMark = (goal: string | null | undefined): Mark | undefined =>
  goal ? { text: "goal", tone: "on", tip: `Goal: ${goal}` } : undefined;

/** The uncommitted mark: its repo's changed files not committed yet, once read and above none; a click offers Commit. */
export function uncommittedMark(repo: string | null | undefined, files: number | null | undefined): Mark | undefined {
  if (!repo || files === null || files === undefined || files <= 0) return undefined;
  return {
    text: compactCount(files),
    tone: files >= 100 ? "held" : "on",
    tip: `${String(files)} changed file${files === 1 ? "" : "s"} in ${repo} not committed yet (git status, read every 5 minutes): click to commit`,
  };
}

/** One icon on a login's controls line (M.ORCH-T5406), drawn from its CLIs' marks: lit or not, and its tip. */
export interface LoginMark {
  readonly on: boolean;
  readonly tip: string;
}

const cliCount = (n: number): string => `${String(n)} CLI${n === 1 ? "" : "s"}`;

/**
 * The login's pacing walker: upright while its CLIs are paced and none is held; slumped while pacing holds any of them (or the
 * login, with none open) or any has /pacing off. None before the unattended slice is read.
 */
export function loginPaceMark(
  slice: UnattendedSlice | undefined,
  login: UnattendedLogin | undefined,
  clis: readonly { readonly heldText?: string | null; readonly unthrottled: boolean }[],
): LoginMark | undefined {
  const marks = (clis.length ? clis.map((cli) => paceMark(slice, login, cli.heldText, cli)) : [paceMark(slice, login, null)]).filter(
    (mark): mark is Mark => mark !== undefined,
  );
  const [first] = marks;
  if (!first) return undefined;
  const held = marks.filter((mark) => mark.tone === "held");
  const off = marks.filter((mark) => mark.tone === "off").length;
  if (held.length === 0 && off === 0) return { on: true, tip: first.tip };
  const tips = [
    ...(held[0] ? [clis.length ? `Pacing holds ${cliCount(held.length)}: ${held[0].tip}` : `Pacing holds this login: ${held[0].tip}`] : []),
    ...(off ? [`${cliCount(off)} with /pacing off`] : []),
  ];
  return { on: false, tip: tips.join(" · ") };
}

/** The login's /allocate wheel: turning while any of its CLIs allocates and allocation isn't paused; a click turns it off in all
 * of them while any has it on, else on in all of them (`turnOn`). */
export function loginAllocateMark(
  clis: readonly { readonly allocate: boolean }[],
  masterOn: boolean,
): LoginMark & { readonly turnOn: boolean } {
  if (clis.length === 0) return { on: false, turnOn: true, tip: "/allocate: no CLIs open here to allocate to" };
  const on = clis.filter((cli) => cli.allocate).length;
  if (on === 0) return { on: false, turnOn: true, tip: `/allocate off: click to turn it on in all ${cliCount(clis.length)}` };
  const paused = masterOn ? "" : ", but every CLI's allocation is paused";
  return {
    on: masterOn,
    turnOn: false,
    tip: `/allocate on in ${String(on)} of ${cliCount(clis.length)}${paused}: click to turn it off in all of them`,
  };
}

/** The login's goal face, lit while any of its CLIs works toward a /goal. */
export function loginGoalMark(goals: readonly (string | null | undefined)[]): LoginMark {
  const set = goals.filter((goal): goal is string => Boolean(goal));
  return set.length ? { on: true, tip: `Goal: ${set.join(" · ")}` } : { on: false, tip: "No /goal in any of its CLIs" };
}
