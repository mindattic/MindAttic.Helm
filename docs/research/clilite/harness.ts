import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { liteQuery } from "../../../src/MindAttic.SideBar.ChatHost/src/engines/lite.ts";

const counts = (process.argv[2] ?? "1,5,10").split(",").map(Number);
const prompts = Number(process.argv[3] ?? 3);
const root = path.resolve(process.argv[4] ?? "work");
const cwd = path.join(root, "cwd");
mkdirSync(cwd, { recursive: true });
writeFileSync(path.join(cwd, "sample.txt"), "lorem ipsum\n".repeat(2000));
const env = { MINDATTIC_CLAUDE_BILLING: "api", ANTHROPIC_API_KEY: "sk-ant-dummy-stub" };
const mb = (n: number) => (n / 1048576).toFixed(1);
function priv(): string {
  return execSync(`powershell -NoProfile -c "$p=Get-Process -Id ${process.pid}; '{0:N1} {1:N1}' -f ($p.PrivateMemorySize64/1MB),($p.WorkingSet64/1MB)"`).toString().trim();
}
function snap(label: string) {
  global.gc?.();
  const m = process.memoryUsage();
  const [p, w] = priv().split(" ");
  console.log(`${label}\tpriv=${p}MB\tws=${w}MB\trss=${mb(m.rss)}MB\theap=${mb(m.heapUsed)}MB\text=${mb(m.external)}MB`);
}
class Queue<T> implements AsyncIterable<T> {
  items: T[] = []; wake: (() => void) | null = null;
  push(x: T) { this.items.push(x); this.wake?.(); }
  async *[Symbol.asyncIterator]() { for (;;) { while (this.items.length) yield this.items.shift()!; await new Promise<void>((r) => (this.wake = r)); this.wake = null; } }
}
const msg = (text: string) => ({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, session_id: "" }) as never;
const live: { q: Queue<never>; it: AsyncIterator<unknown>; close(): void }[] = [];
let peakRss = 0;
setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 20).unref();

async function promptOnce(s: (typeof live)[number], text: string) {
  s.q.push(msg(text));
  for (;;) { const r = await s.it.next(); const m = r.value as { type: string; is_error?: boolean; errors?: string[] }; if (r.done || m.type === "result") { if (m?.is_error) throw new Error(m.errors?.join()); return; } }
}
snap("baseline (engine loaded, 0 sessions)");
for (const n of counts) {
  while (live.length < n) {
    const q = new Queue<never>();
    const query = liteQuery(path.join(root, "lite"))({ prompt: q, options: { cwd, env, permissionMode: "bypassPermissions" } as never });
    live.push({ q, it: (query as AsyncIterable<unknown>)[Symbol.asyncIterator](), close: () => query.close() });
  }
  peakRss = 0;
  for (let i = 0; i < prompts; i++) await Promise.all(live.map((s) => promptOnce(s, `Prompt ${i}: read sample.txt, grep it, run echo.`)));
  console.log(`${n} sessions busy: peak rss=${mb(peakRss)}MB`);
  snap(`${n} sessions idle after ${prompts} prompts x 4 calls each`);
}
process.exit(0);
