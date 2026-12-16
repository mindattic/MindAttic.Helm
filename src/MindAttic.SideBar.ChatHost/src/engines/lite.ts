import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { ContentBlockParam, MessageParam, TextBlockParam, Usage } from "@anthropic-ai/sdk/resources/messages";
import type { Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { ChatQuery, QueryFn } from "../sessions/ChatSession.js";
import { userOnlyDirMode, userOnlyFileMode } from "../paths.js";

/**
 * ChatHost's lite engine (M.ORCH-T5342): a chat run in process on the Messages API, no claude.exe. Each message is one
 * streamed Messages call over the whole conversation, its stream events and final message handed on in the Agent SDK's
 * shapes, so the one normaliser makes the same chat events as for a Claude chat. The system prompt and the last history
 * block carry cache_control, so each turn reads the conversation before it from the prompt cache. Text only: no tools yet
 * (M.ORCH-T5343).
 *
 * It bills the MindAttic.Vault API key alone: it runs only on a launch UiHost made for the API key (billing `api`, the key
 * as ANTHROPIC_API_KEY) and refuses any other, never reading a login's OAuth token. A chat's history is saved per session
 * in `dir`, so a restarted or reopened chat resumes it.
 */

/** The provider key a lite chat carries. */
export const liteProvider = "Lite";

/** The model a lite chat runs when it names none. */
export const liteDefaultModel = "claude-sonnet-5-5";

/** The most a lite reply may run to. */
const maxTokens = 16000;

/** The billing UiHost's launch names for the Vault's API key (Core's BillingModes.Api), in MINDATTIC_CLAUDE_BILLING. */
const apiBilling = "api";
const billingVariable = "MINDATTIC_CLAUDE_BILLING";

const refusal =
  "The lite engine runs only on the MindAttic.Vault API key (the API key login); this chat's login bills a Claude subscription, so it was refused.";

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

/** The lite engine as a `QueryFn`, saving each session's history as `{session}.json` in `dir`. */
export function liteQuery(dir: string): QueryFn {
  return ({ prompt, options }) => new LiteQuery(dir, prompt, options);
}

class LiteQuery implements ChatQuery {
  readonly #dir: string;
  readonly #prompt: AsyncIterable<SDKUserMessage>;
  readonly #cwd: string;
  readonly #key: string | null;
  readonly #session: string;
  readonly #history: MessageParam[];
  #model: string;
  #mode: string | undefined;
  #abort: AbortController | undefined;
  #closed = false;
  #announced = false;

  constructor(dir: string, prompt: AsyncIterable<SDKUserMessage>, options: Options) {
    this.#dir = dir;
    this.#prompt = prompt;
    this.#cwd = options.cwd ?? process.cwd();
    const env = options.env ?? {};
    const key = env.ANTHROPIC_API_KEY;
    this.#key = env[billingVariable] === apiBilling && key !== undefined && key !== "" ? key : null;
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
        text: `You are Claude, chatting with the user in MindAttic SideBar. The chat's working folder is ${this.#cwd}. You have no tools: answer in text.`,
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
          tools: [],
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
      yield this.#result(began, undefined, refusal);
      return;
    }
    this.#history.push({ role: "user", content: contentOf(message) });
    const abort = new AbortController();
    this.#abort = abort;
    let usage: Usage | undefined;
    let failure: string | null = null;
    try {
      const client = new Anthropic({ apiKey: this.#key });
      const stream = client.messages.stream(
        { model: this.#model, max_tokens: maxTokens, system: this.#system(), messages: withCacheBreakpoint(this.#history) },
        { signal: abort.signal },
      );
      for await (const event of stream) {
        if (this.#closed) return;
        yield { type: "stream_event", ...envelope(this.#session), event } as unknown as SDKMessage;
      }
      const reply = await stream.finalMessage();
      usage = reply.usage;
      yield { type: "assistant", ...envelope(this.#session), message: reply } as unknown as SDKMessage;
      this.#history.push({ role: "assistant", content: reply.content.flatMap((block) => (block.type === "text" ? [{ type: "text" as const, text: block.text }] : [])) });
    } catch (error) {
      failure = abort.signal.aborted ? "Interrupted." : error instanceof Error ? error.message : String(error);
    } finally {
      this.#abort = undefined;
    }
    if (failure !== null) this.#history.pop();
    this.#save();
    if (this.#closed) return;
    yield this.#result(began, usage, failure);
  }

  #result(began: number, usage: Usage | undefined, error: string | null): SDKMessage {
    const base = {
      type: "result",
      ...envelope(this.#session),
      duration_ms: Date.now() - began,
      duration_api_ms: 0,
      num_turns: 1,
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
