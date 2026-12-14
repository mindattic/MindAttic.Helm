/**
 * The Windows Terminal colour schemes a CLIProxy draws in (M.ORCH-T5028): the repo's own `MindAttic-<repo>` scheme, which
 * MindAttic.Launcher writes into Windows Terminal's settings.json (WindowsTerminalSchemes.BuildSchemeBlock: Campbell's
 * colours on a background tinted from the repo's tab colour), so a CLI looks here as it does in its Windows Terminal tab.
 * Main reads the file over this channel; Campbell, Windows Terminal's default scheme, stands in when there's none.
 */
export const TERMINAL_SCHEMES_CHANNEL = "orchestrator:terminal-schemes";

/** One scheme as Windows Terminal stores it: `#RRGGBB` colours, its 16 named as Windows Terminal names them. */
export interface TerminalScheme {
  readonly name: string;
  readonly background: string;
  readonly foreground: string;
  readonly cursorColor: string;
  readonly selectionBackground: string;
  readonly black: string;
  readonly red: string;
  readonly green: string;
  readonly yellow: string;
  readonly blue: string;
  readonly purple: string;
  readonly cyan: string;
  readonly white: string;
  readonly brightBlack: string;
  readonly brightRed: string;
  readonly brightGreen: string;
  readonly brightYellow: string;
  readonly brightBlue: string;
  readonly brightPurple: string;
  readonly brightCyan: string;
  readonly brightWhite: string;
}

/** Windows Terminal's built-in Campbell scheme. */
export const CAMPBELL: TerminalScheme = {
  name: "Campbell",
  background: "#0C0C0C",
  foreground: "#CCCCCC",
  cursorColor: "#FFFFFF",
  selectionBackground: "#FFFFFF",
  black: "#0C0C0C",
  red: "#C50F1F",
  green: "#13A10E",
  yellow: "#C19C00",
  blue: "#0037DA",
  purple: "#881798",
  cyan: "#3A96DD",
  white: "#CCCCCC",
  brightBlack: "#767676",
  brightRed: "#E74856",
  brightGreen: "#16C60C",
  brightYellow: "#F9F1A5",
  brightBlue: "#3B78FF",
  brightPurple: "#B4009E",
  brightCyan: "#61D6D6",
  brightWhite: "#F2F2F2",
};

/** Where Windows Terminal keeps settings.json under %LOCALAPPDATA%: the Store install first, then an unpackaged one. */
export const WT_SETTINGS_PATHS = [
  ["Packages", "Microsoft.WindowsTerminal_8wekyb3d8bbwe", "LocalState", "settings.json"],
  ["Microsoft", "Windows Terminal", "settings.json"],
] as const;

const HEX = /^#[0-9a-f]{6}$/i;

/** `text` (JSON with comments and trailing commas, as Windows Terminal allows) as plain JSON. */
export function stripJsonc(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (c === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === "\\" ? 2 : 1;
      out += text.slice(i, end + 1);
      i = end;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

/** The schemes in a Windows Terminal settings.json's text, each colour it leaves out taken from Campbell; [] when unreadable. */
export function parseSchemes(text: string): TerminalScheme[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonc(text.replace(/^\uFEFF/, "")));
  } catch {
    return [];
  }
  const schemes = (parsed as { schemes?: unknown } | null)?.schemes;
  if (!Array.isArray(schemes)) return [];
  const keys = Object.keys(CAMPBELL) as (keyof TerminalScheme)[];
  return schemes.flatMap((raw: unknown) => {
    if (typeof raw !== "object" || raw === null) return [];
    const entry = raw as Record<string, unknown>;
    if (typeof entry.name !== "string") return [];
    const scheme: Record<string, string> = { ...CAMPBELL, name: entry.name };
    for (const key of keys) {
      const value = entry[key];
      if (key !== "name" && typeof value === "string" && HEX.test(value)) scheme[key] = value.toUpperCase();
    }
    return [scheme as unknown as TerminalScheme];
  });
}

/**
 * The scheme a CLI in `repo` (a roster name or a folder path) is drawn in: `MindAttic-<repo>`, else `MindAttic-<repo>`
 * without its dot-prefix (the Launcher's Project.ShortName strips a prefix other repos share, "MindAttic.Legion" being
 * MindAttic-Legion), else Campbell.
 */
export function schemeFor(schemes: readonly TerminalScheme[], repo: string | null | undefined): TerminalScheme {
  const name = (repo ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) ?? "";
  if (name === "") return CAMPBELL;
  const dot = name.indexOf(".");
  const names = [name, ...(dot > 0 && dot < name.length - 1 ? [name.slice(dot + 1)] : [])].map((n) => `MindAttic-${n}`.toLowerCase());
  for (const wanted of names) {
    const found = schemes.find((scheme) => scheme.name.toLowerCase() === wanted);
    if (found) return found;
  }
  return CAMPBELL;
}
