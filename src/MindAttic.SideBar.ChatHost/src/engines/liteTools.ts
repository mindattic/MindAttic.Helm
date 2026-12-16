import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { glob, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Tool } from "@anthropic-ai/sdk/resources/messages";

/**
 * The lite engine's tools (M.ORCH-T5343): Read, Write, Edit, Bash, Glob and Grep, named and shaped as Claude Code's own so
 * the chat view's tool cards draw them, each run in the chat's working folder. Whether one may run is the engine's to ask;
 * these only run it.
 */

/** What a tool run hands back: the tool_result's text and whether it failed. */
export interface ToolOutcome {
  readonly text: string;
  readonly isError: boolean;
}

type Input = Record<string, unknown>;

/** The tools that only look. */
export const readOnlyTools: ReadonlySet<string> = new Set(["Read", "Glob", "Grep"]);

/** The tools that change files and nothing else. */
export const editTools: ReadonlySet<string> = new Set(["Write", "Edit"]);

const maxOutputChars = 30000;
const defaultReadLines = 2000;
const maxLineChars = 2000;
const maxGlobResults = 100;
const defaultGrepResults = 250;
const maxGrepFileBytes = 2_000_000;
const defaultBashMs = 120000;
const maxBashMs = 600000;
const skippedFolders = new Set([".git", "node_modules"]);

const pathProperty = (description: string) => ({ type: "string", description });

export const liteTools: Tool[] = [
  {
    name: "Read",
    description: "Reads a text file. Output has line numbers (number, tab, line). Reads up to 2000 lines unless offset/limit say otherwise.",
    input_schema: {
      type: "object",
      properties: {
        file_path: pathProperty("The file's path, absolute or relative to the working folder."),
        offset: { type: "integer", description: "The first line to read, counted from 1." },
        limit: { type: "integer", description: "The most lines to read." },
      },
      required: ["file_path"],
    },
  },
  {
    name: "Write",
    description: "Writes a file, creating it and its folders or replacing all of its content.",
    input_schema: {
      type: "object",
      properties: { file_path: pathProperty("The file's path, absolute or relative to the working folder."), content: { type: "string" } },
      required: ["file_path", "content"],
    },
  },
  {
    name: "Edit",
    description: "Replaces old_string with new_string in a file. old_string must occur exactly once unless replace_all is true.",
    input_schema: {
      type: "object",
      properties: {
        file_path: pathProperty("The file's path, absolute or relative to the working folder."),
        old_string: { type: "string" },
        new_string: { type: "string" },
        replace_all: { type: "boolean" },
      },
      required: ["file_path", "old_string", "new_string"],
    },
  },
  {
    name: "Bash",
    description: "Runs a shell command in the working folder and returns its output. timeout is in milliseconds (default 120000, at most 600000).",
    input_schema: {
      type: "object",
      properties: { command: { type: "string" }, description: { type: "string" }, timeout: { type: "integer" } },
      required: ["command"],
    },
  },
  {
    name: "Glob",
    description: "Lists the files matching a glob pattern (such as **/*.ts), newest first.",
    input_schema: {
      type: "object",
      properties: { pattern: { type: "string" }, path: pathProperty("The folder to search; the working folder when left out.") },
      required: ["pattern"],
    },
  },
  {
    name: "Grep",
    description:
      "Searches file contents for a regular expression (JavaScript syntax). output_mode is files_with_matches (default), content (file:line:text) or count.",
    input_schema: {
      type: "object",
      properties: {
        pattern: { type: "string" },
        path: pathProperty("The file or folder to search; the working folder when left out."),
        glob: { type: "string", description: "Only files matching this glob, such as *.ts." },
        output_mode: { type: "string", enum: ["files_with_matches", "content", "count"] },
        "-i": { type: "boolean", description: "Ignore case." },
        head_limit: { type: "integer", description: "The most results to return." },
      },
      required: ["pattern"],
    },
  },
];

/** The shell Bash runs: Git Bash where there is one (CLAUDE_CODE_GIT_BASH_PATH, as Claude Code reads it), else the system's. */
export function liteShell(env: NodeJS.ProcessEnv = process.env): string | null {
  const named = env.CLAUDE_CODE_GIT_BASH_PATH;
  if (named !== undefined && named !== "") return named;
  if (process.platform !== "win32") return "/bin/bash";
  const gitBash = path.join(env.ProgramFiles ?? "C:\\Program Files", "Git", "bin", "bash.exe");
  return existsSync(gitBash) ? gitBash : null;
}

