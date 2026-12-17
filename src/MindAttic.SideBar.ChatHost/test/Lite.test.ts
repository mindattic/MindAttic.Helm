import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liteLimits, liteMaxReplyTokensEnvVar, liteQuery, type LiteLimits } from "../src/engines/lite.js";
import { startLiteStub, type LiteStub, type StubReply } from "./liteStub.js";

const apiEnv = { MINDATTIC_CLAUDE_BILLING: "api", ANTHROPIC_API_KEY: "sk-ant-dummy" };
const limits: LiteLimits = { maxTurns: 5, maxTokens: 1_000_000, maxReplyTokens: 777 };

const userMessage = (text: string): SDKUserMessage =>
  ({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, session_id: "" }) as unknown as SDKUserMessage;

function* prompts(...texts: string[]): Generator<SDKUserMessage> {
  for (const text of texts) yield userMessage(text);
}

async function run(dir: string, texts: string[], options: Partial<Options>, lim: LiteLimits = limits): Promise<SDKMessage[]> {
  const query = liteQuery(dir, lim)({ prompt: prompts(...texts) as unknown as AsyncIterable<SDKUserMessage>, options: { cwd: dir, ...options } });
  const seen: SDKMessage[] = [];
  for await (const message of query) seen.push(message);
  return seen;
}

