# WCAG 2.2 AA in the slide-in sidebar

M.ORCH-T5149 (tasks M.ORCH-T5154, M.ORCH-T5155, M.ORCH-T5156; kit M.COMP-T690, M.COMP-T691, M.COMP-T692). Scope: SideBar's
slide-in sidebar: Find, the Arrange strip and its picker, saved layouts, the machine/login/CLI tree and its rows, the
login cards and usage bars, Resources, the done feed, Slide-in settings, the settings cog and the dialogs it opens. Themes
checked: Dark (the default) and Cyberspace. The Light theme and the other kit themes were not audited.

Every ratio below is the WCAG 2.2 contrast ratio. A translucent colour is composited over the colour beneath it first
(Cyberspace's surface and hover fills are translucent over its chrome). `test/contrast.test.ts` asserts each pair from the
installed kit's own `palette.css` and `themes/cyberspace.css`, so a token change that breaks one fails there.

## Contrast (1.4.3 text 4.5:1, 1.4.11 non-text 3:1)

| What | Theme | Before | After | Change |
|---|---|---|---|---|
| Button border on its fill (MaControlBorder on MaSurface) | Dark | #6A6C75, 2.66 | #7C7E87, 3.45 | kit token (M.COMP-T691) |
| Button border on the sidebar (on MaChrome) | Dark | 3.14 | 4.07 | same token |
| Button border under the pointer (on MaHover) | Dark | 2.55 | 3.30 | same token |
| Button and field border | Cyberspace | 6.31 / 6.45 | unchanged | M.COMP-T690 already moved it to #8a949c |
| Dimmed row text (`.orch-sidebar-row--dim`, opacity 0.55): muted text | Dark / Cyberspace | 2.78 / 2.66 | 6.02 / 6.45 | MaMuted colour, no opacity |
| Dimmed row text: body text | Dark / Cyberspace | 4.94 / 4.84 | 6.02 / 6.45 | same |
| Window mark (opacity 0.6) | Dark / Cyberspace | 3.05 / 2.96 | 6.02 / 6.45 | opacity removed |
| A CLI's × (opacity 0.8) | Dark / Cyberspace | 4.36 / 4.45 | 6.02 / 6.45 | opacity removed; MaText on the row's hover |
| Badge glyph on busy / asking / locked / idle | Dark | white: 2.38 / 2.04 / 2.52 / 2.73 | chrome: 6.90 / 8.06 / 6.53 / 6.02 | `--orch-on-status` (MaChrome; Light keeps MaOnAccent) |
| Badge glyph | Cyberspace | 8.37 / 9.77 / 7.91 / 6.45 | unchanged | its on-accent already was the chrome |
| Snoozed asking badge (opacity 0.55) | both | about 2:1 | the idle tone, 6.02 / 6.45 | quiet tone instead of opacity |
| Accent bar fill on its track (ProgressBar, mid band) | Dark | MaAccent, 2.06 | MaAccentBorder, 4.81 | kit default tone (M.COMP-T691) |
| Selected tree row's bar (on MaHoverStrong) | Dark | 2.06 | 4.81 | kit TreeView (M.COMP-T691) |
| Accent fill and bar | Cyberspace | 7.98 | 10.45 | same tokens |
| Picked arrange cells, Yes border, new-item dot (on MaChrome) | Dark | MaAccent, 2.90 | MaAccentBorder, 6.79 | SideBar CSS |
| Picked arrange cells | Cyberspace | 8.55 | 11.20 | same |
| "Show everyone", settings headings and links (text on chrome / panel) | Dark | MaAccent, 2.90 / 2.46 | MaLink, 5.69 / 4.82 | SideBar CSS |
| Muted text on a selected row (on MaHoverStrong) | Dark | 4.26 | 5.53 | muted mixed 70% toward MaText on selected rows |
| Muted text on a selected row | Cyberspace | 6.03 | 7.88 | same rule |
| Good / warn / bad bar fills on the track | Dark | 4.89 / 5.71 / 4.63 | unchanged | already passed |

Text size: the 9px and 10px text (usage-bar percent and label, CLI count, ticket chip, pin and snooze marks, stuck mark,
Find's ticket, arrange names, panel chevron) is now MaTextSm, 11px. WCAG sets no minimum size; the change is for
legibility at the contrast above.

Left as they are, on purpose: disabled controls (the Arrange picker at 0.4, disabled layout buttons at 0.5) keep their
opacity dim. 1.4.3 and 1.4.11 exempt inactive controls.

## Focus (2.4.7 visible, 2.4.11 not obscured)

Two indicators, by kind of control:

- **Text fields show no ring.** The owner's call (2026-12-15): a text box, number box, select or the Find box shows no
  glow, halo, outer box-shadow or outline ring when focused. Focus shows as the field's own 1px border turning MaFocus,
  thickened by a 1px inset box-shadow inside it, so the field never changes size and nothing outside it is drawn. MaFocus,
  not MaAccent, is the colour: Dark's MaAccent is only 2.46:1 on the field fill, while MaFocus is 6.72:1 on the fill and
  7.93:1 on the chrome (Cyberspace 13.59 and 13.90). The kit's `.ma-field` and `.ma-select` already worked this way
  (M.COMP-T692 states it and drops any outline); SideBar's Find box and Slide-in settings selects now match it, and the
  kit's global `:focus-visible` ring no longer reaches them.
- **Everything else keeps a ring.** Buttons, the settings cog, summaries, the Arrange picker (a 2px MaFocus shadow round
  the grid) and the tree's active row (the kit's 2px MaFocus outline, inset so the next row never covers it) keep the
  kit's 2px MaFocus ring, 7.93:1 on the chrome in Dark.

Not obscured: nothing in the sidebar overlays the tree. Find, the strips, the hover preview and the feeds are flex
siblings, not sticky or fixed layers. The settings panel covers the sidebar while it is open, and focus moves into it.

## Target size (2.5.8, 24 CSS px)

| Control | Before | After |
|---|---|---|
| A CLI's × | 18 x 18 | 24 x 24 |
| Ticket chip | 16 tall | 24 tall |
| Yes / No on a waiting row | 18 tall | 24 tall |
| Panel chevron | 14 x 14 | 24 x 24 |
| Row action (another machine's Stop) | text height | at least 24 x 24 |
| Find results, done-feed items, Show everyone, the feed and settings summaries | 18-23 tall | at least 24 tall |
| NumberBox up/down (kit) | stacked halves, 22 x 15 | side by side, 24 wide by the field's full height (M.COMP-T692) |
| Arrange picker cells | 12px on a 14px pitch | 20px on a 24px pitch |

The picker's cells use 2.5.8's spacing exception: a 24px circle centred on each 20px cell touches but never overlaps its
neighbours' circles. The grid is also fully keyboard driven (arrows grow or shrink it, Home and End, Enter picks). The
table-size drag stays as the owner asked: press on a cell, drag, release.

## Keyboard, names and states (2.1.1, 4.1.2)

- Shift+F10 and the Menu key on the highlighted tree row open that row's right-click menu at the row (CLI rows and person
  cards alike); Delete still asks to stop it.
- The Arrange picker's grid says `aria-multiselectable="true"`: its picked cells are each `aria-selected`.
- Checked and kept: the settings cog's `aria-expanded`, the panel chevron's `aria-expanded` and the picker's
  `aria-activedescendant`. `tests/ui/test_a11y.py` checks that every control has a name.
- The NumberBox steppers stay out of the Tab order (`tabIndex=-1`); ArrowUp/ArrowDown and PageUp/PageDown on the field do
  the same thing from the keyboard.

## Motion (2.3.3)

The asking badge's glow and a waiting tab's blink already had reduced-motion rules. The slide itself and the cover's fade
now land at once when Windows' animations are off (`systemPreferences.getAnimationSettings().prefersReducedMotion`),
whatever the slide-length setting says.

## Tests

- `src/MindAttic.SideBar.Electron/test/contrast.test.ts` (node:test, with `src/renderer/theme/contrast.ts`): every pair above,
  per theme, from the real token files.
- `tests/ui/test_a11y.py` (pytest, real input, see tests/ui/README.md): Tab from Find reaches Find, the Arrange picker and
  the tree. Each focus stop's pixels change between focused and unfocused. A text field's border changes colour while the
  band outside it stays the same (no ring or glow). Every focus stop and visible button is at least 24 CSS px, and the
  picker keeps a 24px pitch. Every control has a name. The Find box and a button stand the same height, within 1px
  (`--ma-control-height`, 30px). Shift+F10 and the Menu key open a row's menu.

## What still falls short

- The Light theme and the kit's other themes were not audited. SideBar's new rules only pick colours from the theme, so they
  follow each theme's own token contrast.
- Below the sidebar (pages, terminals, the chat view), nothing was checked in this pass.
