import { host } from "../host";
import { ChatPage } from "./ChatPage";

/** A chat alone in its own window (M.ORCH-T5351): its page fills the window, titled and charted from the chats slice. */
export function SoloChat({ chatId }: { readonly chatId: string }) {
  const chat = host.useHostState("chats")?.chats.find((entry) => entry.chatId === chatId);
  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      <ChatPage chatId={chatId} title={chat?.title ?? "CliLite"} login={chat?.login} />
    </div>
  );
}