function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item ${String(index)}`);
  return item;
}

const sessionOf = (messages: SDKMessage[]): string => (messages[0] as unknown as { session_id: string }).session_id;
const results = (messages: SDKMessage[]) => messages.filter((m) => m.type === "result") as unknown as { subtype: string; is_error: boolean; errors?: string[] }[];

describe("The lite engine", () => {
  let dir: string;
  let stub: LiteStub | undefined;
  const saved = { base: process.env.ANTHROPIC_BASE_URL, key: process.env.ANTHROPIC_API_KEY, oauth: process.env.CLAUDE_CODE_OAUTH_TOKEN };

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "lite-test-"));
  });

  afterEach(async () => {
    await stub?.close();
    stub = undefined;
    for (const [name, value] of [["ANTHROPIC_BASE_URL", saved.base], ["ANTHROPIC_API_KEY", saved.key], ["CLAUDE_CODE_OAUTH_TOKEN", saved.oauth]] as const) {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  async function serve(...replies: StubReply[]): Promise<LiteStub> {
    stub = await startLiteStub(replies);
    process.env.ANTHROPIC_BASE_URL = stub.url;
    return stub;
  }

  it("refuses without api billing and an API key, and never reads CLAUDE_CODE_OAUTH_TOKEN", async () => {
    const s = await serve({ text: "hi" });
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "oauth-token-must-not-be-used";
    const cases: Record<string, string>[] = [
      { MINDATTIC_CLAUDE_BILLING: "token", ANTHROPIC_API_KEY: "sk-ant-dummy" },
      { MINDATTIC_CLAUDE_BILLING: "api" },
      { MINDATTIC_CLAUDE_BILLING: "api", ANTHROPIC_API_KEY: "" },
      { ANTHROPIC_API_KEY: "sk-ant-dummy" },
      { MINDATTIC_CLAUDE_BILLING: "subscription", CLAUDE_CODE_OAUTH_TOKEN: "oauth-token-must-not-be-used" },
    ];
    for (const env of cases) {
      const out = await run(dir, ["hello"], { env });
      const result = nth(results(out), 0);
      expect(result.is_error).toBe(true);
      expect(result.subtype).toBe("error_during_execution");
      expect(result.errors?.[0]).toContain("API key");
    }
    expect(s.requests).toHaveLength(0);
  });

  it("sends the API key it was given, not the process's environment's", async () => {
    const s = await serve({ text: "hi" });
    process.env.ANTHROPIC_API_KEY = "sk-from-process-env";
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "oauth-token-must-not-be-used";
    await run(dir, ["hello"], { env: apiEnv });
    expect(s.requests).toHaveLength(1);
    // The SDK (1.22) carries an apiKey as a bearer token; older ones as x-api-key. Either way it is the given key.
    const sent = nth(s.requests, 0).headers;
    expect(sent["x-api-key"] ?? sent.authorization?.replace(/^Bearer /, "")).toBe("sk-ant-dummy");
    expect(JSON.stringify(nth(s.requests, 0).headers)).not.toContain("oauth-token-must-not-be-used");
  });

  it("emits init, stream_event, assistant and result messages for a turn", async () => {
    await serve({ text: "Hello there" });
    const out = await run(dir, ["hello"], { env: apiEnv, model: "claude-test-model" });
    const kinds = out.map((m) => m.type);
    expect(kinds[0]).toBe("system");
    expect(out[0]).toMatchObject({ subtype: "init", model: "claude-test-model", cwd: dir });
    expect(kinds).toContain("stream_event");
    expect(kinds).toContain("assistant");
    expect(kinds.at(-1)).toBe("result");
    const assistant = out.find((m) => m.type === "assistant") as unknown as { message: { content: { type: string; text: string }[] } };
    expect(nth(assistant.message.content, 0).text).toBe("Hello there");
    expect(nth(results(out), 0)).toMatchObject({ subtype: "success", is_error: false });
    const events = out.filter((m) => m.type === "stream_event").map((m) => (m as unknown as { event: { type: string } }).event.type);
    expect(events).toContain("content_block_delta");
  });

  it("puts cache_control on the system prompt and on the last block of the history", async () => {
    const s = await serve({ text: "one" }, { text: "two" });
    await run(dir, ["first", "second"], { env: apiEnv });
    expect(s.requests).toHaveLength(2);
    for (const request of s.requests) {
      expect(request.body.system.at(-1)?.cache_control).toEqual({ type: "ephemeral" });
      const last = request.body.messages.at(-1);
      const blocks = typeof last?.content === "string" ? [] : (last?.content ?? []);
      expect(blocks.at(-1)?.cache_control).toEqual({ type: "ephemeral" });
      const earlier = request.body.messages.slice(0, -1).flatMap((m) => (typeof m.content === "string" ? [] : m.content));
      expect(earlier.some((b) => b.cache_control !== undefined)).toBe(false);
    }
    expect(nth(s.requests, 1).body.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("saves a session's history and resumes it", async () => {
    const s = await serve({ text: "first reply" }, { text: "second reply" });
    const first = await run(dir, ["remember seven"], { env: apiEnv });
    const session = sessionOf(first);
    const saved = JSON.parse(readFileSync(path.join(dir, `${session}.json`), "utf8")) as { role: string }[];
    expect(saved.map((m) => m.role)).toEqual(["user", "assistant"]);

    const second = await run(dir, ["what number"], { env: apiEnv, resume: session });
    expect(sessionOf(second)).toBe(session);
    const sent = nth(s.requests, 1).body.messages;
    expect(sent.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(nth(sent, 0))).toContain("remember seven");
    expect(JSON.stringify(nth(sent, 1))).toContain("first reply");
    expect(JSON.stringify(nth(sent, 2))).toContain("what number");
  });

  it("drops a failed turn so the roles still alternate", async () => {
    const s = await serve({ text: "good" }, { status: 400 }, { text: "good again" });
    const first = await run(dir, ["one"], { env: apiEnv });
    const session = sessionOf(first);

    const failed = await run(dir, ["two"], { env: apiEnv, resume: session });
    const result = nth(results(failed), 0);
    expect(result.is_error).toBe(true);
    const afterFail = JSON.parse(readFileSync(path.join(dir, `${session}.json`), "utf8")) as { role: string }[];
    expect(afterFail.map((m) => m.role)).toEqual(["user", "assistant"]);

    await run(dir, ["three"], { env: apiEnv, resume: session });
    const roles = nth(s.requests, 2).body.messages.map((m) => m.role);
    expect(roles).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(nth(s.requests, 2).body.messages)).not.toContain("two");
  });

  it("honours MINDATTIC_LITE_MAX_REPLY_TOKENS as each call's max_tokens", async () => {
    const s = await serve({ text: "short" });
    const lim = liteLimits({ [liteMaxReplyTokensEnvVar]: "123" });
    expect(lim.maxReplyTokens).toBe(123);
    await run(dir, ["hello"], { env: apiEnv }, lim);
    expect(nth(s.requests, 0).body.max_tokens).toBe(123);
  });

  it("falls back to the default reply cap when the setting is not a positive number", () => {
    const fallback = liteLimits({}).maxReplyTokens;
    expect(liteLimits({ [liteMaxReplyTokensEnvVar]: "0" }).maxReplyTokens).toBe(fallback);
    expect(liteLimits({ [liteMaxReplyTokensEnvVar]: "lots" }).maxReplyTokens).toBe(fallback);
  });
});
