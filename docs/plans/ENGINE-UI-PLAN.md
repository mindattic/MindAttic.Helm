# Engine and UI: the plan (M.ORCH-T5022, rewritten for choice B in M.ORCH-T5114)

Agreed with the owner on 2026-12-14 and changed the same afternoon (story M.ORCH-T5110). This is the one place that says
what Orchestrator and SideBar are, and the order of the work that gets them there. Read it before any Orchestrator or SideBar work.

> Moved here from the old MindAttic.Orchestrator repo on 2026-12-15 (M.ORCH-T5275), when that repo became the archived
> MindAttic.Orchestrator.Legacy and this repo took the MindAttic.Orchestrator name. TermHost is now called CliHost
> (M.ORCH-T5271). Open tickets from before Helm began (2026-12-13) were dropped for a fresh start (M.ORCH-T5274).

## What the owner wants: choice B

"A real CLI is better than a fake CLI." Every CLI is a real terminal, and SideBar is the switcher beside it.

- **Each CLI is its own Windows Terminal window**, attached to its own CliHost process. You type into the
  real terminal, never into a copy SideBar draws.
- **SideBar is a sidebar docked to the left edge of the screen.** It shows a tree of users, each with their CLIs under them. Each
  user's row shows their weekly and 5-hour use, with the percent and the time to each reset (week only on an Ultra login).
- **Clicking a CLI in the tree brings its real window front and center**, opening it when none is open.
- **CLIs can be tiled side by side** beside SideBar (6 = 3x2, 18 = 6x3) and dragged away to detach. Each stays its own process
  and window.
- **SideBar and the CLIs never share a process.** Closing, crashing or upgrading SideBar never stops a CLI, and a CLI can't break
  SideBar's UI.

Why separate processes: a UI crash must never kill a CLI, the UI stays responsive, and other UIs or machines can see the
same CLIs.

Rejected the same day, and why:
- **SideBar draws each terminal (xterm.js over the CliHost pipe).** It is built and works, but typing into a drawn copy is worse
  than typing into Windows Terminal. It stays only as a read-only view of another machine's CLIs, where no local window
  exists.
- **Reparenting a terminal window into SideBar (SetParent).** Windows Terminal doesn't allow it, and a foreign window inside
  Electron breaks focus, resizing, DPI scaling and switching.

## Two products, each with one job

| Product | Job | Holds |
|---|---|---|
| **MindAttic.Orchestrator** | Coordinates. Has no screens. | Daemon, CliHost, Gateway, the `orchestrator` CLI, the Engine API |
| **MindAttic.SideBar** | The sidebar that shows and switches CLIs. | SideBar Electron, and UiHost |

Each repo builds and deploys only its own parts, into its own install folder. Today SideBar still holds the whole engine and
deploys it into `R:\Apps\MindAttic.Orchestrator`; Stage A undoes that.

## Names

The renames happen only once no CLI but the coordinating one is running. Until then, the old names stay in code, and new
docs and tickets use the new ones.

| Name | Today | What it is |
|---|---|---|
| CLI window | `orchestrator attach` in Windows Terminal, `wt -w cli-<session>` | The real terminal the owner types into |
| CliHost | TermHost, plus ChatHost's job | One process per CLI. Owns the CLI and its scrollback, and serves its pipe |
| Daemon | the same | Coordinates logins, pacing, tickets, projects and placement. The only thing that starts or stops a CliHost |
| Engine API | `engine.*` on the daemon | The one way into the engine: JSON-RPC on the shared `MindAttic.Components.Electron.Host` kit, with a discovery file and a token. No gRPC: Electron can't speak it without a proxy, and it would be a second contract system |
| Gateway | the same | The mesh edge. Another machine's CLIs show up as if they were local |

**ChatHost retires.** It runs every chat inside one Node process, which breaks the one-process-per-CLI rule. Chat becomes
CliHost's `chat` mode.

## The owner's flow, end to end

1. SideBar lists the logins (`engine.logins.list`) as the tree's top rows, each with its usage.
2. A login's Add picks one or many projects (`engine.projects.list`), and SideBar asks the daemon to start each
   (`engine.cli.start`). The daemon starts one CliHost each, with that login's environment.
3. Each CLI shows under its login. Clicking it runs `cmd.cli.focus`: its window opens if needed and comes to the front.
4. Tile its CLIs, or Tile all CLIs, runs `cmd.cli.tile`. Closing a window leaves the CLI running; clicking it brings it back.

## The order of the work

Each step is about one ticket. A step is checked by its build or a dry run; tests run only when the owner asks.

### Now: the switcher (story M.ORCH-T5110)
- **T5111.** Each CLI is its own window; a click brings it front and center. Built, v82.
- **T5112.** Each login row shows its weekly and 5-hour use and resets, readable at a glance. Built, v84.
- **T5113.** Dashboard > Dock to the left edge. Built, v86. A true app bar, so that maximised windows stop at SideBar's edge, can
  follow.
- **T5115.** Tile CLIs side by side. Built, v86.
- **T5114.** This rewrite.
- **T5050.** Crash check, after T5069 deploys from one commit: kill SideBar while CLIs print, restart it, and nothing is lost.
  A pre-check on 2026-12-14 kept 26 of 26 CLIs alive.

### Stage 0: the engine stops stalling
The daemon's calls to SQL Server on mindattic-01 ran one after another at 109 ms each, which stalled it for 4.5 to 5.3
minutes about every 12 minutes.
- **0a.** Every database moves to the local SQL Server (MAT-T666, MAT-T679). That covers T5023.
- **0b.** Dropped: no separate data service, since the databases are local (T5024, wont-do).
- **0c.** Done: the Gateway backs off from a peer that doesn't answer (T5025).
- **0d.** Done: the local log database is capped (T5026).

### Stage A: one source per part, and a working daily setup
- **A1.** Move every engine commit that landed only in SideBar (T4980 onward) back into Orchestrator.
- **A2.** Cut SideBar down to Electron and UiHost. Make its run.ps1 stop installing into `R:\Apps\MindAttic.Orchestrator`.
  Fix SideBar's AGENTS.md, which still calls SideBar the Orchestrator's successor.
- **A3.** Done: stale paths fixed, and Scheduler starts the daemon (T5051).
- **A4.** Deploy both parts from one commit each (T5069). Then check:
  - `.publish.json` in each install folder names the right repo.
  - CLIs that were running before the deploy are still listed.
  - SideBar connects.

### Stage B: put the old way away
- Remove WPF, WpfShell, MAUI, Tauri, Blazor and Orchestrator's own Electron, from the source and from the installs.
- Remove SideBar's drawn terminal for this machine's CLIs once the switcher has proved itself.

### Stage C: one owner per job
- UiHost stops writing the pace and holding the dispatch lease.
- Done: only the daemon starts CLIs (T5041).
- Logins and running CLIs go on the bus.
- The Launcher's copies of that logic retire.

### Stage D: the Engine API, then the renames
- The `orchestrator` CLI, UiHost and the Gateway call the Engine API instead of using shared rows and files.
- CliHost gets its `chat` mode, and ChatHost retires.
- The renames happen last, when only the coordinating CLI runs.

## Sources
- The architecture map and the live health check from 2026-12-14 are summarised in M.ORCH-T5022.
- SideBar's `docs/SERVICES.md` says which part owns each fact, the CLI window's included. It stays the detailed map.
