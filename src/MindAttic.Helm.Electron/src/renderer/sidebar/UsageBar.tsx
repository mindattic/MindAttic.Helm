import { ProgressBar, Tooltip } from "@mindattic/electron-react";
import { weeklyPaceText, type WeeklyPace } from "../pacing/pacing";
import { barValue, bandTone, shortCountdown, usageTip, type UsageWindow } from "./loginCards";

export interface UsageBarProps {
  /** The bar's short label: "Σ" or "λ", or "wk" or "5h" with the SymbolTabLabels setting off, as WPF's tab labels. */
  readonly label: string;
  /** What the tip calls the window: "Weekly" or "5-hour". */
  readonly what: string;
  readonly window: UsageWindow;
  /** The login's own cutoff for this window, marked on the bar and shown in the tip. */
  readonly cutoff: number | undefined;
  readonly nowMs: number;
  /** The week's pace (weekly bar only): its line now is a marker on the bar, the rest is in the tip. */
  readonly pace?: WeeklyPace;
  /** Show the used percent after the bar (the login card's bars; the Flow strip writes its own line). */
  readonly percent?: boolean;
  /** Show the time left to the window's reset after the percent (the login card's bars, M.ORCH-T5112). */
  readonly reset?: boolean;
}

/** A bar's percent beside it: the used percent rounded, or "-" with no reading yet. */
const usedText = (window: UsageWindow): string => (window.used === null ? "-" : `${String(Math.round(window.used))}%`);

/** One of a login card's usage bars, banded on the raw used percent, its cutoff marked, its reset countdown and cutoff in the tip. */
export function UsageBar({ label, what, window, cutoff, nowMs, pace, percent = false, reset = false }: UsageBarProps) {
  const usage = usageTip(what, window, cutoff, nowMs);
  const left = reset ? shortCountdown(window.resetAt, nowMs) : undefined;
  const tip = pace ? `${usage}; ${weeklyPaceText(pace)}` : usage;
  const line = pace?.linePercent ?? null;
  return (
    <Tooltip content={tip}>
      <span className="orch-usage-bar" aria-label={tip}>
        <span className="orch-sidebar-row__muted orch-usage-bar__label">{label}</span>
        <span className="orch-usage-bar__bar">
          <ProgressBar className="orch-usage-bar__progress" value={barValue(window)} tone={bandTone(window.band)} label={tip} />
          {cutoff !== undefined && (
            <span className="orch-usage-bar__cutoff" style={{ left: `${String(Math.min(100, Math.max(0, cutoff)))}%` }} aria-hidden />
          )}
          {line !== null && (
            <span className="orch-usage-bar__pace" style={{ left: `${String(Math.min(100, Math.max(0, line)))}%` }} aria-hidden />
          )}
        </span>
        {percent && <span className="orch-sidebar-row__muted orch-usage-bar__percent">{usedText(window)}</span>}
        {left !== undefined && <span className="orch-sidebar-row__muted orch-usage-bar__reset">{left}</span>}
      </span>
    </Tooltip>
  );
}

/** Where a login card's 5-hour bar would be, for a login with no 5-hour window: says so instead. */
export function NoFiveHourWindow() {
  const tip = "No 5-hour window: only its week paces it";
  return (
    <Tooltip content={tip}>
      <span className="orch-sidebar-row__muted orch-usage-bar__label orch-usage-bar__none" aria-label={tip}>
        no 5h window
      </span>
    </Tooltip>
  );
}
