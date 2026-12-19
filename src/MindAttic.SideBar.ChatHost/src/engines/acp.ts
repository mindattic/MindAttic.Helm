import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import type { CanUseTool, ModelInfo, Options, SDKMessage, SDKUserMessage, SlashCommand } from "@anthropic-ai/claude-agent-sdk";
import type { ChatQuery, QueryFn } from "../sessions/ChatSession.js";
import { killTree } from "./killTree.js";

/**
 * ChatHost's ACP engine (M.ORCH-T4887 Antigravity, M.ORCH-T4888 Kimi; feature M.ORCH-T4879): a CLI that speaks the Agent
 * Client Protocol (`agy acp`, `kimi acp`: JSON-RPC 2.0, one message a line on stdio) run headless behind the same chat protocol
 * as a Claude chat. One agent process per query: `initialize`, then `session/load` of the chat's session (its replayed history
 * ignored, ChatHost already has it) or `session/new`, then one `session/prompt` per message. The agent's `session/update`s
 * become the Agent SDK's message shapes, so the one normaliser makes the same chat events and every frontend renders the chat as
 * it renders Claude's: its text and thoughts streamed, its tool calls as tool cards, its plan as the todo list, the prompt's
 * token usage on the turn. A `session/request_permission` goes through the chat's own `canUseTool`, so the person allows or
 * denies it on the page, except under bypassPermissions, which allows every one. Images go as image blocks; files are `@path`
 * mentions in the text, as for Claude.
 */

/** One ACP CLI: its provider key, its exe (an environment variable may name another) and the arguments that start ACP. */
export interface AcpAgent {
  readonly provider: string;
  readonly exe: string;
  readonly exeEnvVar: string;
  readonly args: readonly string[];
}

/** Google Antigravity, the Orchestrator's Gemini provider (LauncherProviders runs `agy`). */
export const antigravity: AcpAgent = { provider: "Gemini", exe: "agy", exeEnvVar: "MINDATTIC_AGY_EXE", args: ["acp"] };

/** Kimi Code. */
export const kimi: AcpAgent = { provider: "Kimi", exe: "kimi", exeEnvVar: "MINDATTIC_KIMI_EXE", args: ["acp"] };

/** Variables an ACP agent never inherits: the Claude login's credentials UiHost's launch carries. */
const claudeOnly = ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"];

/** How long the agent may take to start a session. */
const startTimeoutMs = 120_000;

type Json = Record<string, unknown>;

interface ToolCallUpdate {
  readonly toolCallId: string;
  readonly title?: string;
  readonly name?: string;
  readonly kind?: string;
  readonly status?: string;
  readonly rawInput?: unknown;
  readonly rawOutput?: unknown;
  readonly content?: readonly { readonly type: string; readonly content?: { readonly type: string; readonly text?: string }; readonly path?: string; readonly newText?: string }[];
  readonly locations?: readonly { readonly path: string }[];
}

/** The ACP engine for `agent` as a `QueryFn`. */
export function acpQuery(agent: AcpAgent): QueryFn {
  return ({ prompt, options }) => new AcpQuery(agent, prompt, options);
}

/** `value` when it is a non-empty string. */
const str = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** What an ACP tool call looks like as an SDK tool call: a name the tool cards know where its kind says, and its input. */
export function toolOf(call: ToolCallUpdate): { name: string; input: Json } {
  const raw = (call.rawInput !== null && typeof call.rawInput === "object" ? call.rawInput : {}) as Json;
  const title = call.title ?? call.name ?? "tool";
  const path = call.locations?.[0]?.path ?? str(raw.path) ?? str(raw.file_path);
  switch (call.kind) {
    case "execute":
      return { name: "Bash", input: { ...raw, command: str(raw.command) ?? str(raw.CommandLine) ?? title } };
    case "edit":
      return { name: "Edit", input: { ...raw, file_path: path ?? title } };
    case "read":
      return { name: "Read", input: { ...raw, file_path: path ?? title } };
    case "search":
      return { name: "Grep", input: { ...raw, pattern: str(raw.pattern) ?? title } };
    case "fetch":
      return { name: "WebFetch", input: { ...raw, url: str(raw.url) ?? title } };
    default:
      return { name: call.name ?? title, input: { ...raw, description: title } };
  }
}