/** The path `input` names under `key`, resolved against `cwd`; undefined when it names none. */
export function toolPath(cwd: string, input: Input, key = "file_path"): string | undefined {
  const value = input[key];
  return typeof value === "string" && value !== "" ? path.resolve(cwd, value) : undefined;
}

/** Whether `target` is `cwd` or inside it. */
export function inside(cwd: string, target: string): boolean {
  const relative = path.relative(path.resolve(cwd), target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** The path a tool call reads or writes, if it names one: Read/Write/Edit's file, Glob/Grep's folder (the working folder by default). */
export function pathOfCall(cwd: string, name: string, input: Input): string | undefined {
  if (name === "Glob" || name === "Grep") return toolPath(cwd, input, "path") ?? path.resolve(cwd);
  return toolPath(cwd, input);
}

const ok = (text: string): ToolOutcome => ({ text: capped(text), isError: false });
const failed = (text: string): ToolOutcome => ({ text: capped(text), isError: true });

function capped(text: string): string {
  return text.length > maxOutputChars ? `${text.slice(0, maxOutputChars)}\n... (${String(text.length - maxOutputChars)} more characters cut)` : text;
}

const text = (input: Input, key: string): string | undefined => (typeof input[key] === "string" ? input[key] : undefined);
const integer = (input: Input, key: string): number | undefined => (typeof input[key] === "number" && Number.isFinite(input[key]) ? Math.floor(input[key]) : undefined);

/** Runs tool `name` with `input` in `cwd`; a failure comes back as an error outcome, never a throw. */
export async function runLiteTool(cwd: string, name: string, input: Input, signal: AbortSignal): Promise<ToolOutcome> {
  try {
    switch (name) {
      case "Read":
        return await read(cwd, input);
      case "Write":
        return await write(cwd, input);
      case "Edit":
        return await edit(cwd, input);
      case "Bash":
        return await bash(cwd, input, signal);
      case "Glob":
        return await globFiles(cwd, input);
      case "Grep":
        return await grep(cwd, input, signal);
      default:
        return failed(`There is no tool named ${name}.`);
    }
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error));
  }
}

async function read(cwd: string, input: Input): Promise<ToolOutcome> {
  const file = toolPath(cwd, input);
  if (file === undefined) return failed("file_path is required.");
  const lines = (await readFile(file, "utf8")).split(/\r?\n/);
  const from = Math.max(1, integer(input, "offset") ?? 1);
  const count = Math.max(1, integer(input, "limit") ?? defaultReadLines);
  const shown = lines.slice(from - 1, from - 1 + count).map((line, i) => `${String(from + i)}\t${line.length > maxLineChars ? `${line.slice(0, maxLineChars)}...` : line}`);
  if (shown.length === 0) return ok(`The file has ${String(lines.length)} lines; none from line ${String(from)}.`);
  return ok(shown.join("\n"));
}

async function write(cwd: string, input: Input): Promise<ToolOutcome> {
  const file = toolPath(cwd, input);
  const content = text(input, "content");
  if (file === undefined || content === undefined) return failed("file_path and content are required.");
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, "utf8");
  return ok(`Wrote ${file}.`);
}

async function edit(cwd: string, input: Input): Promise<ToolOutcome> {
  const file = toolPath(cwd, input);
  const from = text(input, "old_string");
  const to = text(input, "new_string");
  if (file === undefined || from === undefined || to === undefined) return failed("file_path, old_string and new_string are required.");
  if (from === "") return failed("old_string is empty.");
  if (from === to) return failed("old_string and new_string are the same.");
  const before = await readFile(file, "utf8");
  const found = before.split(from).length - 1;
  if (found === 0) return failed(`old_string was not found in ${file}.`);
  const all = input.replace_all === true;
  if (found > 1 && !all) return failed(`old_string occurs ${String(found)} times in ${file}; give more context or set replace_all.`);
  await writeFile(file, all ? before.split(from).join(to) : before.replace(from, () => to), "utf8");
  return ok(`Edited ${file}${all ? ` (${String(found)} replacements)` : ""}.`);
}

