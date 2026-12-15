# Slide-in sidebar: 20 more features (M.ORCH-T5129)

The second round, after the Legion-voted first round (`SIDEBAR_IMPROVEMENTS_VOTE.md`) shipped as v99–v109. Each one is aimed
at the same job: managing many CLIs, run by different people, from the sidebar without opening their windows. Ordered by
value for the effort; **S/M/L** is the rough size.

| # | Feature | What it does | Size |
|---|---|---|---|
| 1 | **Answer from the sidebar** | A CLI asking a yes/no permission question shows **Yes** / **No** on its row; one click answers without bringing its window | M |
| 2 | **Quick reply** | A one-line box under a waiting CLI (and in Find with Tab) sends text to it, through its TermHost | M |
| 3 | **Next waiting hotkey** | A second hotkey cycles through the CLIs waiting on you, oldest first, bringing each forward | S |
| 4 | **Waiting for how long** | "asking 12m" on the row, so the longest wait is plain; rows over 10 minutes turn warm | S |
| 5 | **Waiting first** | Option: within each person, CLIs waiting on you sort to the top | S |
| 6 | **Pin** | Pin a CLI; pinned ones sit at the top of the tree under a Pinned heading | S |
| 7 | **Nickname and colour** | Right-click › Rename gives a CLI a label of your own and a colour tag, kept across restarts | S |
| 8 | **Ticket chip** | The ticket a CLI is working (from its session) shows as a chip on its row; click opens it in Tickets | M |
| 9 | **What it's doing** | The CLI's current activity in a few words ("editing CliWindows.cs", "running build") under its title | M |
| 10 | **Stuck warning** | A busy CLI with no screen change for N minutes (a Vault setting) gets a stuck mark and a restart action | M |
| 11 | **Snooze** | Right-click › Snooze 30m silences one CLI's notifications and glow | S |
| 12 | **Undo close** | For a minute after ×, a bar offers Reopen, which restarts it in the same repo and login | M |
| 13 | **Broadcast** | Ctrl-click several CLIs, then send them one message (e.g. "quicksave") | M |
| 14 | **Hand off** | Drag a CLI onto another person: quicksave it, then quickload it on their login | L |
| 15 | **Keyboard tree** | Arrows move through the tree, Enter brings, Space previews, Delete asks to close | S |
| 16 | **Group by repo** | Toggle between grouping by person and by repo (who is working on SideBar right now?) | M |
| 17 | **Done feed** | A short list at the foot of what finished lately: tickets closed, CLIs that went idle after working | M |
| 18 | **Copy from preview** | The hover preview gets a Copy button for its lines, and a right-click "copy the last screen" | S |
| 19 | **Pause work** | Right-click › Pause allocation / Resume, for a CLI running /allocate | S |
| 20 | **Dense rows** | A density toggle in Slide-in settings fits about half as many again rows in the same height | S |

**Built (v110, not yet deployed):** 3 (next waiting), 4 (waiting for how long), 5 (waiting first), 6 (pin: pinned CLIs
sit at the top of their own person rather than under a separate heading), 11 (snooze), 20 (dense rows). 7's rename already
existed; its colour tag is still to do.

**Built (v111, not yet deployed):** 15 (keyboard tree: the kit already moved with the arrows and brought a CLI forward with
Enter; Delete now asks to stop the highlighted one) and 18 (copy: on the row's right-click menu, since the preview goes away
as soon as the pointer leaves the row, so a button on it couldn't be reached).

**Built (v112, not yet deployed):** 1 (Yes / No on an asking CLI's row: Enter or Escape through the new `cmd.cli.answer`) and
2 (Reply... on the row's menu, through the new `cmd.cli.reply`). Both type straight into the TermHost: the prompt queue waits for
idle and never answers a question.

**Built (v113, not yet deployed):** 13 (broadcast, as **Message its CLIs…** on a person's menu rather than Ctrl-click, which
would fight a click bringing a CLI forward; it queues through the existing prompt queue, so each CLI gets it once idle).

**Built (v114, not yet deployed):** 19 (Pause / Resume /allocate on a CLI row's menu, through `cmd.allocate.set`).

**Built (v115, not yet deployed):** 12 (undo close: the stopped CLI's toast offers Reopen for a minute, through
`cmd.project.open` with the person and repo noted just before it stopped).

**Built (v116, not yet deployed):** 16 (group by repo, a switch in Slide-in settings; a CLI's repo is its title, so a renamed
CLI groups under its new name).

**Built (v117, not yet deployed):** 7's colour tag (Colour tag on a CLI row's menu, the login palette's twelve colours; a dot
before the name). With Rename, 7 is done.

**Built (v118, not yet deployed):** 8 (ticket chip: the newest ticket the CLI's shared notifications named, not yet its
session's own claim), 9 (what it's doing: the live-activity summary, which the engine publishes only for a session no ticket is
attributed to; in the row's tooltip and over the hover preview) and 17 (Recent: the newest `tickets` and `quiet`
notifications). All three read slices the engine already publishes; none needed a new command.

**Built (v119, not yet deployed):** 10 (stuck warning: busy CLIs' screens read once a minute; no change for 15 minutes marks
it stuck, with Restart on its menu through `cmd.tab.restart`).

**Built (v121, not yet deployed):** 14 (Hand off to, a submenu of this machine's other unlocked logins; the move is the same
`cmd.tab.move` dragging a row onto another person already did, which waits until the CLI is idle).

**All 20 are built.** None is deployed or run yet; their tests are written and wait for `/test`.

The order to build: the small, self-contained ones first (3, 4, 5, 6, 7, 11, 15, 18, 20), then the ones that need an engine
command (1, 2, 8, 9, 10, 12, 13, 19), then the large ones (14, 16, 17). Nothing here is deployed until the owner says so.
