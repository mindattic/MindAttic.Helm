# MCP sharing spike (M.ORCH-T5152)

Measured 2026-12-15 on Ryan's machine. Question: would sharing heavy MCP servers between Claude Code CLIs (one
long-lived instance behind streamable HTTP instead of one stdio copy per CLI), and setting `DISABLE_AUTOUPDATER=1` and
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` on every CLI MindAttic starts, cut per-CLI RAM? Rule of the spike: keep only
what is measured to save memory.

**Result: nothing was kept.** No MCP server is both safe to share and running in more than one copy, and the two
variables showed no saving above run-to-run noise. No config or code was changed.

## 1. What runs today

A read-only walk of every `claude.exe` process tree (`Win32_Process` parent links, working set and private bytes per
process) found one interactive CLI running (`claude.exe --dangerously-skip-permissions`, ~270 MB working set). Its
children were bash/PowerShell tool shells, the `context-gate.py` hook and a SideBar redeploy; **no MCP server process at
all**, in that CLI or anywhere else on the machine.

The 2026-11-17 figure in the ticket (~254 MB of a ~1.24 GB tree for the `rea` MCP server, loaded in every CLI) is out of
date: `rea` was removed from every login's config on 2026-12-02 (MAT-T531; MASTER_PLAN 8.3 records a fresh CLI tree at
about 0.64 GB afterwards). That removal already took the saving this spike was looking for.

## 2. What is still configured

Read from every login's `.claude.json` (global `~/.claude.json` and each `~/.claude-accounts/<email>/.claude.json`),
their `settings.json`, the installed plugins and the workspace's `.mcp.json` files:

| Server | Scope | Starts for | Per copy | Copies |
| --- | --- | --- | --- | --- |
| `prose` (`Prose.Mcp.exe`) | project, every login | a CLI whose cwd is `Prose` | 155 MB private / 249 MB WS (measured, one standalone instance after `initialize`) | 0 running |
| `prose` (`dotnet run Prose.Mcp`, `PROSE_UNIVERSE=spacegod`) | `SpaceGod.Game/.mcp.json` | a CLI in `SpaceGod.Game` | as above, plus the `dotnet run` host | 0 |
| `streetsamurai` (`dotnet run StreetSamurai.Mcp`) | project, every login | a CLI in `StreetSamurai` | not measured | 0 |
| `idiotproof` (`dotnet run IdiotProof.Mcp`) | `IdiotProof/.mcp.json` | a CLI in `IdiotProof` | not measured | 0 |
| `convergence-studio` | `Convergence.Studio/.mcp.json` | a CLI in `Convergence.Studio` | not measured | 0 |
| `meshy` (`npx @meshy-ai/meshy-mcp-server`) | user, shampoo1232 only | every CLI on that one login | not measured | 0 |

Plugins: only `frontend-design`, which has no MCP server.

## 3. Shareable or not

- **prose**: not safe. `Prose.Mcp` is stdio-only and keeps a process-wide current universe (`--universe`,
  `PROSE_UNIVERSE`, and the `switch_universe` tool flips it for the whole process; PRS-T914 added a per-call `universe`
  argument but the process default is still shared). One instance serving the Prose and SpaceGod CLIs would let one
  client's switch change the other's writes. Its heavy state already lives once, in the Prose Hub (127.0.0.1:5900); each
  MCP copy is a thin client of it.
- **streetsamurai, idiotproof, convergence-studio**: each is project-scoped to one repo, and the workspace runs one CLI
  per repo, so there is one copy at most. Sharing would add a bridge process and save nothing.
- **meshy**: one login, one CLI per login at a time; same as above.

A stdio-to-HTTP bridge (supergateway, mcp-proxy) was therefore not adopted; for the record, bridges that spawn one stdio
child per client would save nothing even for a duplicated server, and a single shared child is only correct for a server
with no per-client state, which none of the duplicable ones here is.

## 4. The two environment variables

Three paired headless runs (`claude -p "Reply with the single word ok." --max-turns 1`, same login, scratch cwd), peak
private bytes of the whole `claude.exe` tree sampled every 150 ms:

| Run | Without the variables | With both set |
| --- | --- | --- |
| 1 | 333 MB | 358 MB |
| 2 | 298 MB | 294 MB |
| 3 | 328 MB | 287 MB |
| mean | 320 MB | 313 MB |

The 7 MB difference is far inside the 35-70 MB spread between runs of the same kind (hook processes come and go). No
memory saving was measured, so the variables were not added to SideBar's launch points (`ClaudeLaunchEnv.For`,
`ClaudeLaunchEnv.HostEnvironment`/`PaneSetup`, `CliLaunchSpec.ToTermLaunchSpec`). `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`
also turns off telemetry, error reporting and feature-flag fetches, which is a behaviour change to make for its own reason,
not for RAM.

## 5. Estimated saving

Sharing: **0 MB** today (no duplicated server copies; `rea`'s ~254 MB per CLI was already removed by MAT-T531). In the
worst realistic case, a Prose CLI and a SpaceGod.Game CLI at once, sharing would save ~155 MB, and that case is exactly
the one where sharing is unsafe.

Variables: **no measurable saving**.

## 6. Rollback

Nothing was changed, so there is nothing to roll back. Re-run this spike if a new MCP server is added at user scope (it
then starts once per CLI): measure it with the tree walk above and, if it holds no per-client state, put it behind a
single supervised host in SideBar's service model with the port as a Vault setting.