function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/T", "/F", "/PID", String(pid)], { windowsHide: true, stdio: "ignore" }).on("error", () => {
      child.kill();
    });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function bash(cwd: string, input: Input, signal: AbortSignal): Promise<ToolOutcome> {
  const command = text(input, "command");
  if (command === undefined || command === "") return Promise.resolve(failed("command is required."));
  const timeout = Math.min(maxBashMs, Math.max(1000, integer(input, "timeout") ?? defaultBashMs));
  const shell = liteShell();
  return new Promise((resolve) => {
    const child = shell === null ? spawn(command, { cwd, shell: true, windowsHide: true, detached: process.platform !== "win32" }) : spawn(shell, ["-c", command], { cwd, windowsHide: true, detached: process.platform !== "win32" });
    let output = "";
    const take = (chunk: Buffer): void => {
      if (output.length <= maxOutputChars) output += chunk.toString("utf8");
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    let ended: string | null = null;
    const stop = (why: string): void => {
      ended = why;
      killTree(child);
    };
    const timer = setTimeout(() => {
      stop(`Timed out after ${String(timeout)} ms.`);
    }, timeout);
    const onAbort = (): void => {
      stop("Interrupted.");
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const finish = (code: number | null, error?: Error): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      const body = output.trimEnd();
      if (error !== undefined) resolve(failed(error.message));
      else if (ended !== null) resolve(failed(`${body}\n${ended}`.trim()));
      else if (code !== 0) resolve(failed(`${body}\nExit code ${String(code)}`.trim()));
      else resolve(ok(body === "" ? "(no output)" : body));
    };
    child.on("error", (error) => {
      finish(null, error);
    });
    child.on("close", (code) => {
      finish(code);
    });
    if (signal.aborted) onAbort();
  });
}

const excluded = (name: string): boolean => skippedFolders.has(path.basename(name));

async function globFiles(cwd: string, input: Input): Promise<ToolOutcome> {
  const pattern = text(input, "pattern");
  if (pattern === undefined || pattern === "") return failed("pattern is required.");
  const root = toolPath(cwd, input, "path") ?? path.resolve(cwd);
  const found: { file: string; time: number }[] = [];
  for await (const match of glob(pattern, { cwd: root, exclude: excluded })) {
    const file = path.resolve(root, match);
    const info = await stat(file).catch(() => null);
    if (info?.isFile() === true) found.push({ file, time: info.mtimeMs });
  }
  if (found.length === 0) return ok("No files found.");
  found.sort((a, b) => b.time - a.time);
  const shown = found.slice(0, maxGlobResults).map((f) => f.file);
  return ok(found.length > maxGlobResults ? `${shown.join("\n")}\n(${String(found.length - maxGlobResults)} more not shown)` : shown.join("\n"));
}

async function grep(cwd: string, input: Input, signal: AbortSignal): Promise<ToolOutcome> {
  const pattern = text(input, "pattern");
  if (pattern === undefined || pattern === "") return failed("pattern is required.");
  const regex = new RegExp(pattern, input["-i"] === true ? "i" : "");
  const mode = text(input, "output_mode") ?? "files_with_matches";
  const limit = Math.max(1, integer(input, "head_limit") ?? defaultGrepResults);
  const target = toolPath(cwd, input, "path") ?? path.resolve(cwd);
  const filter = text(input, "glob");
  const files: string[] = [];
  if ((await stat(target)).isFile()) files.push(target);
  else {
    const fileGlob = filter === undefined ? "**/*" : filter.includes("/") ? filter : `**/${filter}`;
    for await (const match of glob(fileGlob, { cwd: target, exclude: excluded })) files.push(path.resolve(target, match));
  }
  const out: string[] = [];
  for (const file of files) {
    if (signal.aborted) return failed("Interrupted.");
    if (out.length >= limit) break;
    const info = await stat(file).catch(() => null);
    if (info?.isFile() !== true || info.size > maxGrepFileBytes) continue;
    const content = await readFile(file, "utf8").catch(() => null);
    if (content === null || content.includes("\0")) continue;
    const lines = content.split(/\r?\n/);
    let count = 0;
    for (let i = 0; i < lines.length; i++) {
      if (!regex.test(lines[i] ?? "")) continue;
      count++;
      if (mode === "content" && out.length < limit) out.push(`${file}:${String(i + 1)}:${lines[i] ?? ""}`);
      if (mode === "files_with_matches") break;
    }
    if (count === 0) continue;
    if (mode === "files_with_matches") out.push(file);
    else if (mode === "count") out.push(`${file}:${String(count)}`);
  }
  return ok(out.length === 0 ? "No matches found." : out.join("\n"));
}
