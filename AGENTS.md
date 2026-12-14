# MindAttic project agent entrypoint

Read the shared protocol at ..\mindattic-agent-standard\AGENTS.md and this project's own
documentation. Common prompt commands are implemented by the shared runner; do not add a second
copy under a provider-specific command folder.

## Helm is the Orchestrator's successor (M.ORCH-T4930)

MindAttic.Helm continues MindAttic.Orchestrator and carries its history. The Orchestrator repo is archived; all new work
is filed and done here. Helm's tickets use the `HELM` prefix, and an old `M.ORCH-T…` ID still resolves to its `HELM-T…`
ticket. Helm is the Electron stack alone: the Electron app and its React renderer, UiHost, ChatHost, the daemon, Core, the
CLI, TermHost, the Gateway and Rendezvous. The WPF app, the WPF shell, MAUI, Tauri, Blazor and the WebView bundle stayed
behind in the archive; UI work goes into the Electron renderer.

The running system is named Helm too (M.ORCH-T4935): exes and processes (`MindAttic.Helm.Daemon.exe` and the rest, the
`helm` CLI), data folders (`HelmNames`, moved once by `HelmDataMigration`), the install folder, Electron's productName and
`helm://`, the hooks, the keychain service and stored member credentials (an old one is read and saved under the new name
once), the log database, SQL ApplicationName, User-Agents, ChatHost client names, alert titles, and the gateway, daemon
and pane-broker pipe and mutex names. Names that still say Orchestrator, and why:

- The ticket repo key `MindAttic.Orchestrator` and the `M.ORCH` prefix, until M.ORCH-T4934 moves them.
- The SQL database `MindAttic.Orchestrator` and the hosts' `MindAttic.Orchestrator.<machine>` stores: renaming a live shared
  database needs its owner (M.ORCH-T4935's follow-up).
- The Vault settings AppId `Orchestrator` (its display name is MindAttic.Helm): the Vault has no rename path, and a new id
  orphans every stored setting.
- The `orchestrator.exe` CLI alias and the `orchestrator.db` file name.
- The status stream and inbox pipes (`mindattic-orchestrator-status-*`) and the `orchestrator-desktop` app-bus source:
  MindAttic.Tickets.Desktop builds and compares them, and TermHosts still running from before the switch write to the inbox.
- The TermHost-side locks (`mindattic-orchestrator-broadcast`, `-member-keys`, `-peer-keys`), the TermViewer slot mutex and
  the `orchestrator` app-bus and latch source strings: old TermHosts, which are never stopped, share them.
- The Scheduler job owner `Orchestrator` (BranchQueue): a new owner would leave the registered job running beside a new one.

Don't rename one of those without the change its reason names.

## Version (M.ORCH-T1888)

Helm's version is a whole number that goes up by one with every commit touching `src\`, counted from
`OrchestratorVersionBase` in `Directory.Build.props`; v1 is the migration (M.ORCH-T4933). The window title shows it as
`v{X}` (M.ORCH-T2667). After every commit, run `.\version.ps1` and tell the user the version you just committed, so they can
match it against the deployed build.

## The mesh follows LFAM, and LFAM follows the mesh (M.ORCH-T4841)

The mesh (`src\MindAttic.Helm.Core\Mesh`, the gateway's links, UiHost's replicated state) is the built form of the
dissertation *Lease-Fenced Agent Mesh* in `..\Dissertation.LeaseFencedAgentMesh`. docs/MESH_ARCHITECTURE.md's "The design
source" table maps each LFAM rule to its code. A mesh change that breaks a rule changes the dissertation first; a change to
how the mesh behaves, or a measured cross-machine run, updates the LFAM section it implements in the same piece of work, or
files a docs ticket for it.
