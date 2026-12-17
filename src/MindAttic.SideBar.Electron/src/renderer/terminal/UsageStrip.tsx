import { Chart } from "@mindattic/electron-react/rich";
import { useMemo } from "react";
import { host } from "../host";
import { useNow } from "../live/LiveActivity";
import { cardOf, chartOf } from "../sidebar/loginCards";
import { usageChartData } from "./usageChart";

const percentText = (value: number) => `${String(Math.round(value))}%`;

/** "resets 3:40 PM", "resets Fri 3:40 PM" for a reset not today; undefined once the window has ended. */
export function resetText(resetAt: number, nowMs: number): string | undefined {
  const at = new Date(resetAt * 1000);
  if (!Number.isFinite(at.getTime()) || at.getTime() <= nowMs) return undefined;
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const today = new Date(nowMs).toDateString() === at.toDateString();
  return `resets ${today ? time : `${at.toLocaleDateString(undefined, { weekday: "short" })} ${time}`}`;
}

/**
 * The CLI's login's usage chart under the terminal (WPF's TerminalUsageChart, drawn compact): the window's use in its pace
 * tones, the pace line, the projection to the reset, the login's own cutoff marked, and the predicted end and the reset time as
 * its label.
 */
export function UsageStrip({ login, height, background, weeklyOnly, labelsOutside, className = "orch-terminal-page__usage" }: { readonly login: string; readonly height: number; readonly background?: string; readonly weeklyOnly?: boolean; readonly labelsOutside?: boolean; readonly className?: string }) {
  const chart = chartOf(host.useHostState("charts")?.charts, login);
  const card = cardOf(host.useHostState("logins"), login);
  const nowMs = useNow();
  const used = (weeklyOnly || !chart?.fiveHour ? card?.weekly : card?.fiveHour)?.used;
  const data = useMemo(() => usageChartData(chart, weeklyOnly, nowMs, used), [chart, weeklyOnly, nowMs, used]);
  if (!data || height <= 0) return null;
  const caption = [data.caption, resetText(data.resetAt, nowMs)].filter(Boolean).join(" · ");
  // M.ORCH-T5425: the sidebar's chart has no text inside it: the projected percent sits at its far right, outside the plot, and
  // the caption is the strip's tooltip.
  if (labelsOutside)
    return (
      <div className={`${className} orch-usage--outside`} style={{ height, background }} title={caption ? `${data.what} ${caption}` : undefined}>
        <Chart
          type="sparkline"
          time
          height={height}
          x={data.x}
          series={data.lines}
          label={`${data.what} utilization${caption ? `: ${caption}` : ""}`}
          yMin={0}
          yMax={data.yMax}
          formatValue={percentText}
          thresholds={data.thresholds}
        />
        {data.endPercent !== undefined && (
          <span
            className={`orch-usage-side${data.endPercent > 100 ? " orch-usage-end--warn" : ""}`}
            title={`Estimated ${String(Math.round(data.endPercent))}% at reset`}
            aria-hidden
          >
            {percentText(data.endPercent)}
          </span>
        )}
      </div>
    );
  return (
    <div className={className} style={{ height, background }}>
      <Chart
        type="sparkline"
        time
        height={height}
        x={data.x}
        series={data.lines}
        label={`${data.what} utilization${caption ? `: ${caption}` : ""}`}
        yMin={0}
        yMax={data.yMax}
        formatValue={percentText}
        thresholds={data.thresholds}
      />
      {data.endPercent !== undefined && (
        <span
          className={`orch-usage-end${data.endPercent > 100 ? " orch-usage-end--warn" : ""}`}
          title={`Estimated ${String(Math.round(data.endPercent))}% at reset`}
          aria-hidden
        >
          {percentText(data.endPercent)}
        </span>
      )}
      {caption && (
        <span className="orch-terminal-page__usage-caption" aria-hidden>
          {data.what} {caption}
        </span>
      )}
    </div>
  );
}
