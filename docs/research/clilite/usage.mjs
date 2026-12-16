import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
const root = process.argv[2];
const files = [];
for (const s of readdirSync(root)) { const d = path.join(root, s, "subagents"); try { for (const f of readdirSync(d)) if (f.endsWith(".jsonl") && Date.now() - statSync(path.join(d, f)).mtimeMs < 3 * 864e5) files.push(path.join(d, f)); } catch {} }
const P = { sonnet: { i: 2, w: 2.5, r: 0.1, o: 10 }, opus: { i: 4, w: 5, r: 0.2, o: 20 } };
const rows = [];
for (const f of files) {
  const seen = new Map(); let ticket = false; let model = "";
  for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line) continue; let j; try { j = JSON.parse(line); } catch { continue; }
    if (j.type === "user" && typeof j.message?.content === "string" && /Work on ticket|ticket M\.|M\.ORCH-T\d+/.test(j.message.content)) ticket = true;
    const u = j.message?.usage; if (j.type !== "assistant" || !u) continue;
    model = j.message.model || model;
    seen.set(j.message.id ?? j.uuid, u);
  }
  if (!seen.size || !ticket) continue;
  const t = { in: 0, w: 0, r: 0, out: 0, calls: seen.size };
  for (const u of seen.values()) { t.in += u.input_tokens || 0; t.w += u.cache_creation_input_tokens || 0; t.r += u.cache_read_input_tokens || 0; t.out += u.output_tokens || 0; }
  const cost = (p) => (t.in * p.i + t.w * p.w + t.r * p.r + t.out * p.o) / 1e6;
  rows.push({ model, ...t, uncached: t.in + t.w + t.out, sonnet: cost(P.sonnet), opus: cost(P.opus) });
}
rows.sort((a, b) => a.uncached - b.uncached);
const q = (k, p) => { const v = rows.map((r) => r[k]).sort((a, b) => a - b); return v[Math.floor(p * (v.length - 1))]; };
console.log("runs", rows.length, "models", [...new Set(rows.map((r) => r.model))].join(","));
for (const k of ["calls", "in", "w", "r", "out", "uncached", "sonnet", "opus"]) console.log(k, "p25", Math.round(q(k, .25) * 100) / 100, "median", Math.round(q(k, .5) * 100) / 100, "p75", Math.round(q(k, .75) * 100) / 100, "max", Math.round(q(k, 1) * 100) / 100);
