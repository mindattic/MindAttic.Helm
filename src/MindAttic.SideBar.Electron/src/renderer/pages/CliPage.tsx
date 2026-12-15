import { EmptyState } from "@mindattic/electron-react";
import type { PageProps } from "@mindattic/electron-shell";
import { ChatPage } from "../chat/ChatPage";
import { openPeerChat, peerChatOf } from "../chat/peerChat";
import { host } from "../host";
import { peerCliParams, peerTabId } from "../sidebar/sidebarNodes";
import { BridgePage } from "../terminal/BridgePage";
import { SHELL_PROVIDER } from "../terminal/shellTab";

/** cli/{tabId}: one CLI tab's page; a chat the tabs slice doesn't list yet shows from the chats slice by its chatId (M.ORCH-T4699). */
export function CliPage({ params }: PageProps) {
  const tabId = params.tabId ?? "";
  const tabs = host.useHostState("tabs");
  const login = tabs?.logins.find((entry) => entry.tabs.some((tab) => tab.id === tabId));
  const tab = login?.tabs.find((entry) => entry.id === tabId);
  const sidebar = host.useHostState("sidebar");
  const peer = peerChatOf(tabId) ?? linkedPeerChat(sidebar, tabId);
  const chat = host.useHostState("chats")?.chats.find((entry) => entry.chatId === tabId);
  if (peer) return <ChatPage key={tabId} chatId={peer.chatId} title={peer.title} />;
  if (!tabs) return <EmptyState title="MindAttic SideBar" description="Connecting to the backend..." />;
  // A TermHost CLI, a shell's too, shows through the bridge, drawn as Windows Terminal draws it (M.ORCH-T4890, M.ORCH-T5028).
  if (tab?.kind === "terminal")
    return <BridgePage key={tab.id} sessionId={tab.id} title={tab.title} login={login?.login ?? ""} repo={tab.repo} shell={tab.provider === SHELL_PROVIDER} remote={!!tab.node} />;
  if (tab?.kind === "chat") return <ChatPage key={tab.id} chatId={tab.id} title={tab.title} login={login?.login} />;
  if (!tab && chat) return <ChatPage key={chat.chatId} chatId={chat.chatId} title={chat.title} login={chat.login} />;
  return tab && login ? (
    <EmptyState title={tab.title} description={[login.login, tab.repo, tab.status].filter(Boolean).join(" · ")} />
  ) : (
    <EmptyState title="No such CLI" description={`No open CLI has the id ${tabId}.`} />
  );
}

/** A link straight to another machine's chat (its "gateway/session" tab id, or its bare chat id), never opened from
 * its sidebar row here: found in that machine's section of the sidebar slice and registered as its peer chat, so the
 * page reads and answers it through the peer relay instead of showing "No such CLI" (M.ORCH-T4917). */
function linkedPeerChat(sidebar: ReturnType<typeof host.useHostState<"sidebar">> | undefined, tabId: string) {
  for (const machine of sidebar?.machines ?? []) {
    if (machine.isThis) continue;
    for (const login of machine.logins)
      for (const cli of login.clis) {
        if (cli.kind !== "chat") continue;
        const { sessionId } = peerCliParams(machine, cli);
        if (tabId !== peerTabId(machine, cli) && tabId !== sessionId) continue;
        const peer = { machine: machine.nodeId, chatId: sessionId, title: cli.title };
        openPeerChat(tabId, peer);
        return peer;
      }
  }
  return undefined;
}