/** A finished tool call's output as text. */
export function outputOf(call: ToolCallUpdate): string {
  const texts: string[] = [];
  for (const item of call.content ?? []) {
    if (item.type === "content" && item.content?.type === "text" && item.content.text !== undefined) texts.push(item.content.text);
    else if (item.type === "diff" && item.path !== undefined) texts.push(`edited ${item.path}`);
  }
  if (texts.length > 0) return texts.join("\n");
  const raw = call.rawOutput;
  if (typeof raw === "string") return raw;
  if (raw !== null && typeof raw === "object") {
    const output = (raw as Json).output;
    return typeof output === "string" ? output : JSON.stringify(raw);
  }
  return "";
}

/** A user message as ACP prompt content: its text and its images. */
function promptOf(message: SDKUserMessage): Json[] {
  const content = message.message.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  const blocks: Json[] = [];
  for (const block of content) {
    if (block.type === "text") blocks.push({ type: "text", text: block.text });
    else if (block.type === "image" && block.source.type === "base64") blocks.push({ type: "image", data: block.source.data, mimeType: block.source.media_type });
  }
  return blocks;
}

/** An ACP stop reason's failure, or null for a turn that ended well. */
function failureOf(stopReason: unknown): string | null {
  switch (stopReason) {
    case "end_turn":
    case "max_turn_requests":
    case "max_tokens":
      return null;
    case "cancelled":
      return "Interrupted.";
    case "refusal":
      return "The agent refused.";
    default:
      return null;
  }
}

/** A queue of SDK messages read by the query's iterator, ended by `end`. */
class Outbox {
  readonly #items: SDKMessage[] = [];
  #wake: (() => void) | undefined;
  #ended = false;

  push(message: SDKMessage): void {
    this.#items.push(message);
    this.#wake?.();
  }

  end(): void {
    this.#ended = true;
    this.#wake?.();
  }

  async *drain(): AsyncGenerator<SDKMessage> {
    for (;;) {
      const next = this.#items.shift();
      if (next !== undefined) {
        yield next;
        continue;
      }
      if (this.#ended) return;
      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
      this.#wake = undefined;
    }
  }
}

class AcpQuery implements ChatQuery {
  readonly #agent: AcpAgent;
  readonly #prompt: AsyncIterable<SDKUserMessage>;
  readonly #options: Options;
  readonly #canUseTool: CanUseTool | undefined;
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #out = new Outbox();
  readonly #waiting = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  readonly #aborts = new Map<string, AbortController>();
  #next = 1;
  #session: string | undefined;
  #ready: Promise<void>;
  #mode: string | undefined;
  #modes: readonly { id: string }[] = [];
  #models: ModelInfo[] = [];
  #commands: SlashCommand[] = [];
  #model = "";
  /** Updates are ignored while a loaded session replays its history. */
  #replaying = false;
  /** The open streamed message, and which block of it is open: text or thinking. */
  #stream: { id: string; block: "text" | "thinking" } | undefined;
  #started = new Set<string>();
  #finished = new Set<string>();
  #closed = false;
  #stderr = "";

