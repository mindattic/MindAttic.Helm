import http from "node:http";
const pad = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(40); // ~2.3 KB per final reply
let calls = 0;
function sse(res, events) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end();
}
http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    calls++;
    const r = JSON.parse(body);
    const last = r.messages.at(-1);
    const blocks = typeof last.content === "string" ? [] : last.content;
    const tr = blocks.find((b) => b.type === "tool_result");
    const id = `msg_${calls}`;
    const start = { type: "message_start", message: { id, type: "message", role: "assistant", content: [], model: r.model, stop_reason: null, stop_sequence: null, usage: { input_tokens: 50, cache_read_input_tokens: 2000 + JSON.stringify(r.messages).length / 4, cache_creation_input_tokens: 300, output_tokens: 1 } } };
    let ev;
    const tool = (name, input) => [
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `Running ${name}.` } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: `toolu_${name}_${calls}`, name, input: {} } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: JSON.stringify(input) } },
      { type: "content_block_stop", index: 1 },
      { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 40 } },
    ];
    if (!tr) ev = tool("Read", { file_path: "sample.txt" });
    else if (tr.tool_use_id.startsWith("toolu_Read")) ev = tool("Grep", { pattern: "lorem", path: "." });
    else if (tr.tool_use_id.startsWith("toolu_Grep")) ev = tool("Bash", { command: "echo hello" });
    else {
      const chunks = pad.match(/.{1,200}/g);
      ev = [
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        ...chunks.map((t) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } })),
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 600 } },
      ];
    }
    sse(res, [start, ...ev, { type: "message_stop" }]);
  });
}).listen(Number(process.argv[2] ?? 47811), "127.0.0.1", () => console.log("stub up"));
