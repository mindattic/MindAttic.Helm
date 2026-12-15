# Slide-in sidebar: round three, 20 improvements (M.ORCH-T5130)

Rounds one (`SIDEBAR_IMPROVEMENTS_VOTE.md`) and two (`SIDEBAR_FEATURES_ROUND2.md`) added the features. This round makes them
better: quicker to reach from the keyboard, clearer at a glance, quieter when nothing needs you, and tidier over time.

| # | Improvement | What changes |
|---|---|---|
| 1 | **Find knows more** | Find also matches a CLI's ticket and what it's doing, not just its repo and person |
| 2 | **Find shows more** | Each Find result shows how long it has waited and its ticket chip |
| 3 | **Pinned first in Find** | Pinned CLIs come right after the waiting ones in Find |
| 4 | **Answer from Find** | With a waiting CLI highlighted in Find, **Ctrl+Y** answers Yes and **Ctrl+N** answers No |
| 5 | **Find to tree** | **Tab** from Find moves into the tree, so the arrows and Enter take over |
| 6 | **Next waiting says so** | The next-waiting hotkey shows a short "nothing is waiting" notice instead of doing nothing |
| 7 | **Person summary** | Each person row says how many CLIs they have and how many wait on you |
| 8 | **Machine summary** | The machine row shows how many CLIs wait on you across everyone |
| 9 | **Live preview** | While the pointer rests on a row, the preview reads again every 3 s, so it follows the CLI |
| 10 | **Preview header** | The preview names the CLI, its person, its wait and its ticket over the lines |
| 11 | **Snooze for how long** | Snooze offers 15 minutes, 1 hour, or until tomorrow, not only 30 minutes |
| 12 | **Wait threshold** | When a wait turns warm (10 minutes) is a setting |
| 13 | **Stuck threshold** | How long an unchanged screen means stuck (15 minutes) is a setting, and the watch can be turned off |
| 14 | **Recent: what's new** | Recent marks what happened since you last opened it and counts it on its heading |
| 15 | **Recent: whose** | Each Recent row names the repo it was in |
| 16 | **Batched notifications** | Several CLIs starting to wait at once give one notification, not one each |
| 17 | **Tray count** | The tray tooltip says how many CLIs are waiting on you |
| 18 | **Tidy preferences** | Pins, colours and snoozes of CLIs that are gone are dropped, so they don't pile up |
| 19 | **Reset** | Slide-in settings gets **Reset sidebar preferences** (pins, colours, snoozes, switches) |
| 20 | **Arrange the waiting** | The Arrange strip gets **Waiting**: lay out just the CLIs waiting on you |

Built in that order where it is cheap, with tests for every pure piece. Nothing deploys until the owner says so.

**Built (v122, not yet deployed):** 1–5 (Find matches tickets and activity, shows waits and tickets, lists pinned after
waiting, answers with Ctrl+Y / Ctrl+N, and Tab moves into the tree).

**v123:** the independent review's fixes for round two (Escape in a dialog no longer closes the sidebar, replies carry no
control keys, settings writes keep wrongly typed fields and refuse a duplicate hotkey, and smaller ones).

**Built (v124, not yet deployed):** 6 (nothing-waiting notice), 9 (live preview every 3 s), 10 (preview header), 11 (snooze
lengths) and 16 (batched notifications).

**Built (v125, not yet deployed):** 7 and 8 (waiting counts on the person card and this PC's row), 12 and 13 (warm and stuck
thresholds as settings; stuck can be off), 18 (preferences of a CLI gone 10 minutes are dropped) and 19 (Reset).

**Built (v126, not yet deployed):** 14 and 15 (Recent marks what's new and names the repo), 17 (the tray tooltip counts
what waits on you) and 20 (Arrange **Waiting**). All 20 of round three are built.

**v127:** fixes from the independent review of round three: Escape in a dialog really no longer closes the sidebar (the
page is checked as the key arrives), the preview stops reading when let go or hidden, pruning waits for every machine to be
online, the waiting counts agree and skip snoozed CLIs, each batch of notices is its own, a hotkey another app holds falls
back to the old keys, and Recent starts with nothing marked new.
