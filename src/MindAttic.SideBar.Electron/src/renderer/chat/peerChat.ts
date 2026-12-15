import {
  BridgeClient,
  BridgeConnection,
  isBridgeError,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type HelloResult,
  type TransportFactory,
} from "@mindattic/electron-bridge";
import type { MindatticApi } from "@mindattic/electron-bridge";
import { PEER_CHAT_STREAM, RPC_FORBIDDEN } from "../../shared/peerChatWire";
import { ChatClient } from "./client";

/** A chat on another machine, opened through UiHost's /peer-chat relay (M.ORCH-T4785). */
export interface PeerChat {
  readonly machine: string;
  readonly chatId: string;
  readonly title: string;
}

const peers = new Map<string, PeerChat>();
const clients = new Map<string, ChatClient>();
const readOnly = new Set<string>();
const listeners = new Set<() => void>();

/** The peer chat page `tabId` is, set when its sidebar row is opened. */
export function peerChatOf(tabId: string): PeerChat | undefined {
  return peers.get(tabId);
}

/** Registers `peer` as page `tabId`; its chat id then reaches `chatClient` as a peer's. */
export function openPeerChat(tabId: string, peer: PeerChat): void {
  peers.set(tabId, peer);
}

/** The text-frame transport over Main's peer-chat stream; the launch token stays in Main. */
export function peerChatTransport(peer: PeerChat): TransportFactory {
  return async () => {
    const api = (globalThis as { readonly mindattic?: MindatticApi }).mindattic;
    if (!api) throw new Error("The peer chat needs the desktop shell.");
    const stream = await api.openStream(PEER_CHAT_STREAM, { machine: peer.machine, chatId: peer.chatId });
    const listeners = new Set<(text: string) => void>();
    return {
      send: (text) => {
        // The owning node's gateway has already said session.hello to its ChatHost and refuses any frame that isn't a chat
        // method, so the client's own hello is answered here and never sent (M.ORCH-T4918); the gateway's ACL still checks
        // every chat frame after it.
        const reply = helloReply(text, peer);
        if (reply === undefined) stream.send(text);
        else queueMicrotask(() => {
          for (const listener of [...listeners]) listener(reply);
        });
      },
      onMessage: (listener) => {
        listeners.add(listener);
        const stop = stream.onMessage((data) => {
          if (typeof data === "string") listener(data);
        });
        return () => {
          listeners.delete(listener);
          stop();
        };
      },
      onClose: (listener) => stream.onClose(listener),
      close: () => {
        stream.close();
      },
    };
  };
}

/** The answer to `text` when it is the client's session.hello, offering back the capabilities it asked for; else undefined. */
function helloReply(text: string, peer: PeerChat): string | undefined {
  let frame: { method?: unknown; id?: unknown; params?: { capabilities?: unknown } };
  try {
    frame = JSON.parse(text) as typeof frame;
  } catch {
    return undefined;
  }
  if (frame.method !== "session.hello") return undefined;
  const offered = Array.isArray(frame.params?.capabilities) ? (frame.params.capabilities as string[]) : [];
  const result: HelloResult = {
    protocolVersion: PROTOCOL_VERSION,
    minProtocolVersion: MIN_PROTOCOL_VERSION,
    host: `peer-chat:${peer.machine}`,
    hostVersion: "1.0.0",
    pid: 0,
    sessionId: peer.chatId,
    epoch: "0",
    capabilities: offered,
  };
  return JSON.stringify({ jsonrpc: "2.0", id: frame.id, result });
}

/** The ChatClient of peer chat `chatId` when the page opened it as one, started on first use; else undefined. */
export function peerChatClient(chatId: string): ChatClient | undefined {
  const existing = clients.get(chatId);
  if (existing) return existing;
  const peer = [...peers.values()].find((entry) => entry.chatId === chatId);
  if (!peer) return undefined;
  const client = new ChatClient(
    new BridgeConnection(new BridgeClient({ transport: peerChatTransport(peer), role: "electron" })),
  );
  clients.set(chatId, client);
  void client.start();
  return client;
}

/** Whether `chatId` is a peer chat. */
export function isPeerChat(chatId: string): boolean {
  return [...peers.values()].some((entry) => entry.chatId === chatId);
}

/** Notes a failed call: the peer's Gateway refusing it (Forbidden 1006) makes the chat read-only here. */
export function noteForbidden(chatId: string, error: unknown): void {
  if (!isPeerChat(chatId) || !isBridgeError(error) || error.rpcCode !== RPC_FORBIDDEN) return;
  if (readOnly.has(chatId)) return;
  readOnly.add(chatId);
  for (const listener of [...listeners]) listener();
}

export function isReadOnly(chatId: string): boolean {
  return readOnly.has(chatId);
}

export function subscribeReadOnly(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