  constructor(agent: AcpAgent, prompt: AsyncIterable<SDKUserMessage>, options: Options) {
    this.#agent = agent;
    this.#prompt = prompt;
    this.#options = options;
    this.#canUseTool = options.canUseTool;
    this.#mode = options.permissionMode;
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const [key, value] of Object.entries(options.env ?? {})) {
      if (value === undefined) Reflect.deleteProperty(env, key);
      else env[key] = value;
    }
    for (const key of claudeOnly) Reflect.deleteProperty(env, key);
    env.MINDATTIC_CLAUDE_BILLING = agent.provider.toLowerCase();
    this.#child = spawn(process.env[agent.exeEnvVar] ?? agent.exe, [...agent.args], {
      cwd: options.cwd,
      env,
      windowsHide: true,
      shell: process.platform === "win32",
      // Its own process group off Windows, so killTree's kill(-pid) ends the agent's children too (bughunt M.ORCH-T5465).
      detached: process.platform !== "win32",
    });
    // A pipe broken by an agent that died (EPIPE) would otherwise be an uncaught error that ends ChatHost; close says why.
    this.#child.stdin.on("error", () => undefined);
    this.#child.stderr.on("data", (chunk: Buffer) => {
      this.#stderr = (this.#stderr + chunk.toString("utf8")).slice(-4000);
    });
    this.#child.on("close", (code) => {
      const why = `${agent.provider} ended (${String(code)})${this.#stderr.trim() ? `: ${this.#stderr.trim().split("\n").slice(-3).join(" ")}` : ""}`;
      for (const pending of this.#waiting.values()) pending.reject(new Error(why));
      this.#waiting.clear();
      this.#out.end();
    });
    createInterface({ input: this.#child.stdout }).on("line", (line) => {
      this.#receive(line);
    });
    this.#ready = this.#start();
    this.#ready.catch(() => undefined);
  }

  async #start(): Promise<void> {
    const cwd = this.#options.cwd ?? process.cwd();
    const init = (await this.#call("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    })) as Json;
    const capabilities = (init.agentCapabilities ?? {}) as Json;
    let session: Json;
    const resume = this.#options.resume;
    if (resume !== undefined && capabilities.loadSession === true) {
      this.#replaying = true;
      try {
        session = ((await this.#call("session/load", { sessionId: resume, cwd, mcpServers: [] })) ?? {}) as Json;
        this.#session = resume;
      } catch {
        session = (await this.#call("session/new", { cwd, mcpServers: [] })) as Json;
      } finally {
        this.#replaying = false;
      }
    } else {
      session = (await this.#call("session/new", { cwd, mcpServers: [] })) as Json;
    }
    this.#session = (session.sessionId as string | undefined) ?? this.#session;
    if (this.#session === undefined) throw new Error(`${this.#agent.provider} started no session.`);
    const models = (session.models ?? {}) as { availableModels?: { modelId: string; name?: string; description?: string }[]; currentModelId?: string };
    this.#models = (models.availableModels ?? []).map((m) => ({ value: m.modelId, displayName: m.name ?? m.modelId, description: m.description ?? "" }));
    this.#model = models.currentModelId ?? "";
    const modes = (session.modes ?? {}) as { availableModes?: { id: string }[] };
    this.#modes = modes.availableModes ?? [];
    if (this.#options.model !== undefined && this.#options.model !== this.#model) await this.setModel(this.#options.model).catch(() => undefined);
    await this.#applyMode();
    this.#out.push({
      type: "system",
      subtype: "init",
      uuid: randomUUID(),
      session_id: this.#session,
      model: this.#model || this.#agent.provider,
      tools: [],
      slash_commands: this.#commands.map((c) => c.name),
      permissionMode: this.#mode ?? "default",
      cwd,
    } as unknown as SDKMessage);
  }

  /** The agent's mode for the chat's permission mode, where the agent has a like one. */
  async #applyMode(): Promise<void> {
    const want = this.#mode === "plan" ? ["plan"] : this.#mode === "acceptEdits" ? ["accept-edits", "acceptEdits", "auto_edit"] : this.#mode === "bypassPermissions" ? ["auto", "yolo", "bypassPermissions"] : ["default"];
    const mode = this.#modes.find((m) => want.includes(m.id));
    if (mode !== undefined && this.#session !== undefined) await this.#call("session/set_mode", { sessionId: this.#session, modeId: mode.id }).catch(() => undefined);
  }

  #send(message: Json): void {
    if (!this.#child.stdin.writable) return;
    this.#child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }

  #call(method: string, params: Json): Promise<unknown> {
    const id = String(this.#next++);
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#send({ id: Number(id), method, params });
      if (method === "initialize" || method.startsWith("session/new") || method.startsWith("session/load")) {
        setTimeout(() => {
          if (this.#waiting.delete(id)) reject(new Error(`${this.#agent.provider} didn't answer ${method}.`));
        }, startTimeoutMs).unref();
      }
    });
  }

  #receive(line: string): void {
    let message: Json;
    try {
      message = JSON.parse(line) as Json;
    } catch {
      return;
    }
    const id = typeof message.id === "string" || typeof message.id === "number" ? message.id : undefined;
    const method = message.method as string | undefined;
    if (method === undefined && id !== undefined) {
      const pending = this.#waiting.get(String(id));
      if (pending === undefined) return;
      this.#waiting.delete(String(id));
      const error = message.error as { message?: string } | undefined;
      if (error !== undefined) pending.reject(new Error(error.message ?? `${this.#agent.provider} refused.`));
      else pending.resolve(message.result);
      return;
    }
    if (method === "session/update") {
      if (!this.#replaying) this.#update(((message.params ?? {}) as Json).update as Json);
      return;
    }
    if (method === "session/request_permission" && id !== undefined) {
      void this.#permission(id, (message.params ?? {}) as Json);
      return;
    }
    if (id !== undefined) this.#send({ id, error: { code: -32601, message: `${String(method)} isn't offered.` } });
  }

  async #permission(id: unknown, params: Json): Promise<void> {
    const options = (params.options ?? []) as { optionId: string; kind: string }[];
    const allow = options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind.startsWith("allow"));
    const reject = options.find((o) => o.kind === "reject_once") ?? options.find((o) => o.kind.startsWith("reject"));
    const answer = (option: { optionId: string } | undefined) => {
      this.#send({ id, result: { outcome: option === undefined ? { outcome: "cancelled" } : { outcome: "selected", optionId: option.optionId } } });
    };
    if (this.#mode === "bypassPermissions" || this.#canUseTool === undefined) {
      answer(allow);
      return;
    }
    const call = (params.toolCall ?? {}) as ToolCallUpdate;
    const tool = toolOf(call);
    this.#emitToolUse(call);
    const abort = new AbortController();
    this.#aborts.set(call.toolCallId, abort);
    try {
      const decision = await this.#canUseTool(tool.name, tool.input, {
        signal: abort.signal,
        toolUseID: `acp_${call.toolCallId}`,
        requestId: randomUUID(),
        suggestions: [],
      });
      answer(decision?.behavior === "allow" ? allow : reject);
    } catch {
      answer(undefined);
    } finally {
      this.#aborts.delete(call.toolCallId);
    }
  }

  #envelope(): Json {
    return { uuid: randomUUID(), session_id: this.#session ?? "", parent_tool_use_id: null };
  }

  #partial(event: Json): void {
    this.#out.push({ type: "stream_event", ...this.#envelope(), event } as unknown as SDKMessage);
  }

  /** Streams `text` into an open block of `block`'s kind, closing any other first. */
  #streamText(block: "text" | "thinking", text: string): void {
    if (this.#stream?.block !== block) {
      this.#closeStream();
      const id = `acp_${randomUUID()}`;
      this.#stream = { id, block };
      this.#partial({ type: "message_start", message: { id, type: "message", role: "assistant", model: this.#model, content: [] } });
      this.#partial({ type: "content_block_start", index: 0, content_block: block === "text" ? { type: "text", text: "" } : { type: "thinking", thinking: "", signature: "" } });
    }
    this.#partial({ type: "content_block_delta", index: 0, delta: block === "text" ? { type: "text_delta", text } : { type: "thinking_delta", thinking: text } });
  }

  #closeStream(): void {
    if (this.#stream === undefined) return;
    this.#partial({ type: "content_block_stop", index: 0 });
    this.#partial({ type: "message_stop" });
    this.#stream = undefined;
  }

  #assistant(content: unknown[]): void {
    this.#closeStream();
    this.#out.push({
      type: "assistant",
      ...this.#envelope(),
      message: { id: `acp_${randomUUID()}`, type: "message", role: "assistant", model: this.#model, content, stop_reason: null, stop_sequence: null, usage: null },
    } as unknown as SDKMessage);
  }

  #toolResult(toolUseId: string, text: string, isError: boolean): void {
    this.#out.push({
      type: "user",
      ...this.#envelope(),
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolUseId, content: text, is_error: isError }] },
    } as unknown as SDKMessage);
  }

  #emitToolUse(call: ToolCallUpdate): void {
    const id = `acp_${call.toolCallId}`;
    if (this.#started.has(id)) return;
    this.#started.add(id);
    const tool = toolOf(call);
    this.#assistant([{ type: "tool_use", id, name: tool.name, input: tool.input }]);
  }

  #update(update: Json | undefined): void {
    if (update === undefined) return;
    const content = update.content as { type?: string; text?: string } | undefined;
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        if (content?.type === "text" && content.text) this.#streamText("text", content.text);
        break;
      case "agent_thought_chunk":
        if (content?.type === "text" && content.text) this.#streamText("thinking", content.text);
        break;
      case "tool_call":
      case "tool_call_update": {
        const call = update as unknown as ToolCallUpdate;
        const id = `acp_${call.toolCallId}`;
        if (call.status === "completed" || call.status === "failed") {
          this.#emitToolUse(call);
          if (!this.#finished.has(id)) {
            this.#finished.add(id);
            this.#toolResult(id, outputOf(call), call.status === "failed");
          }
        } else if (call.title !== undefined || call.kind !== undefined) this.#emitToolUse(call);
        break;
      }
      case "plan": {
        const entries = (update.entries ?? []) as { content: string; status?: string }[];
        const id = `acp_plan_${randomUUID()}`;
        const todos = entries.map((e) => ({ content: e.content, activeForm: e.content, status: e.status === "completed" ? "completed" : e.status === "in_progress" ? "in_progress" : "pending" }));
        this.#assistant([{ type: "tool_use", id, name: "TodoWrite", input: { todos } }]);
        this.#toolResult(id, "", false);
        break;
      }
      case "available_commands_update": {
        const commands = (update.availableCommands ?? []) as { name: string; description?: string; input?: { hint?: string } }[];
        this.#commands = commands.map((c) => ({ name: c.name, description: c.description ?? "", argumentHint: c.input?.hint ?? "" }));
        break;
      }
      case "current_mode_update":
        break;
      default:
        break;
    }
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKMessage> {
    void this.#pump();
    yield* this.#out.drain();
  }

  /** Each message from the prompt as one `session/prompt`, its turn closed with a result. */
  async #pump(): Promise<void> {
    try {
      await this.#ready;
      for await (const message of this.#prompt) {
        if (this.#closed) return;
        const began = Date.now();
        let failure: string | null = null;
        let usage: Json = {};
        try {
          const result = ((await this.#call("session/prompt", { sessionId: this.#session, prompt: promptOf(message) })) ?? {}) as Json;
          failure = failureOf(result.stopReason);
          usage = (result.usage ?? {}) as Json;
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
        }
        this.#closeStream();
        // close() can run while the prompt is awaited.
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        if (this.#closed) return;
        this.#result(began, usage, failure);
      }
    } catch (error) {
      if (!this.#closed) this.#result(Date.now(), {}, error instanceof Error ? error.message : String(error));
      this.close();
    }
  }

  #result(began: number, usage: Json, error: string | null): void {
    const num = (key: string) => (typeof usage[key] === "number" ? usage[key] : 0);
    const base = {
      type: "result",
      ...this.#envelope(),
      duration_ms: Date.now() - began,
      duration_api_ms: 0,
      num_turns: 1,
      total_cost_usd: 0,
      stop_reason: error === null ? "end_turn" : null,
      usage: {
        input_tokens: num("inputTokens"),
        output_tokens: num("outputTokens"),
        cache_read_input_tokens: num("cachedReadTokens"),
        cache_creation_input_tokens: num("cachedWriteTokens"),
      },
      modelUsage: {},
      permission_denials: [],
    };
    this.#out.push((error === null
      ? { ...base, subtype: "success", is_error: false, result: "" }
      : { ...base, subtype: "error_during_execution", is_error: true, errors: [error] }) as unknown as SDKMessage);
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    for (const abort of this.#aborts.values()) abort.abort();
    this.#child.stdin.end();
    killTree(this.#child);
    this.#out.end();
  }

  interrupt(): Promise<undefined> {
    for (const abort of this.#aborts.values()) abort.abort();
    if (this.#session !== undefined) this.#send({ method: "session/cancel", params: { sessionId: this.#session } });
    return Promise.resolve(undefined);
  }

  async setPermissionMode(mode: Parameters<NonNullable<ChatQuery["setPermissionMode"]>>[0]): Promise<undefined> {
    this.#mode = mode;
    await this.#ready.catch(() => undefined);
    await this.#applyMode();
    return undefined;
  }

  async setModel(model?: string): Promise<void> {
    if (model === undefined || this.#session === undefined) return;
    await this.#call("session/set_model", { sessionId: this.#session, modelId: model });
    this.#model = model;
  }

  async supportedModels(): Promise<ModelInfo[]> {
    await this.#ready;
    return this.#models;
  }

  async supportedCommands(): Promise<SlashCommand[]> {
    await this.#ready;
    return this.#commands;
  }
}
