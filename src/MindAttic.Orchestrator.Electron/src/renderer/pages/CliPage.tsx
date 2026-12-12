import { EmptyState } from "@mindattic/electron-react";
import type { PageProps } from "@mindattic/electron-shell";
import { ChatPage } from "../chat/ChatPage";
import { peerChatOf } from "../chat/peerChat";
import { host } from "../host";
import { SHELL_PROVIDER } from "../terminal/shellTab";
import { ShellPage } from "../terminal/ShellPage";
import { TerminalPage } from "../terminal/TerminalPage";

/** cli/{tabId}: one CLI tab's page; a chat the tabs slice doesn't list yet shows from the chats slice by its chatId (M.ORCH-T4699). */
export function CliPage({ params }: PageProps) {
  const tabId = params.tabId ?? "";
  const tabs = host.useHostState("tabs");
  const login = tabs?.logins.find((entry) => entry.tabs.some((tab) => tab.id === tabId));
  const tab = login?.tabs.find((entry) => entry.id === tabId);
  const peer = peerChatOf(tabId);
  const chat = host.useHostState("chats")?.chats.find((entry) => entry.chatId === tabId);
  if (peer) return <ChatPage key={tabId} chatId={peer.chatId} title={peer.title} />;
  if (!tabs) return <EmptyState title="MindAttic Orchestrator" description="Connecting to the backend..." />;
  // A shell shows as text with an input line, never a terminal (M.ORCH-T4889).
  if (tab?.kind === "terminal" && tab.provider === SHELL_PROVIDER && !tab.node) return <ShellPage key={tab.id} sessionId={tab.id} title={tab.title} />;
  if (tab?.kind === "terminal") return <TerminalPage key={tab.id} sessionId={tab.id} title={tab.title} login={login?.login ?? ""} />;
  if (tab?.kind === "chat") return <ChatPage key={tab.id} chatId={tab.id} title={tab.title} />;
  if (!tab && chat) return <ChatPage key={chat.chatId} chatId={chat.chatId} title={chat.title} />;
  return tab && login ? (
    <EmptyState title={tab.title} description={[login.login, tab.repo, tab.status].filter(Boolean).join(" · ")} />
  ) : (
    <EmptyState title="No such CLI" description={`No open CLI has the id ${tabId}.`} />
  );
}
