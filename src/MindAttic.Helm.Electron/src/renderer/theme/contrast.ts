// WCAG 2.2 contrast maths (M.ORCH-T5156): relative luminance and contrast ratio of CSS colours, a translucent colour
// composited over the colour beneath it first, and color-mix(in srgb) as the browser does it.

/** An opaque or translucent sRGB colour, channels 0-255 and alpha 0-1. */
export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** "#rgb", "#rrggbb", "#rrggbbaa" or "rgb()/rgba()" as a colour; throws on anything else. */
export function parseColor(text: string): Rgba {
  const value = text.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    const full = hex.length === 3 ? hex.replace(/./g, "$&$&") : hex;
    const byte = (i: number) => Number.parseInt(full.slice(i, i + 2), 16);
    return { r: byte(0), g: byte(2), b: byte(4), a: full.length === 8 ? byte(6) / 255 : 1 };
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(value);
  if (fn) {
    const [, r, g, b, a] = fn;
    return { r: Number(r), g: Number(g), b: Number(b), a: a === undefined ? 1 : Number(a) };
  }
  throw new Error(`not a colour: ${text}`);
}

/** colour drawn over an opaque base: what the eye sees. */
export function composite(colour: Rgba, base: Rgba): Rgba {
  const over = (top: number, under: number) => top * colour.a + under * (1 - colour.a);
  return { r: over(colour.r, base.r), g: over(colour.g, base.g), b: over(colour.b, base.b), a: 1 };
}

/** color-mix(in srgb, a weight, b): each channel weighted in gamma-encoded sRGB. */
export function mix(a: Rgba, b: Rgba, weight: number): Rgba {
  const at = (x: number, y: number) => x * weight + y * (1 - weight);
  return { r: at(a.r, b.r), g: at(a.g, b.g), b: at(a.b, b.b), a: at(a.a, b.a) };
}

/** WCAG relative luminance of an opaque colour. */
export function luminance(colour: Rgba): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(colour.r) + 0.7152 * linear(colour.g) + 0.0722 * linear(colour.b);
}

/** The WCAG contrast ratio of fg on bg (1-21); a translucent fg or bg is composited over base first. */
export function contrastRatio(fg: Rgba, bg: Rgba, base: Rgba = bg): number {
  const back = bg.a < 1 ? composite(bg, base) : bg;
  const front = fg.a < 1 ? composite(fg, back) : fg;
  const [one, two] = [luminance(front), luminance(back)];
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}

/** The --name: value pairs of the first CSS rule whose selector list contains selector. */
export function tokensOf(css: string, selector: string): Map<string, string> {
  const rule = new RegExp(
    `(^|[},])\\s*[^{}]*${selector.replace(/[[\]"().*+?^$|\\]/g, "\\$&")}[^{}]*\\{([^}]*)\\}`,
    "m",
  ).exec(css);
  if (!rule) throw new Error(`no rule for ${selector}`);
  const tokens = new Map<string, string>();
  for (const [, name, value] of (rule[2] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (name !== undefined && value !== undefined) tokens.set(name, value.trim());
  }
  return tokens;
}
