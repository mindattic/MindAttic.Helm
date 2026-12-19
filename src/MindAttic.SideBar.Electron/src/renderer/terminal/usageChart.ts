import type { ChartColor, ChartThreshold } from "@mindattic/electron-react/rich";
import type { LoginChart } from "../sidebar/loginCards";

/**
 * The usage strip's sizing and data, ported from Core's TerminalChartSize (M.ORCH-T1887) and WPF's TerminalUsageChart: a
 * share of the terminal frame's height, floored so a short window still draws a readable line, capped so a tall one
 * keeps its rows for the CLI, and never more than a quarter of a very short frame.
 */
export const CHART_SHARE = 0.12;
export const CHART_MIN_PX = 48;
export const CHART_MAX_SHARE = 0.25;
export const CHART_MAX_PX = 80;

/** The strip's height for a frame `frameHeight` tall; 0 before layout. */
export function chartHeightFor(frameHeight: number): number {
  if (!Number.isFinite(frameHeight) || frameHeight <= 0) return 0;
  const floor = Math.min(CHART_MIN_PX, frameHeight * CHART_MAX_SHARE);
  return Math.min(Math.max(frameHeight * CHART_SHARE, floor), CHART_MAX_PX);
}

type Series = NonNullable<LoginChart["fiveHour"]>;
type Tone = Series["points"][number]["tone"];

/** One drawn line: a stretch of the window's own use in one tone, the pace line, or the dotted way to the reset. */
export interface UsageLine {
  readonly label: string;
  readonly color: ChartColor;
  /** One value per x; null outside the line. */
  data: (number | null)[];
  readonly dash?: readonly number[];
  readonly opacity?: number;
  readonly fill?: boolean | number;
}

export interface UsageChartData {
  /** "5-hour" or "Weekly". */
  readonly what: string;
  /** Unix seconds, ascending: the window's start and end and every point any line passes through. */
  readonly x: number[];
  readonly lines: UsageLine[];
  /** None (M.ORCH-T5426): the chart's top is the limit itself, so no cutoff or target line is drawn across it. */
  readonly thresholds: ChartThreshold[];
  readonly cutoffPercent: number;
  /** The window's reset, Unix seconds: where the pace line meets the target. */
  readonly resetAt: number;
  /** The percent the window is projected to be at when it resets: the host's projection, else where an idle window stands. */
  readonly endPercent: number | undefined;
  /** Where the window's use stands now (M.ORCH-T5462): the login's live figure, else the use line's last point. */
  readonly nowPercent: number | undefined;
  /** The one label WPF's compact chart draws: where the window is predicted to end, else how it ended or stands. */
  readonly caption: string | undefined;
  readonly yMax: number;
}

/** M.ORCH-T5462: the pace line a faint dotted guide with nothing under it, the use line filled half-opaque in its tone. */
const paceStyle = { dash: [1, 3], opacity: 0.35, fill: false } as const;
const useStyle = { fill: 0.5 } as const;

interface Point {
  readonly at: number;
  readonly percent: number;
}

/** The chart's top: the window's limit (M.ORCH-T5426). */
export const LIMIT_PERCENT = 100;

const secondsOf = (iso: string): number => Date.parse(iso) / 1000;

function pathOf(points: readonly { readonly atUtc: string; readonly percent: number }[]): Point[] {
  return points
    .map((point) => ({ at: secondsOf(point.atUtc), percent: point.percent }))
    .filter((point) => Number.isFinite(point.at) && Number.isFinite(point.percent))
    .sort((a, b) => a.at - b.at);
}

/** `path` at each of the ascending `xs`, straight between its points, null outside it, so no line breaks on another's x. */
export function sampled(path: readonly Point[], xs: readonly number[]): (number | null)[] {
  const first = path[0];
  const last = path[path.length - 1];
  if (!first || !last) return xs.map(() => null);
  let j = 0;
  return xs.map((x) => {
    if (x < first.at || x > last.at) return null;
    for (let next = path[j + 1]; next && next.at < x && j < path.length - 2; next = path[j + 1]) j++;
    const a = path[j] ?? first;
    const b = path[j + 1] ?? a;
    return b.at === a.at ? a.percent : a.percent + ((b.percent - a.percent) * (x - a.at)) / (b.at - a.at);
  });
}

const toneColor = (tone: Tone, none: ChartColor): ChartColor => tone ?? none;

/**
 * The window's own line split where its tone changes, as WPF's MaLineChart colours each stretch by the point it ends at
 * (Bad above the pace, Good below); a stretch shares its first point with the one before, so the line stays whole.
 */
export function toneRuns(points: Series["points"]): { tone: Tone; path: Point[] }[] {
  const sorted = points
    .map((point) => ({ tone: point.tone, at: secondsOf(point.atUtc), percent: point.percent }))
    .filter((point) => Number.isFinite(point.at))
    .sort((a, b) => a.at - b.at);
  const runs: { tone: Tone; path: Point[] }[] = [];
  let previous: (typeof sorted)[number] | undefined;
  for (const point of sorted) {
    const here = { at: point.at, percent: point.percent };
    const run = runs[runs.length - 1];
    if (!previous) {
      if (sorted.length === 1) runs.push({ tone: point.tone, path: [here] });
    } else if (run?.tone === point.tone) run.path.push(here);
    else runs.push({ tone: point.tone, path: [{ at: previous.at, percent: previous.percent }, here] });
    previous = point;
  }
  return runs;
}

