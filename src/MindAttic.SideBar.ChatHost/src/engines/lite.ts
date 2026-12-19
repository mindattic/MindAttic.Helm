import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type {
  ContentBlockParam,
  MessageParam,
  TextBlockParam,
  ToolResultBlockParam,
  ToolUseBlock,
  ToolUseBlockParam,
  Usage,
} from "@anthropic-ai/sdk/resources/messages";
import type { CanUseTool, Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ChatQuery, QueryFn } from "../sessions/ChatSession.js";
import { userOnlyDirMode, userOnlyFileMode } from "../paths.js";
import { editTools, inside, liteShell, liteTools, pathOfCall, readOnlyTools, runLiteTool, type ToolOutcome } from "./liteTools.js";

/**
 * ChatHost's lite engine (M.ORCH-T5342): a chat run in process on the Messages API, no claude.exe. Each message is one
 * streamed Messages call over the whole conversation, its stream events and final message handed on in the Agent SDK's
 * shapes, so the one normaliser makes the same chat events as for a Claude chat. The system prompt and the last history
 * block carry cache_control, so each turn reads the conversation before it from the prompt cache.
 *
 * It has Claude Code's Read, Write, Edit, Bash, Glob and Grep in the chat's working folder (M.ORCH-T5343): a reply that
 * stops on tool_use has its tools run and the results sent back, turn after turn, until it ends its turn. Each call goes
 * through the chat's `canUseTool`, as a Claude chat's would, but where the permission mode lets it run unasked:
 * bypassPermissions runs everything, a look (Read, Glob, Grep) inside the working folder never asks, acceptEdits runs
 * Write and Edit there too, and plan runs only looks. One prompt runs at most `maxTurns` Messages calls and stops once
 * its calls have spent `maxTokens` (input, cache writes and output; cache reads are left out); each reply runs to at most
 * `maxReplyTokens`. All three are settings.
 *
 * It bills the MindAttic.Vault API key alone: it runs only on a launch UiHost made for the API key (billing `api`, the key
 * as ANTHROPIC_API_KEY) and refuses any other, never reading a login's OAuth token. A chat's history is saved per session
 * in `dir`, so a restarted or reopened chat resumes it.
 */

/** The provider key a lite chat carries. */
export const liteProvider = "Lite";

/** The model a lite chat runs when it names none. */
export const liteDefaultModel = "claude-sonnet-5-5";

/** The settings capping one prompt's run: the most Messages calls, the tokens after which no further call starts, and the
 * most one reply may run to (its max_tokens). */
export const liteMaxTurnsEnvVar = "MINDATTIC_LITE_MAX_TURNS";
export const liteMaxTokensEnvVar = "MINDATTIC_LITE_MAX_TOKENS";
export const liteMaxReplyTokensEnvVar = "MINDATTIC_LITE_MAX_REPLY_TOKENS";
const defaultMaxTurns = 50;
const defaultMaxTokens = 1_000_000;
const defaultMaxReplyTokens = 16_000;

