# Slide-in sidebar: which improvements first (Legion vote, 2026-12-14)

Twenty improvements to the slide-in sidebar (docs/electron/slide-sidebar.md) were put to a Legion panel of ten scientist
personas: a cognitive psychologist, an HCI researcher, a systems engineer, an operations researcher, a neuroscientist, an
information theorist, an ergonomist, a statistician, a behavioural economist and a safety scientist. Each ranked their top
five; a Borda tally (5 points for a first choice down to 1 for a fifth) ranks them. All ten voted. Of the eight providers
with keys only Cohere and Gemini answered, so Legion refilled the rest from those two: ten personas, two models.

| Rank | Points | First choices | Improvement |
|---|---|---|---|
| 1 | 43 | 3 | Status dot on each CLI row: working, waiting for you, or idle; "waiting for you" glows |
| 2 | 42 | 6 | Find box: type part of a repo or person's name, Enter brings that CLI forward |
| 3 | 34 | 1 | CLIs waiting for you rise to the top, or a flag shows on the screen edge |
| 4 | 13 | 0 | Saved layouts: one click opens and arranges a named set of CLIs |
| 5 | 9 | 0 | A toast when a CLI finishes or asks something, clicking through to it |
| 6 | 4 | 0 | Hovering a CLI row shows its last output lines |
| 7 | 3 | 0 | A slim always-visible edge strip with a tick per CLI |
| 8 | 2 | 0 | Focus mode: minimise every CLI but the chosen one |

The other twelve (number keys, recent-CLI cycling, Arrange memory, drag to a cell, row context menu, stop all, RAM per
CLI, an in-sidebar settings panel, edge and dwell choice, hotkey capture, arrow-key tree control, peer machines) scored
nothing. Every voter put the find box and the two waiting-state items in their top five; the panel's shared reason was
that knowing which CLI needs you, and reaching it by name, is the bottleneck, not layout or settings.

Ticket M.ORCH-T5122. The top three are built under M.ORCH-T5121 and its follow-ups.
