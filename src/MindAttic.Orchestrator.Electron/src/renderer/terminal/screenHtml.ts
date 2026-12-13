import type { IBuffer, IBufferCell, IBufferLine } from "@xterm/xterm";

/**
 * The CLIProxy's screen as styled runs (M.ORCH-T4928): what a TermHost CLI drew, cell for cell, so the page shows it as the
 * owner's Windows Terminal does (Cascadia Mono, the Campbell palette, bold shown bright) but as HTML, where a link is a link.
 * Each row of the kept xterm becomes one {@link ScreenRow} of {@link ScreenRun}s, one per stretch of cells styled alike.
 */

/** Windows Terminal's Campbell scheme, which every MindAttic-<repo> scheme keeps for its 16 colours. */
export const CAMPBELL = [
  "#0C0C0C", "#C50F1F", "#13A10E", "#C19C00", "#0037DA", "#881798", "#3A96DD", "#CCCCCC",
  "#767676", "#E74856", "#16C60C", "#F9F1A5", "#3B78FF", "#B4009E", "#61D6D6", "#F2F2F2",
] as const;

/** Campbell's own foreground and background. */
export const DEFAULT_FG = "#CCCCCC";
export const DEFAULT_BG = "#0C0C0C";

/** The CSS colour of xterm palette entry `n` (0-255): Campbell's 16, the 6x6x6 cube, then the 24 greys, as every terminal. */
export function paletteColor(n: number): string {
  if (n < 16) return CAMPBELL[n] ?? DEFAULT_FG;
  if (n < 232) {
    const i = n - 16;
    const level = (v: number) => (v === 0 ? 0 : 55 + v * 40);
    return hex(level(Math.floor(i / 36)), level(Math.floor(i / 6) % 6), level(i % 6));
  }
  const grey = 8 + (n - 232) * 10;
  return hex(grey, grey, grey);
}

const hex = (r: number, g: number, b: number): string =>
  `#${[r, g, b].map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

/** One stretch of cells styled alike. Colours are CSS colours, or undefined for the page's defaults. */
export interface ScreenRun {
  readonly text: string;
  readonly fg?: string;
  readonly bg?: string;
  readonly bold?: boolean;
  readonly dim?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strike?: boolean;
  readonly overline?: boolean;
  readonly invisible?: boolean;
}

/** One terminal row. `wrapped`: it continues the row above (the CLI's text ran past the right edge there). */
export interface ScreenRow {
  readonly runs: readonly ScreenRun[];
  readonly wrapped: boolean;
  /** The row's text, trailing blanks cut: what the chrome rule and copying read. */
  readonly text: string;
}

const sameStyle = (a: ScreenRun, b: Omit<ScreenRun, "text">): boolean =>
  a.fg === b.fg && a.bg === b.bg && !!a.bold === !!b.bold && !!a.dim === !!b.dim && !!a.italic === !!b.italic &&
  !!a.underline === !!b.underline && !!a.strike === !!b.strike && !!a.overline === !!b.overline && !!a.invisible === !!b.invisible;

/** A cell's colours as the page draws them: palette (bright when bold, as Windows Terminal's default intense style), true
 * colour, or the default; inverse swaps them. */
function colorsOf(cell: IBufferCell): { fg?: string; bg?: string } {
  const bold = cell.isBold() !== 0;
  let fg: string | undefined;
  if (cell.isFgRGB()) fg = `#${cell.getFgColor().toString(16).padStart(6, "0").toUpperCase()}`;
  else if (cell.isFgPalette()) {
    const n = cell.getFgColor();
    fg = paletteColor(bold && n < 8 ? n + 8 : n);
  }
  let bg: string | undefined;
  if (cell.isBgRGB()) bg = `#${cell.getBgColor().toString(16).padStart(6, "0").toUpperCase()}`;
  else if (cell.isBgPalette()) bg = paletteColor(cell.getBgColor());
  if (cell.isInverse()) return { fg: bg ?? DEFAULT_BG, bg: fg ?? DEFAULT_FG };
  return { fg, bg };
}

