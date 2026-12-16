import { useCallback } from "react";
import { isLite } from "../dialogs/newCli";
import { host } from "../host";
import { orchestratorNative } from "../native";
import { withPins } from "./cliPrefs";

/**
 * Brings tab `tabId`'s own window forward (cmd.cli.focus). A CliLite chat's window is opened first through the shell
 * (M.ORCH-T5354), which UiHost never does, so the focus finds it by its title; resolves to cmd.cli.focus's answer.
 */
export function useFocusTab(): (tabId: string) => Promise<unknown> {
  const focusWindow = host.useHostCall("cmd.cli.focus");
  const chats = host.useHostState("chats")?.chats;
  return useCallback(
    async (tabId: string) => {
      const open = orchestratorNative()?.openChatWindow;
      if (open && chats?.some((c) => c.chatId === tabId && isLite(c.provider))) await open([tabId]);
      return focusWindow.call(withPins({ tabId }));
    },
    [focusWindow, chats],
  );
}
