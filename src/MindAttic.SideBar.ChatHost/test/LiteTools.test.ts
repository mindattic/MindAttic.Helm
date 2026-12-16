import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CanUseTool, Options, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liteLimits, liteQuery, type LiteLimits } from "../src/engines/lite.js";
import { saying, startStub, toolCalls, type Stub, type StubScript } from "./liteToolsStub.js";

const dirs: string[] = [];
const tempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "litetools-"));
  dirs.push(dir);
  return dir;
};

let stub: Stub | undefined;
let savedBase: string | undefined;
beforeEach(() => {
  savedBase = process.env.ANTHROPIC_BASE_URL;
});
afterEach(async () => {
  await stub?.close();
  stub = undefined;
  if (savedBase === undefined) delete process.env.ANTHROPIC_BASE_URL;
  else process.env.ANTHROPIC_BASE_URL = savedBase;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

const limits: LiteLimits = { maxTurns: 20, maxTokens: 1_000_000, maxReplyTokens: 1000 };

interface Run {
  readonly cwd: string;
  readonly messages: SDKMessage[];
  /** The tool_result blocks the engine handed on, by tool_use id. */
  readonly results: Map<string, { text: string; isError: boolean }>;
  readonly result: Record<string, unknown>;
}

interface RunOptions {
  readonly mode?: Options["permissionMode"];
  readonly canUseTool?: CanUseTool;
  readonly limits?: LiteLimits;
  readonly cwd?: string;
  /** Called with the query once it exists, to interrupt it. */
  readonly onQuery?: (query: { interrupt(): Promise<unknown> }) => void;
}

async function run(script: StubScript, options: RunOptions = {}): Promise<Run> {
  stub = await startStub(script);
  process.env.ANTHROPIC_BASE_URL = stub.url;
  const cwd = options.cwd ?? tempDir();
  const prompt = (async function* (): AsyncGenerator<SDKUserMessage> {
    await Promise.resolve();
    yield { type: "user", message: { role: "user", content: "go" }, parent_tool_use_id: null } as unknown as SDKUserMessage;
  })();
  const query = liteQuery(tempDir(), options.limits ?? limits)({
    prompt,
    options: {
      cwd,
      permissionMode: options.mode ?? "default",
      canUseTool: options.canUseTool,
      env: { MINDATTIC_CLAUDE_BILLING: "api", ANTHROPIC_API_KEY: "sk-test" },
    },
  });
  options.onQuery?.(query);
  const messages: SDKMessage[] = [];
  for await (const message of query) messages.push(message);
  const results = new Map<string, { text: string; isError: boolean }>();
  for (const message of messages) {
    if (message.type !== "user") continue;
    for (const block of message.message.content as unknown as Record<string, unknown>[]) {
      if (block.type === "tool_result") {
        results.set(block.tool_use_id as string, { text: block.content as string, isError: block.is_error === true });
      }
    }
  }
  const result = messages.find((m) => m.type === "result") as unknown as Record<string, unknown>;
  return { cwd, messages, results, result };
}

/** Runs one tool call to completion and returns its outcome. */
async function one(name: string, input: Record<string, unknown>, options: RunOptions = {}): Promise<{ text: string; isError: boolean; cwd: string }> {
  const ran = await run([toolCalls({ id: "t1", name, input }), saying("done")], { mode: "bypassPermissions", ...options });
  const outcome = ran.results.get("t1");
  expect(outcome).toBeDefined();
  return { text: outcome?.text ?? "", isError: outcome?.isError ?? true, cwd: ran.cwd };
}

describe("lite tools", () => {
  it("Read numbers lines, honours offset and limit, and reports a missing file", async () => {
    const cwd = tempDir();
    fs.writeFileSync(path.join(cwd, "a.txt"), "one\ntwo\nthree\nfour\n");
    const all = await one("Read", { file_path: "a.txt" }, { cwd });
    expect(all.isError).toBe(false);
    expect(all.text.split("\n").slice(0, 3)).toEqual(["1\tone", "2\ttwo", "3\tthree"]);
    const part = await one("Read", { file_path: "a.txt", offset: 2, limit: 2 }, { cwd });
    expect(part.text).toBe("2\ttwo\n3\tthree");
    const past = await one("Read", { file_path: "a.txt", offset: 99 }, { cwd });
    expect(past.isError).toBe(false);
    expect(past.text).toContain("none from line 99");
    const missing = await one("Read", { file_path: "nope.txt" }, { cwd });
    expect(missing.isError).toBe(true);
    expect(missing.text).toContain("ENOENT");
  });

  it("Read, Write and Edit resolve a relative path in the working folder", async () => {
    const cwd = tempDir();
    await one("Write", { file_path: "sub/deep/new.txt", content: "hello" }, { cwd });
    expect(fs.readFileSync(path.join(cwd, "sub", "deep", "new.txt"), "utf8")).toBe("hello");
    const read = await one("Read", { file_path: "sub/deep/new.txt" }, { cwd });
    expect(read.text).toBe("1\thello");
    await one("Edit", { file_path: "sub/deep/new.txt", old_string: "hello", new_string: "bye" }, { cwd });
    expect(fs.readFileSync(path.join(cwd, "sub", "deep", "new.txt"), "utf8")).toBe("bye");
  });

  it("Write says what it wrote and replaces an existing file whole", async () => {
    const cwd = tempDir();
    fs.writeFileSync(path.join(cwd, "w.txt"), "old old old");
    const out = await one("Write", { file_path: "w.txt", content: "fresh" }, { cwd });
    expect(out.isError).toBe(false);
    expect(out.text).toBe(`Wrote ${path.join(cwd, "w.txt")}.`);
    expect(fs.readFileSync(path.join(cwd, "w.txt"), "utf8")).toBe("fresh");
    const bad = await one("Write", { file_path: "w.txt" }, { cwd });
    expect(bad.isError).toBe(true);
    expect(bad.text).toBe("file_path and content are required.");
  });

  it("Edit replaces once, refuses an ambiguous or absent old_string, and replaces all on request", async () => {
    const cwd = tempDir();
    const file = path.join(cwd, "e.txt");
    fs.writeFileSync(file, "cat dog cat");
    const ambiguous = await one("Edit", { file_path: "e.txt", old_string: "cat", new_string: "cow" }, { cwd });
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.text).toContain("occurs 2 times");
    expect(fs.readFileSync(file, "utf8")).toBe("cat dog cat");
    const absent = await one("Edit", { file_path: "e.txt", old_string: "bird", new_string: "cow" }, { cwd });
    expect(absent.isError).toBe(true);
    expect(absent.text).toContain("was not found");
    const same = await one("Edit", { file_path: "e.txt", old_string: "cat", new_string: "cat" }, { cwd });
    expect(same.isError).toBe(true);
    const all = await one("Edit", { file_path: "e.txt", old_string: "cat", new_string: "cow", replace_all: true }, { cwd });
    expect(all.isError).toBe(false);
    expect(all.text).toContain("2 replacements");
    expect(fs.readFileSync(file, "utf8")).toBe("cow dog cow");
    const single = await one("Edit", { file_path: "e.txt", old_string: "dog", new_string: "$& pup" }, { cwd });
    expect(single.isError).toBe(false);
    expect(fs.readFileSync(file, "utf8")).toBe("cow $& pup cow");
  });

  it("Bash runs in the working folder and returns its output, and a failing command is an error", async () => {
    const cwd = tempDir();
    const where = await one("Bash", { command: 'node -p "process.cwd()"' }, { cwd });
    expect(where.isError).toBe(false);
    expect(fs.realpathSync(where.text.trim())).toBe(fs.realpathSync(cwd));
    const quiet = await one("Bash", { command: 'node -e ""' }, { cwd });
    expect(quiet).toMatchObject({ text: "(no output)", isError: false });
    const failing = await one("Bash", { command: 'node -e "console.log(\'before\'); process.exitCode=3"' }, { cwd });
    expect(failing.isError).toBe(true);
    expect(failing.text).toContain("before");
    expect(failing.text).toContain("Exit code 3");
    const empty = await one("Bash", { command: "" }, { cwd });
    expect(empty).toMatchObject({ text: "command is required.", isError: true });
  });

  it("Glob lists matching files, newest first, and says when there are none", async () => {
    const cwd = tempDir();
    fs.mkdirSync(path.join(cwd, "src"));
    fs.mkdirSync(path.join(cwd, "node_modules"));
    const older = path.join(cwd, "src", "older.ts");
    const newer = path.join(cwd, "src", "newer.ts");
    fs.writeFileSync(older, "");
    fs.writeFileSync(newer, "");
    fs.utimesSync(older, new Date(2020, 0, 1), new Date(2020, 0, 1));
    fs.writeFileSync(path.join(cwd, "src", "skip.md"), "");
    fs.writeFileSync(path.join(cwd, "node_modules", "dep.ts"), "");
    const found = await one("Glob", { pattern: "**/*.ts" }, { cwd });
    expect(found.isError).toBe(false);
    expect(found.text.split("\n")).toEqual([newer, older]);
    const scoped = await one("Glob", { pattern: "*.ts", path: "src" }, { cwd });
    expect(scoped.text.split("\n")).toEqual([newer, older]);
    const none = await one("Glob", { pattern: "**/*.cs" }, { cwd });
    expect(none).toMatchObject({ text: "No files found.", isError: false });
    const bad = await one("Glob", {}, { cwd });
    expect(bad).toMatchObject({ text: "pattern is required.", isError: true });
  });

  it("Grep finds files, lines and counts, honours -i, glob and head_limit, and reports a bad pattern", async () => {
    const cwd = tempDir();
    const a = path.join(cwd, "a.ts");
    const b = path.join(cwd, "b.md");
    fs.writeFileSync(a, "Alpha\nbeta\nalpha again\n");
    fs.writeFileSync(b, "alpha in docs\n");
    const files = await one("Grep", { pattern: "alpha" }, { cwd });
    expect(files.text.split("\n").sort()).toEqual([a, b].sort());
    const content = await one("Grep", { pattern: "alpha", output_mode: "content", glob: "*.ts" }, { cwd });
    expect(content.text).toBe(`${a}:3:alpha again`);
    const folded = await one("Grep", { pattern: "alpha", output_mode: "count", "-i": true, path: "a.ts" }, { cwd });
    expect(folded.text).toBe(`${a}:2`);
    const limited = await one("Grep", { pattern: "alpha", output_mode: "content", "-i": true, path: "a.ts", head_limit: 1 }, { cwd });
    expect(limited.text.split("\n")).toHaveLength(1);
    const none = await one("Grep", { pattern: "zzz" }, { cwd });
    expect(none).toMatchObject({ text: "No matches found.", isError: false });
    const bad = await one("Grep", { pattern: "(" }, { cwd });
    expect(bad.isError).toBe(true);
  });

  it("an unknown tool comes back as an error result, and the chat goes on", async () => {
    const ran = await run([toolCalls({ id: "t1", name: "Teleport", input: {} }), saying("ok")], { mode: "bypassPermissions" });
    expect(ran.results.get("t1")).toEqual({ text: "There is no tool named Teleport.", isError: true });
    expect(ran.result.subtype).toBe("success");
  });

  it("sends each tool result back to the model in its next request", async () => {
    const cwd = tempDir();
    fs.writeFileSync(path.join(cwd, "a.txt"), "content");
    await run([toolCalls({ id: "t1", name: "Read", input: { file_path: "a.txt" } }), saying("done")], { mode: "bypassPermissions", cwd });
    const second = stub?.requests[1]?.messages as { role: string; content: Record<string, unknown>[] }[];
    const last = second[second.length - 1];
    expect(last?.role).toBe("user");
    expect(last?.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1", content: "1\tcontent" });
  });
});

describe("lite permission modes", () => {
  const outside = (): string => path.join(tempDir(), "outside.txt");

  /** A canUseTool that records its asks and answers `answer`. */
  const asking = (answer: Awaited<ReturnType<CanUseTool>>): { asked: string[]; canUseTool: CanUseTool } => {
    const asked: string[] = [];
    return {
      asked,
      canUseTool: (name) => {
        asked.push(name);
        return Promise.resolve(answer);
      },
    };
  };

  it("default runs an in-folder look unasked and asks for anything else", async () => {
    const cwd = tempDir();
    fs.writeFileSync(path.join(cwd, "a.txt"), "x");
    const far = outside();
    fs.writeFileSync(far, "far");
    const { asked, canUseTool } = asking({ behavior: "deny", message: "No thanks." });
    const ran = await run(
      [
        toolCalls(
          { id: "read", name: "Read", input: { file_path: "a.txt" } },
          { id: "glob", name: "Glob", input: { pattern: "*" } },
          { id: "grep", name: "Grep", input: { pattern: "x" } },
          { id: "readfar", name: "Read", input: { file_path: far } },
          { id: "write", name: "Write", input: { file_path: "b.txt", content: "y" } },
          { id: "edit", name: "Edit", input: { file_path: "a.txt", old_string: "x", new_string: "z" } },
          { id: "bash", name: "Bash", input: { command: "echo hi" } },
        ),
        saying("done"),
      ],
      { cwd, canUseTool },
    );
    expect(asked).toEqual(["Read", "Write", "Edit", "Bash"]);
    expect(ran.results.get("read")?.isError).toBe(false);
    expect(ran.results.get("glob")?.isError).toBe(false);
    expect(ran.results.get("grep")?.isError).toBe(false);
    for (const id of ["readfar", "write", "edit", "bash"]) expect(ran.results.get(id)).toEqual({ text: "No thanks.", isError: true });
    expect(fs.existsSync(path.join(cwd, "b.txt"))).toBe(false);
    expect(fs.readFileSync(path.join(cwd, "a.txt"), "utf8")).toBe("x");
  });

  it("an allowed ask runs the tool, with updatedInput in place of the model's input", async () => {
    const cwd = tempDir();
    const { asked, canUseTool } = asking({ behavior: "allow", updatedInput: { file_path: "changed.txt", content: "from the person" } });
    const ran = await run([toolCalls({ id: "w", name: "Write", input: { file_path: "asked.txt", content: "from the model" } }), saying("done")], { cwd, canUseTool });
    expect(asked).toEqual(["Write"]);
    expect(ran.results.get("w")?.isError).toBe(false);
    expect(fs.existsSync(path.join(cwd, "asked.txt"))).toBe(false);
    expect(fs.readFileSync(path.join(cwd, "changed.txt"), "utf8")).toBe("from the person");
  });

  it("an allowed ask without updatedInput runs the model's input", async () => {
    const cwd = tempDir();
    const { canUseTool } = asking({ behavior: "allow" });
    await run([toolCalls({ id: "w", name: "Write", input: { file_path: "asked.txt", content: "from the model" } }), saying("done")], { cwd, canUseTool });
    expect(fs.readFileSync(path.join(cwd, "asked.txt"), "utf8")).toBe("from the model");
  });

  it("a denial, or a throwing canUseTool, is an error result", async () => {
    const denied = await run([toolCalls({ id: "b", name: "Bash", input: { command: "echo hi" } }), saying("done")], { canUseTool: asking({ behavior: "deny", message: "" }).canUseTool });
    expect(denied.results.get("b")?.isError).toBe(true);
    const throwing = await run([toolCalls({ id: "b", name: "Bash", input: { command: "echo hi" } }), saying("done")], {
      canUseTool: () => Promise.reject(new Error("gone")),
    });
    expect(throwing.results.get("b")).toEqual({ text: "The person denied this tool.", isError: true });
  });

  it("with nobody to ask, a tool that needs asking is not run", async () => {
    const ran = await run([toolCalls({ id: "b", name: "Bash", input: { command: "echo hi" } }), saying("done")], {});
    expect(ran.results.get("b")).toEqual({ text: "Bash was not run: this chat cannot ask the person.", isError: true });
  });

  it("acceptEdits runs Write and Edit in the folder unasked, but still asks for Bash and for files outside it", async () => {
    const cwd = tempDir();
    fs.writeFileSync(path.join(cwd, "a.txt"), "x");
    const far = outside();
    const { asked, canUseTool } = asking({ behavior: "deny", message: "No." });
    const ran = await run(
      [
        toolCalls(
          { id: "write", name: "Write", input: { file_path: "b.txt", content: "y" } },
          { id: "edit", name: "Edit", input: { file_path: "a.txt", old_string: "x", new_string: "z" } },
          { id: "far", name: "Write", input: { file_path: far, content: "y" } },
          { id: "bash", name: "Bash", input: { command: "echo hi" } },
        ),
        saying("done"),
      ],
      { cwd, mode: "acceptEdits", canUseTool },
    );
    expect(asked).toEqual(["Write", "Bash"]);
    expect(ran.results.get("write")?.isError).toBe(false);
    expect(ran.results.get("edit")?.isError).toBe(false);
    expect(fs.readFileSync(path.join(cwd, "a.txt"), "utf8")).toBe("z");
    expect(fs.existsSync(far)).toBe(false);
    expect(ran.results.get("far")?.isError).toBe(true);
    expect(ran.results.get("bash")?.isError).toBe(true);
  });

  it("plan runs looks, refuses writes and Bash without asking, and still asks about a look outside the folder", async () => {
    const cwd = tempDir();
    fs.writeFileSync(path.join(cwd, "a.txt"), "x");
    const far = outside();
    fs.writeFileSync(far, "far");
    const { asked, canUseTool } = asking({ behavior: "allow" });
    const ran = await run(
      [
        toolCalls(
          { id: "read", name: "Read", input: { file_path: "a.txt" } },
          { id: "write", name: "Write", input: { file_path: "b.txt", content: "y" } },
          { id: "edit", name: "Edit", input: { file_path: "a.txt", old_string: "x", new_string: "z" } },
          { id: "bash", name: "Bash", input: { command: "echo hi" } },
          { id: "far", name: "Read", input: { file_path: far } },
        ),
        saying("done"),
      ],
      { cwd, mode: "plan", canUseTool },
    );
    expect(ran.results.get("read")?.isError).toBe(false);
    for (const id of ["write", "edit", "bash"]) {
      const outcome = ran.results.get(id);
      expect(outcome?.isError).toBe(true);
      expect(outcome?.text).toContain("Plan mode");
    }
    expect(asked).toEqual(["Read"]);
    expect(ran.results.get("far")?.isError).toBe(false);
    expect(fs.existsSync(path.join(cwd, "b.txt"))).toBe(false);
    expect(fs.readFileSync(path.join(cwd, "a.txt"), "utf8")).toBe("x");
  });

  it("bypassPermissions runs everything unasked, inside the folder or out", async () => {
    const cwd = tempDir();
    const far = outside();
    const { asked, canUseTool } = asking({ behavior: "deny", message: "No." });
    const ran = await run(
      [
        toolCalls(
          { id: "write", name: "Write", input: { file_path: far, content: "far" } },
          { id: "read", name: "Read", input: { file_path: far } },
          { id: "bash", name: "Bash", input: { command: "echo hi" } },
        ),
        saying("done"),
      ],
      { cwd, mode: "bypassPermissions", canUseTool },
    );
    expect(asked).toEqual([]);
    expect(fs.readFileSync(far, "utf8")).toBe("far");
    expect(ran.results.get("read")?.text).toBe("1\tfar");
    expect(ran.results.get("bash")?.text).toContain("hi");
  });
});

describe("lite interrupt", () => {
  it("answers every tool_use outstanding, so the history can go on", async () => {
    let query: { interrupt(): Promise<unknown> } | undefined;
    const canUseTool: CanUseTool = (_name, _input, options) =>
      new Promise((resolve) => {
        options.signal.addEventListener("abort", () => {
          resolve({ behavior: "deny", message: "Stopped." });
        });
        setTimeout(() => {
          void query?.interrupt();
        }, 20);
      });
    const ran = await run(
      [
        toolCalls(
          { id: "first", name: "Bash", input: { command: "echo one" } },
          { id: "second", name: "Bash", input: { command: "echo two" } },
          { id: "third", name: "Write", input: { file_path: "x.txt", content: "x" } },
        ),
        saying("never reached"),
      ],
      {
        canUseTool,
        onQuery: (q) => {
          query = q;
        },
      },
    );
    expect([...ran.results.keys()]).toEqual(["first", "second", "third"]);
    expect(ran.results.get("first")).toEqual({ text: "Stopped.", isError: true });
    expect(ran.results.get("second")).toEqual({ text: "Interrupted.", isError: true });
    expect(ran.results.get("third")).toEqual({ text: "Interrupted.", isError: true });
    expect(fs.existsSync(path.join(ran.cwd, "x.txt"))).toBe(false);
    expect(ran.result).toMatchObject({ subtype: "error_during_execution", is_error: true, errors: ["Interrupted."] });
    expect(stub?.requests).toHaveLength(1);
  });

  it("stops a running Bash and answers it", async () => {
    const cwd = tempDir();
    const marker = path.join(cwd, "started");
    let poll: NodeJS.Timeout | undefined;
    const command = `node -e "require('fs').writeFileSync('started','');setTimeout(()=>{},30000)"`;
    try {
      const ran = await run([toolCalls({ id: "slow", name: "Bash", input: { command } }), saying("never")], {
        mode: "bypassPermissions",
        cwd,
        onQuery: (q) => {
          poll = setInterval(() => {
            if (!fs.existsSync(marker)) return;
            clearInterval(poll);
            void q.interrupt();
          }, 50);
        },
      });
      expect(ran.results.get("slow")?.isError).toBe(true);
      expect(ran.results.get("slow")?.text).toContain("Interrupted.");
      expect(ran.result).toMatchObject({ is_error: true, errors: ["Interrupted."] });
    } finally {
      clearInterval(poll);
    }
  }, 15_000);
});

describe("lite caps", () => {
  const forever: StubScript = (index) => toolCalls({ id: `t${String(index)}`, name: "Glob", input: { pattern: "*" } });

  it("MINDATTIC_LITE_MAX_TURNS ends the prompt with an error that names it", async () => {
    const capped = liteLimits({ MINDATTIC_LITE_MAX_TURNS: "3" });
    expect(capped.maxTurns).toBe(3);
    const ran = await run(forever, { mode: "bypassPermissions", limits: { ...capped, maxReplyTokens: 1000 } });
    expect(stub?.requests).toHaveLength(3);
    expect(ran.result).toMatchObject({ subtype: "error_during_execution", is_error: true, num_turns: 3 });
    const [error] = ran.result.errors as string[];
    expect(error).toContain("Stopped after 3 turns");
    expect(error).toContain("MINDATTIC_LITE_MAX_TURNS=3");
  });

  it("MINDATTIC_LITE_MAX_TOKENS ends the prompt once the calls have spent it, with an error that names it", async () => {
    const capped = liteLimits({ MINDATTIC_LITE_MAX_TOKENS: "100" });
    expect(capped.maxTokens).toBe(100);
    const script: StubScript = (index) => ({ ...toolCalls({ id: `t${String(index)}`, name: "Glob", input: { pattern: "*" } }), usage: { input: 60, output: 10 } });
    const ran = await run(script, { mode: "bypassPermissions", limits: { ...capped, maxTurns: 20, maxReplyTokens: 1000 } });
    expect(stub?.requests).toHaveLength(2);
    expect(ran.result).toMatchObject({ subtype: "error_during_execution", is_error: true, num_turns: 2 });
    const [error] = ran.result.errors as string[];
    expect(error).toContain("Stopped after 2 turns and 140 tokens");
    expect(error).toContain("MINDATTIC_LITE_MAX_TOKENS=100");
  });

  it("a prompt under both caps ends its turn with a success", async () => {
    const ran = await run([toolCalls({ id: "t1", name: "Glob", input: { pattern: "*" } }), saying("done")], { mode: "bypassPermissions" });
    expect(ran.result).toMatchObject({ subtype: "success", is_error: false, num_turns: 2 });
  });

  it("falls back to the defaults when a cap is not a positive whole number", () => {
    expect(liteLimits({ MINDATTIC_LITE_MAX_TURNS: "0", MINDATTIC_LITE_MAX_TOKENS: "abc" })).toEqual(liteLimits({}));
  });
});
