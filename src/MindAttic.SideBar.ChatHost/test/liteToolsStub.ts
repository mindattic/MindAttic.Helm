import http from "node:http";
import type { AddressInfo } from "node:net";

/** A block a scripted reply holds. */
export type StubBlock = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };

/** One scripted Messages reply. */
export interface StubReply {
  readonly blocks: readonly StubBlock[];
  readonly usage?: { readonly input: number; readonly output: number };
}

/** The scripted replies, in order, or a function of the call's index (0-based) and request body. */
export type StubScript = readonly StubReply[] | ((index: number, body: Record<string, unknown>) => StubReply);

export interface Stub {
  readonly url: string;
  /** The JSON body of each request received. */
  readonly requests: Record<string, unknown>[];
  close(): Promise<void>;
}

/** A reply that ends on tool_use with these calls. */
export const toolCalls = (...calls: { id: string; name: string; input: Record<string, unknown> }[]): StubReply => ({
  blocks: calls.map((call) => ({ type: "tool_use", ...call })),
});

/** A reply that says `text` and ends its turn. */
export const saying = (text: string): StubReply => ({ blocks: [{ type: "text", text }] });

function sse(reply: StubReply, index: number): string {
  const events: [string, unknown][] = [];
  const usage = reply.usage ?? { input: 10, output: 5 };
  const ended = reply.blocks.some((block) => block.type === "tool_use") ? "tool_use" : "end_turn";
  events.push([
    "message_start",
    {
      type: "message_start",
      message: {
        id: `msg_${String(index)}`,
        type: "message",
        role: "assistant",
        model: "stub",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: usage.input, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    },
  ]);
  reply.blocks.forEach((block, i) => {
    if (block.type === "text") {
      events.push(["content_block_start", { type: "content_block_start", index: i, content_block: { type: "text", text: "" } }]);
      events.push(["content_block_delta", { type: "content_block_delta", index: i, delta: { type: "text_delta", text: block.text } }]);
    } else {
      events.push(["content_block_start", { type: "content_block_start", index: i, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } }]);
      events.push(["content_block_delta", { type: "content_block_delta", index: i, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } }]);
    }
    events.push(["content_block_stop", { type: "content_block_stop", index: i }]);
  });
  events.push(["message_delta", { type: "message_delta", delta: { stop_reason: ended, stop_sequence: null }, usage: { output_tokens: usage.output } }]);
  events.push(["message_stop", { type: "message_stop" }]);
  return events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join("");
}

/** A local Messages API that streams `script`'s replies; point ANTHROPIC_BASE_URL at its `url`. */
export async function startStub(script: StubScript): Promise<Stub> {
  const requests: Record<string, unknown>[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      const index = requests.length;
      requests.push(body);
      const reply = typeof script === "function" ? script(index, body) : (script[index] ?? script[script.length - 1]);
      if (reply === undefined) {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "The stub has no reply." } }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(sse(reply, index));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