/** The value a level line sits at, or undefined for a line that moves (the pace curve). */
function levelOf(path: readonly Point[]): number | undefined {
  const first = path[0];
  return first && path.length > 1 && path.every((point) => point.percent === first.percent) ? first.percent : undefined;
}

/**
 * The chart WPF draws under a CLI (TerminalUsageChart, Core's LoginCharts in compact form): its login's 5-hour window, or
 * the weekly one where the login has no 5-hour window, over the window's whole span. The window's use in its pace tones,
 * the pace line, the dotted projection to the reset in its landing tone, and the login's own cutoff as a marker (never
 * changed here: it is the login's setting), with any target line that isn't at the cutoff as a second one.
 */
export function usageChartData(
  chart: LoginChart | undefined,
  weeklyOnly = false,
  nowMs: number = Date.now(),
  used?: number | null,
): UsageChartData | undefined {
  if (!chart) return undefined;
  const five = weeklyOnly ? undefined : chart.fiveHour;
  const [what, series, cutoffPercent] = five
    ? (["5-hour", five, chart.fiveHourCutoffPercent] as const)
    : (["Weekly", chart.weekly, chart.weeklyCutoffPercent] as const);
  if (!series) return undefined;

  const runs = toneRuns(series.points);
  const own = pathOf(series.points);
  // M.ORCH-T5426: whatever the login's cutoff, the chart's top is the limit (100%) and no dashed cutoff or target line is drawn:
  // pacing's job is to land the line just under that top.
  const thresholds: ChartThreshold[] = [];
  const curves: { label: string; color: ChartColor; path: Point[] }[] = [];
  for (const line of series.referenceLines ?? []) {
    const path = pathOf(line.path);
    const value = levelOf(path);
    // A level line (the target) isn't drawn: the chart's top is the limit (M.ORCH-T5426).
    if (value === undefined && path.length > 0)
      curves.push({ label: line.label ?? "Pace", color: toneColor(line.tone, "muted"), path });
  }
  const projection = series.projection;
  const lastOwn = own[own.length - 1];
  const projectionPath =
    projection && lastOwn
      ? [lastOwn, { at: secondsOf(projection.atUtc), percent: projection.percent }].filter((p) => Number.isFinite(p.at))
      : [];
  if (own.length === 0 && (series.referenceLines ?? []).length === 0) return undefined;

  // A window with no history still draws its two lines (M.ORCH-T5417): where it stands now, flat from the start, and the even pace to the reset.
  const startAt = secondsOf(series.startUtc);
  const endAt = secondsOf(series.endUtc);
  let flat: Point[] = [];
  if (own.length === 0 && Number.isFinite(startAt) && Number.isFinite(endAt)) {
    const standing = used ?? Number.parseFloat(/(\d+(?:\.\d+)?)%/.exec(series.endLabel ?? "")?.[1] ?? "0");
    const now = Math.min(Math.max(nowMs / 1000, startAt), endAt);
    flat = [
      { at: startAt, percent: standing },
      { at: now, percent: standing },
    ];
    if (curves.length === 0)
      curves.push({
        label: "Pace",
        color: "muted",
        path: [
          { at: startAt, percent: 0 },
          { at: endAt, percent: LIMIT_PERCENT },
        ],
      });
  }

  const xs = new Set<number>([secondsOf(series.startUtc), secondsOf(series.endUtc)]);
  for (const path of [own, flat, ...curves.map((curve) => curve.path), projectionPath])
    for (const point of path) xs.add(point.at);
  const x = [...xs].filter(Number.isFinite).sort((a, b) => a - b);

  const lines: UsageLine[] = [
    ...curves.map((curve) => ({ label: curve.label, color: curve.color, data: sampled(curve.path, x), ...paceStyle })),
    ...runs.map((run) => ({ label: `${what} use`, color: toneColor(run.tone, "accent"), data: sampled(run.path, x), ...useStyle })),
  ];
  if (flat.length === 2) lines.push({ label: `${what} use`, color: "good", data: sampled(flat, x), ...useStyle });
  if (projection && projectionPath.length === 2)
    lines.push({
      label: projection.label ?? "Projected",
      color: toneColor(projection.tone, "accent"),
      data: sampled(projectionPath, x),
      fill: false,
    });

  // Anything past the limit rides along the top edge rather than stretching the chart (M.ORCH-T5426).
  for (const line of lines) line.data = line.data.map((v) => (v === null ? null : Math.min(v, LIMIT_PERCENT)));
  return {
    what,
    x,
    lines,
    thresholds,
    cutoffPercent,
    resetAt: endAt,
    endPercent: projection?.percent ?? flat[0]?.percent,
    nowPercent: used ?? lastOwn?.percent ?? flat[0]?.percent,
    caption: projection?.label ?? series.endLabel ?? undefined,
    yMax: LIMIT_PERCENT,
  };
}
