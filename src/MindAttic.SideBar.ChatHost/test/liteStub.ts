import http from "node:http";
import type { AddressInfo } from "node:net";

/** One request the stub received: the Messages API body the lite engine sent. */
export interface StubRequest {
  readonly body: {
    readonly model: string;
    readonly max_tokens: number;
    readonly system: { type: string; text: string; cache_control?: { type: string } }[];
    readonly messages: { role: string; content: string | { type: string; text?: string; cache_control?: { type: string } }[] }[];
  };
  readonly headers: http.IncomingHttpHeaders;
}

/** What the stub answers one call with: a streamed text reply, or an error status (a 400, which the SDK does not retry). */
type StubEvent = { type: string } & Record<string, unknown>;

export type StubReply = { readonly text: string } | { readonly status: number };

export interface LiteStub {
  readonly url: string;
  readonly requests: StubRequest[];
  close(): Promise<void>;
}

function sse(res: http.ServerResponse, events: StubEvent[]): void {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const event of events) res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  res.end();
}

/** A local stand-in for the Messages streaming API. Call n gets `replies[n]` (the last reply repeats). */
export async function startLiteStub(replies: readonly StubReply[]): Promise<LiteStub> {
  const requests: StubRequest[] = [];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => (raw += chunk.toString("utf8")));
    req.on("end", () => {
      const body = JSON.parse(raw) as StubRequest["body"];
      const reply = replies[Math.min(requests.length, replies.length - 1)] ?? { status: 500 };
      requests.push({ body, headers: req.headers });
      if ("status" in reply) {
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "stub refused this call" } }));
        return;
      }
      sse(res, [
        {
          type: "message_start",
          message: {
            id: `msg_${String(requests.length)}`,
            type: "message",
            role: "assistant",
            content: [],
            model: body.model,
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          },
        },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: reply.text } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } },
        { type: "message_stop" },
      ]);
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