export interface LiteLimits {
  readonly maxTurns: number;
  readonly maxTokens: number;
  readonly maxReplyTokens: number;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** The caps from MINDATTIC_LITE_MAX_TURNS, MINDATTIC_LITE_MAX_TOKENS and MINDATTIC_LITE_MAX_REPLY_TOKENS. */
export function liteLimits(env: NodeJS.ProcessEnv = process.env): LiteLimits {
  return {
    maxTurns: positiveInt(env[liteMaxTurnsEnvVar], defaultMaxTurns),
    maxTokens: positiveInt(env[liteMaxTokensEnvVar], defaultMaxTokens),
    maxReplyTokens: positiveInt(env[liteMaxReplyTokensEnvVar], defaultMaxReplyTokens),
  };
}

/** The billing UiHost's launch names for the Vault's API key (Core's BillingModes.Api), in MINDATTIC_CLAUDE_BILLING. */
const apiBilling = "api";
const billingVariable = "MINDATTIC_CLAUDE_BILLING";

const refusal =
  "The lite engine runs only on the MindAttic.Vault API key (the API key login); this chat's login bills a Claude subscription, so it was refused.";

const noKey =
  "The lite engine has no API key: the MindAttic.Vault Claude key is missing or empty. Add it in MindAttic.Vault (Keys, or LLM providers.json claude apiKey), then start the CliLite again.";

/** The SDK message envelope every engine message shares. */
const envelope = (sessionId: string) => ({ uuid: randomUUID(), session_id: sessionId, parent_tool_use_id: null });

/** A user message's content as Messages API blocks. */
function contentOf(message: SDKUserMessage): ContentBlockParam[] {
  const content = message.message.content;
  return typeof content === "string" ? [{ type: "text", text: content }] : (content as ContentBlockParam[]);
}

/** `history` with cache_control on its last block, so the next turn reads everything up to it from the cache. */
export function withCacheBreakpoint(history: readonly MessageParam[]): MessageParam[] {
  return history.map((message, index) => {
    if (index !== history.length - 1) return message;
    const blocks: ContentBlockParam[] = typeof message.content === "string" ? [{ type: "text", text: message.content }] : [...message.content];
    const last = blocks.at(-1);
    if (last !== undefined && last.type !== "thinking" && last.type !== "redacted_thinking") {
      blocks[blocks.length - 1] = { ...last, cache_control: { type: "ephemeral" } };
    }
    return { ...message, content: blocks } as MessageParam;
  });
}

/** A tool result for `toolUseId`, as the Agent SDK hands one on. */
function toolResult(sessionId: string, block: ToolResultBlockParam): SDKMessage {
  return { type: "user", ...envelope(sessionId), message: { role: "user", content: [block] } } as unknown as SDKMessage;
}

/** The lite engine as a `QueryFn`, saving each session's history as `{session}.json` in `dir`. */
export function liteQuery(dir: string, limits: LiteLimits = liteLimits()): QueryFn {
  return ({ prompt, options }) => new LiteQuery(dir, prompt, options, limits);
}

class LiteQuery implements ChatQuery {
  readonly #dir: string;
  readonly #prompt: AsyncIterable<SDKUserMessage>;
  readonly #cwd: string;
  readonly #key: string | null;
  readonly #refusal: string;
  readonly #session: string;
  readonly #history: MessageParam[];
  readonly #limits: LiteLimits;
  readonly #canUseTool: CanUseTool | undefined;
  #model: string;
  #mode: string | undefined;
  #abort: AbortController | undefined;
  #closed = false;
  #announced = false;

  constructor(dir: string, prompt: AsyncIterable<SDKUserMessage>, options: Options, limits: LiteLimits) {
    this.#dir = dir;
    this.#limits = limits;
    this.#canUseTool = options.canUseTool;
    this.#prompt = prompt;
    this.#cwd = options.cwd ?? process.cwd();
    const env = options.env ?? {};
    const key = env.ANTHROPIC_API_KEY;
    this.#key = env[billingVariable] === apiBilling && key !== undefined && key !== "" ? key : null;
    this.#refusal = env[billingVariable] === apiBilling ? noKey : refusal;
    this.#model = options.model ?? liteDefaultModel;
    this.#mode = options.permissionMode;
    this.#session = options.resume ?? randomUUID();
    this.#history = this.#load();
  }

  get #file(): string {
    return path.join(this.#dir, `${path.basename(this.#session)}.json`);
  }

