# The CLIProxy's keys (M.ORCH-T5063)

The CLIProxy (`renderer/terminal/BridgePage.tsx`) takes the keyboard in the prompt box under the screen and sends each key
the moment it is pressed, encoded by `keyBytes` in `termRules.ts` as Windows Terminal sends it to a CLI. TermHost writes the
bytes to the CLI's ConPTY, whose input parser turns them back into the key events a Windows console program reads, so a key
reaches Claude Code as it would from a Windows Terminal window.

| Key | Sends | As Windows Terminal | Notes |
| --- | --- | --- | --- |
| Printable keys, Shift | the character | same | AltGr and dead-key characters arrive as typed text; an IME's composition is sent when it ends |
| Enter | `CR` | same | Ctrl+Enter also `CR` |
| Shift+Enter, Alt+Enter | `ESC CR` | WT sends `CR` (or a win32-input-mode record) for Shift+Enter; Alt+Enter is its full-screen key | `ESC CR` is the newline in Claude Code's prompt (what its `/terminal-setup` binds Shift+Enter to); xterm.js has no win32-input-mode |
| Esc, Esc Esc | `ESC` each press | same | double Esc is two presses, so Claude Code's rewind works |
| Tab / Shift+Tab | `HT` / `CSI Z` | same | Shift+Tab cycles Claude Code's modes |
| Arrows, Home, End | `CSI A`..`D`, `CSI H`, `CSI F`; `SS3` forms in application cursor mode | same | with Shift, Alt or Ctrl: `CSI 1;m X` (xterm modifier code `m`) |
| Insert, Delete, PgUp, PgDn | `CSI 2~`, `CSI 3~`, `CSI 5~`, `CSI 6~` | same | with modifiers `CSI n;m~` |
| F1..F4 / F5..F12 | `SS3 P`..`S` / `CSI 15~`..`CSI 24~` | same | F2 and F5 stay the dashboard's (rename tab, refresh) |
| Backspace / Ctrl+Backspace / Alt+Backspace | `DEL` / `BS` / `ESC DEL` | same | `BS` reaches the console as Ctrl+Backspace, `ESC DEL` deletes a word |
| Ctrl+letter | its control character (Ctrl+C `ETX`, Ctrl+D `EOT`, Ctrl+L `FF`, Ctrl+R `DC2`) | same | by the physical key on a non-Latin layout, as WT does |
| Ctrl+Space or Ctrl+2, Ctrl+[, Ctrl+\, Ctrl+], Ctrl+^ or Ctrl+6, Ctrl+_ or Ctrl+/ | `NUL`, `ESC`, `FS`, `GS`, `RS`, `US` | same | Ctrl+- stays the zoom |
| Alt+key | `ESC` then the key | same | Alt+V lets Claude Code read an image from the clipboard itself |
| Ctrl+C | copies a selection and clears it; with none, `ETX` (interrupt) | same | |
| Ctrl+V, Ctrl+Shift+V, Shift+Insert | pastes; bracketed when the CLI turned bracketed paste on | same | a pasted image is saved and its path typed (M.ORCH-T4900); several lines without bracketed paste ask first |
| Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+Left, Ctrl+Right, Ctrl+J, Ctrl+Shift+B, Ctrl+= - 0 | nothing: the dashboard's chords | WT sends Ctrl+Left/Right as word moves | kept so the dashboard stays drivable from a CLI (`isKeptChord`) |

## What xterm sends by itself

The screen's own replies go back to the CLI: device attributes, cursor position and status reports, focus in and out when
the CLI turned focus events on, and mouse reports when it turned mouse tracking on. Every viewer of a session answers, so
TermHost passes these from the viewer that owns the size only (`AutoReplies`). While the CLI's own window is open the page
only watches and sends none.

xterm treats the screen as focused while the prompt box has the focus, so the cursor blinks and takes the shape the CLI asks
for, as in a focused Windows Terminal; when the window loses focus the cursor stops blinking.

## Select, copy, scroll, resize (M.ORCH-T5064)

| Action | Does | As Windows Terminal |
| --- | --- | --- |
| Drag | selects; Shift+drag selects while the CLI has mouse tracking on; Alt+drag selects a block | same |
| Double click / triple click | selects a word (stopping at WT's default `wordDelimiters`) / the line | same |
| Ctrl+C, Ctrl+Shift+C, Ctrl+Insert | copies the selection and clears it; Ctrl+C with none interrupts | same |
| Right click | copies a selection; with none pastes, an image as Ctrl+V pastes one | same (its default right-click behaviour) |
| Typing | clears the selection and scrolls to the bottom | same |
| Selection colour | the scheme's `selectionBackground` at half opacity, focused or not | same |
| Mouse wheel | scrolls the 9001-line scrollback; with mouse tracking on, goes to the CLI as wheel reports | same |
| Ctrl+Shift+F | a find box over the screen: Enter finds up the scrollback, Shift+Enter down, Esc closes | same keys as WT's search box |
| Resizing the window | the screen reflows to the cells it now holds and the CLI's ConPTY is resized to match, once the size holds for 150 ms | WT resizes as it goes |
