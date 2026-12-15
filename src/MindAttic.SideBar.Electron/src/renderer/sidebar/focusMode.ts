import { toast } from "@mindattic/electron-react";
import { host } from "../host";
import { terminalTabsOf } from "./LoginMenu";

/**
 * Focus mode (M.ORCH-T5125, the Legion panel's eighth pick): a function that brings one CLI's window forward and minimises
 * every other CLI window on this PC (cmd.cli.solo). Find's Shift+Enter and a CLI row's menu use it.
 */
export function useFocusMode(): (tabId: string, title: string) => Promise<void> {
  const machines = host.useHostState("sidebar")?.machines;
  const solo = host.useHostCall("cmd.cli.solo");
  return async (tabId, title) => {
    const others = terminalTabsOf(machines).filter((id) => id !== tabId);
    if ((await solo.call({ tabId, others })) !== true)
      toast({
        kind: "warning",
        title: "Focus mode",
        message: `${title}'s own window couldn't open; the log says why.`,
      });
  };
}
