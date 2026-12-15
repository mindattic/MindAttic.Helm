import { Tooltip as KitTooltip, type TooltipProps } from "@mindattic/electron-react";
import { useTooltipDelay } from "./TooltipDelay";

/** The kit's Tooltip at the dashboard's tooltip delay (M.ORCH-T5236) unless one is given; the kit's own default is 500 ms. */
export function Tooltip(props: TooltipProps) {
  const delay = useTooltipDelay();
  return <KitTooltip delay={delay} {...props} />;
}