  #load(): MessageParam[] {
    try {
      return JSON.parse(readFileSync(this.#file, "utf8")) as MessageParam[];
    } catch {
      return [];
    }
  }

  #save(): void {
    mkdirSync(this.#dir, { recursive: true, mode: userOnlyDirMode });
    writeFileSync(this.#file, JSON.stringify(this.#history), { mode: userOnlyFileMode });
  }

  #system(): TextBlockParam[] {
    return [
      {
        type: "text",
        text: `You are Claude, chatting with the user in MindAttic SideBar. The chat's working folder is ${this.#cwd}; relative paths resolve against it. Use the tools to read, search and change files there and to run commands; the Bash tool runs ${liteShell() === null ? "the Windows command shell (cmd.exe)" : "bash"}. A tool the user declines comes back as an error: take it as their answer.`,
        cache_control: { type: "ephemeral" },
      },
    ];
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKMessage> {
    for await (const message of this.#prompt) {
      if (this.#closed) return;
      if (!this.#announced) {
        this.#announced = true;
        yield {
          type: "system",
          subtype: "init",
          ...envelope(this.#session),
          model: this.#model,
          tools: liteTools.map((tool) => tool.name),
          slash_commands: [],
          permissionMode: this.#mode ?? "default",
          cwd: this.#cwd,
        } as unknown as SDKMessage;
      }
      yield* this.#turn(message);
      // close() can run while the turn is yielded.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (this.#closed) return;
    }
  }

  async *#turn(message: SDKUserMessage): AsyncGenerator<SDKMessage> {
    const began = Date.now();
    if (this.#key === null) {
      yield this.#result(began, undefined, 0, this.#refusal);
      return;
    }
    const start = this.#history.length;
    this.#pushUser(contentOf(message));
    const abort = new AbortController();
    this.#abort = abort;
    const usage: Usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } as Usage;
    let turns = 0;
    let failure: string | null = null;
    try {
      const client = new Anthropic({ apiKey: this.#key });
      for (;;) {
        const spent = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + usage.output_tokens;
        if (turns >= this.#limits.maxTurns || spent >= this.#limits.maxTokens) {
          failure = `Stopped after ${String(turns)} turns and ${String(spent)} tokens, this prompt's cap (${liteMaxTurnsEnvVar}=${String(this.#limits.maxTurns)}, ${liteMaxTokensEnvVar}=${String(this.#limits.maxTokens)}).`;
          break;
        }
        turns++;
        const stream = client.messages.stream(
          { model: this.#model, max_tokens: this.#limits.maxReplyTokens, system: this.#system(), tools: liteTools, messages: withCacheBreakpoint(this.#history) },
          { signal: abort.signal },
        );
        for await (const event of stream) {
          if (this.#closed) return;
          yield { type: "stream_event", ...envelope(this.#session), event } as unknown as SDKMessage;
        }
        const reply = await stream.finalMessage();
        usage.input_tokens += reply.usage.input_tokens;
        usage.output_tokens += reply.usage.output_tokens;
        usage.cache_read_input_tokens = (usage.cache_read_input_tokens ?? 0) + (reply.usage.cache_read_input_tokens ?? 0);
        usage.cache_creation_input_tokens = (usage.cache_creation_input_tokens ?? 0) + (reply.usage.cache_creation_input_tokens ?? 0);
        yield { type: "assistant", ...envelope(this.#session), message: reply } as unknown as SDKMessage;
        const calls = reply.content.filter((block): block is ToolUseBlock => block.type === "tool_use");
        this.#history.push({
          role: "assistant",
          content: reply.content.flatMap((block): (TextBlockParam | ToolUseBlockParam)[] =>
            block.type === "text"
              ? [{ type: "text", text: block.text }]
              : block.type === "tool_use"
                ? [{ type: "tool_use", id: block.id, name: block.name, input: block.input }]
                : [],
          ),
        });
        if (calls.length > 0 && reply.stop_reason !== "tool_use") {
          // A reply cut off mid-call (max_tokens) still names its tool_use blocks; each needs a tool_result after it or the API
          // refuses every later turn of this chat (bughunt M.ORCH-T5465). None was run.
          this.#history.push({
            role: "user",
            content: calls.map((call): ToolResultBlockParam => ({
              type: "tool_result",
              tool_use_id: call.id,
              content: `Not run: the reply stopped (${String(reply.stop_reason)}) before this call was complete.`,
              is_error: true,
            })),
          });
          break;
        }
        if (reply.stop_reason !== "tool_use" || calls.length === 0) break;
        const results: ToolResultBlockParam[] = [];
        for (const call of calls) {
          const outcome = abort.signal.aborted
            ? { text: "Interrupted.", isError: true }
            : await this.#call(call.name, (call.input ?? {}) as Record<string, unknown>, call.id, abort.signal);
          const block: ToolResultBlockParam = { type: "tool_result", tool_use_id: call.id, content: outcome.text, is_error: outcome.isError };
          results.push(block);
          if (!this.#closed) yield toolResult(this.#session, block);
        }
        this.#history.push({ role: "user", content: results });
        if (abort.signal.aborted) {
          failure = "Interrupted.";
          break;
        }
      }
    } catch (error) {
      failure = abort.signal.aborted ? "Interrupted." : error instanceof Error ? error.message : String(error);
    } finally {
      this.#abort = undefined;
    }
    if (failure !== null && this.#history.length === start + 1) this.#history.length = start;
    this.#save();
    if (this.#closed) return;
    yield this.#result(began, usage, turns, failure);
  }

  /** Appends a user turn, joining it to a user turn the history already ends on (a prompt stopped after its tool results). */
  #pushUser(content: ContentBlockParam[]): void {
    const last = this.#history.at(-1);
    if (last?.role === "user") {
      const before: ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
      this.#history[this.#history.length - 1] = { role: "user", content: [...before, ...content] };
    } else this.#history.push({ role: "user", content });
  }

  /** Whether the permission mode lets `name` run on `target` without asking. */
  #unasked(name: string, target: string | undefined): boolean {
    if (this.#mode === "bypassPermissions") return true;
    const here = target !== undefined && inside(this.#cwd, target);
    if (readOnlyTools.has(name)) return here;
    return this.#mode === "acceptEdits" && editTools.has(name) && here;
  }

  /** Runs one tool call, asking the chat's `canUseTool` first unless the permission mode lets it run. */
  async #call(name: string, input: Record<string, unknown>, id: string, signal: AbortSignal): Promise<ToolOutcome> {
    let run = input;
    if (!this.#unasked(name, pathOfCall(this.#cwd, name, input))) {
      if (this.#mode === "plan" && !readOnlyTools.has(name)) return { text: "Plan mode: only reading tools run. Say what you would do instead.", isError: true };
      if (this.#canUseTool === undefined) return { text: `${name} was not run: this chat cannot ask the person.`, isError: true };
      const decision = await this.#canUseTool(name, input, { signal, toolUseID: id, requestId: randomUUID(), suggestions: [] }).catch(() => null);
      if (decision?.behavior !== "allow") return { text: decision?.message ?? "The person denied this tool.", isError: true };
      run = decision.updatedInput ?? input;
    }
    return runLiteTool(this.#cwd, name, run, signal);
  }

  #result(began: number, usage: Usage | undefined, turns: number, error: string | null): SDKMessage {
    const base = {
      type: "result",
      ...envelope(this.#session),
      duration_ms: Date.now() - began,
      duration_api_ms: 0,
      num_turns: turns,
      total_cost_usd: 0,
      stop_reason: error === null ? "end_turn" : null,
      usage: {
        input_tokens: usage?.input_tokens ?? 0,
        output_tokens: usage?.output_tokens ?? 0,
        cache_read_input_tokens: usage?.cache_read_input_tokens ?? 0,
        cache_creation_input_tokens: usage?.cache_creation_input_tokens ?? 0,
      },
      modelUsage: {},
      permission_denials: [],
    };
    return (error === null
      ? { ...base, subtype: "success", is_error: false, result: "" }
      : { ...base, subtype: "error_during_execution", is_error: true, errors: [error] }) as unknown as SDKMessage;
  }

  close(): void {
    this.#closed = true;
    this.#abort?.abort();
  }

  interrupt(): Promise<undefined> {
    this.#abort?.abort();
    return Promise.resolve(undefined);
  }

  setPermissionMode(mode: Parameters<NonNullable<ChatQuery["setPermissionMode"]>>[0]): Promise<undefined> {
    this.#mode = mode;
    return Promise.resolve(undefined);
  }

  setModel(model?: string): Promise<void> {
    this.#model = model ?? liteDefaultModel;
    return Promise.resolve();
  }

  supportedModels(): ReturnType<ChatQuery["supportedModels"]> {
    return Promise.resolve([]);
  }

  supportedCommands(): ReturnType<ChatQuery["supportedCommands"]> {
    return Promise.resolve([]);
  }
}
