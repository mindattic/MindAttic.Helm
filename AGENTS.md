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

The source is named Helm (projects, folders, namespaces, the window's title), but the running system keeps the
Orchestrator's names until the switchover (M.ORCH-T4935): the exe and process names (`MindAttic.Orchestrator.Daemon.exe`,
`.UiHost`, `.TermHost`, `.Gateway`, `.Rendezvous`, `.ChatHost`, `.Electron`, the `orchestrator` CLI), the bare
`MindAttic.Orchestrator` identity (data folders, the Vault settings app, the database, the install folder under the Release
folder, the keychain service, the log source, the hooks), pipe and mutex names, and Electron's productName and protocol.
Don't rename one of those outside that ticket: other machines, other repos' scripts and the hooks look for them.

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
