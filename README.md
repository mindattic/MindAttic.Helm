<!-- mindattic:readme-pointer v1 | Generated from MindAttic.Agency/shared/readme-pointer (MAT-T355). The documentation lives on the MindAttic wiki; this repo's former README is docs/overview.md, which the wiki uses as its front page. Edit docs/, not this file. -->
# MindAttic.Orchestrator

<!-- mindattic:showcase -->
**[&#9654; Watch the tour and see screenshots on mindattic.com](https://mindattic.com/projects/mindattic-orchestrator/)**
<!-- /mindattic:showcase -->

This repo is MindAttic.Orchestrator, the successor of the archived MindAttic.Orchestrator.Legacy (M.ORCH-T5276); its projects are still named `MindAttic.SideBar.*`. Its UI is SideBar (M.ORCH-T4930, M.ORCH-T4955): one Electron window, `MindAttic.SideBar.Electron.exe`, that steers fleets of AI coding agents. It queues tickets across every repository and starts work automatically, paces running agents off Claude's own usage meter so each 5-hour window is used to ~99% without hitting the limit, and cycles agent context before it fills, so work runs unattended around the clock. The engine underneath keeps the Orchestrator's runtime names: the `MindAttic.Orchestrator.*` daemon, gateway, CliHost, UiHost and ChatHost, the `orchestrator` CLI (`sidebar` is an alias), and the Orchestrator's data folders, which never move.

## [Read the documentation &rarr;](https://mindattic.com/wiki/docs/index.php?title=MindAttic.SideBar)

Everything about MindAttic.SideBar (what it is, how to set it up, configure and use it, and how it works inside) is on its page in the [MindAttic documentation wiki](https://mindattic.com/wiki/docs/index.php?title=MindAttic.SideBar), the one searchable source of truth for every MindAttic project.

- **Documentation:** [MindAttic wiki: MindAttic.SideBar](https://mindattic.com/wiki/docs/index.php?title=MindAttic.SideBar)
- **Project page:** [mindattic.github.io/MindAttic.Orchestrator](https://mindattic.github.io/MindAttic.Orchestrator/)
- **Documentation source:** the [`docs/`](docs/) folder of this repository, published to the wiki automatically
