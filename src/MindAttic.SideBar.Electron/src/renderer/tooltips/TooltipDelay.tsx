import { useEffect } from "react";
import { host } from "../host";
import { setTitleTipDelay } from "./titleTips";

/** The tooltip delay the settings hold (CliTooltipDelayMs, M.ORCH-T5236): 0, at once, until the preferences slice says otherwise. */
export function useTooltipDelay(): number {
  const ms = host.useHostState("preferences")?.tooltipDelayMs;
  return typeof ms === "number" && Number.isFinite(ms) ? Math.max(0, ms) : 0;
}

/** Keeps the title tips' delay (titleTips.ts) in step with the setting; draws nothing. */
export function TooltipDelaySync() {
  const ms = useTooltipDelay();
  useEffect(() => {
    setTitleTipDelay(ms);
  }, [ms]);
  return null;
}