/** `line`'s runs, `cell` reused for every read; trailing default-styled blanks are dropped. */
export function rowOf(line: IBufferLine, cell: IBufferCell): ScreenRow {
  const runs: ScreenRun[] = [];
  for (let x = 0; x < line.length; x++) {
    line.getCell(x, cell);
    if (cell.getWidth() === 0) continue; // the second half of a wide character, drawn by the first
    const chars = cell.getChars() || " ";
    const { fg, bg } = colorsOf(cell);
    const style: Omit<ScreenRun, "text"> = {
      fg,
      bg,
      bold: cell.isBold() !== 0,
      dim: cell.isDim() !== 0,
      italic: cell.isItalic() !== 0,
      underline: cell.isUnderline() !== 0,
      strike: cell.isStrikethrough() !== 0,
      overline: cell.isOverline() !== 0,
      invisible: cell.isInvisible() !== 0,
    };
    const last = runs.at(-1);
    if (last && sameStyle(last, style)) runs[runs.length - 1] = { ...last, text: last.text + chars };
    else runs.push({ ...style, text: chars });
  }
  trimTrailing(runs);
  return { runs, wrapped: line.isWrapped, text: runs.map((r) => r.text).join("").trimEnd() };
}

/** Drops the blanks at the row's end that show nothing (no background, underline or the like). */
function trimTrailing(runs: ScreenRun[]): void {
  while (runs.length > 0) {
    const last = runs.at(-1);
    if (last === undefined || last.bg !== undefined || last.underline === true || last.strike === true || last.overline === true) return;
    const kept = last.text.trimEnd();
    if (kept !== "") {
      runs[runs.length - 1] = { ...last, text: kept };
      return;
    }
    runs.pop();
  }
}

/** A row with the key it keeps while it scrolls up, so the page redraws only rows that changed. */
export interface KeyedRow {
  readonly key: number;
  readonly row: ScreenRow;
}

/**
 * Every row of `buffer` (scrollback and screen) as runs. Rows above the screen don't change once scrolled off, so `cache`
 * (cleared by the caller on a reset, a resize, a buffer switch or a buffer that got shorter) keeps them by their absolute
 * index, `trimmed` being how many rows the scrollback has dropped off its top so far; a cached row is used only while its
 * text still matches the line's, so a miscount redraws a row rather than showing a wrong one.
 */
export function screenRows(buffer: IBuffer, cell: IBufferCell, cache: Map<number, ScreenRow>, trimmed: number): KeyedRow[] {
  const rows: KeyedRow[] = [];
  const screenTop = buffer.baseY;
  for (let y = 0; y < buffer.length; y++) {
    const line = buffer.getLine(y);
    if (!line) continue;
    const key = trimmed + y;
    const cached = y < screenTop ? cache.get(key) : undefined;
    if (cached?.text === line.translateToString(true).trimEnd()) {
      rows.push({ key, row: cached });
      continue;
    }
    const row = rowOf(line, cell);
    if (y < screenTop) cache.set(key, row);
    rows.push({ key, row });
  }
  for (const key of cache.keys()) if (key < trimmed) cache.delete(key);
  while (rows.length > 0 && (rows.at(-1)?.row.runs.length ?? 0) === 0) rows.pop();
  return rows;
}

/** A URL in a run's text: http(s), up to whitespace or a closing bracket or quote; a final full stop or comma stays text. */
const URL_PATTERN = /https?:\/\/[^\s<>"'`)\]}]+[^\s<>"'`)\]}.,;:!?]/gu;

/** `text` split into plain pieces and links. */
export function linkPieces(text: string): { readonly text: string; readonly href?: string }[] {
  const pieces: { text: string; href?: string }[] = [];
  let at = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    if (match.index > at) pieces.push({ text: text.slice(at, match.index) });
    pieces.push({ text: match[0], href: match[0] });
    at = match.index + match[0].length;
  }
  if (at < text.length) pieces.push({ text: text.slice(at) });
  return pieces;
}

/** A run's inline style: only what differs from the page's defaults. */
export function runStyle(run: ScreenRun): Record<string, string> {
  const style: Record<string, string> = {};
  if (run.fg) style.color = run.fg;
  if (run.bg) style.backgroundColor = run.bg;
  if (run.bold) style.fontWeight = "bold";
  if (run.italic) style.fontStyle = "italic";
  if (run.dim) style.opacity = "0.5";
  const lines = [run.underline && "underline", run.strike && "line-through", run.overline && "overline"].filter(Boolean);
  if (lines.length > 0) style.textDecoration = lines.join(" ");
  if (run.invisible) style.visibility = "hidden";
  return style;
}
