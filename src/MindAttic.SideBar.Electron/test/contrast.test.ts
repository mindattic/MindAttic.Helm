// WCAG 2.2 AA contrast of the sidebar's colours (M.ORCH-T5156), read from the installed kit's real token files: text 4.5:1
// (1.4.3), borders, focus, state marks and bar fills 3:1 (1.4.11), on the Dark (default) and Cyberspace themes.
// docs/research/WCAG_2_2_AA_SIDEBAR.md has the before and after of each. Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { composite, contrastRatio, mix, parseColor, tokensOf, type Rgba } from "../src/renderer/theme/contrast.ts";

const tokensDist = dirname(createRequire(import.meta.url).resolve("@mindattic/electron-tokens/palette.css"));
const read = (file: string) => readFileSync(join(tokensDist, file), "utf8");

const THEMES = {
  dark: tokensOf(read("palette.css"), '[data-theme="dark"]'),
  cyberspace: tokensOf(read(join("themes", "cyberspace.css")), '[data-theme="cyberspace"]'),
};

/** A theme's colours by short name, translucent ones composited over its chrome, plus the two SideBar derives. */
function palette(tokens: Map<string, string>): Record<string, Rgba> {
  const raw = (name: string) => {
    const value = tokens.get(`--ma-${name}`);
    assert.ok(value, `--ma-${name} is defined`);
    return parseColor(value);
  };
  const chrome = raw("chrome");
  const solid = (name: string) => {
    const colour = raw(name);
    return colour.a < 1 ? composite(colour, chrome) : colour;
  };
  const names = [
    "chrome",
    "surface",
    "hover",
    "hover-strong",
    "text",
    "muted",
    "link",
    "accent",
    "on-accent",
    "accent-border",
    "control-border",
    "field-border",
    "focus",
    "good",
    "warn",
    "bad",
  ];
  const colours: Record<string, Rgba> = Object.fromEntries(names.map((name) => [name, solid(name)]));
  return {
    ...colours,
    // orchestrator.css: --orch-on-status is the chrome; a selected row's muted is mixed 70% toward the text.
    "on-status": chrome,
    "muted-selected": mix(solid("muted"), solid("text"), 0.7),
  };
}

/** [foreground, background, threshold, where it shows] */
const PAIRS: readonly (readonly [string, string, number, string])[] = [
  ["text", "chrome", 4.5, "row text on the sidebar"],
  ["text", "surface", 4.5, "text in a field or button"],
  ["text", "hover", 4.5, "row text under the pointer"],
  ["text", "hover-strong", 4.5, "a selected row's text"],
  ["muted", "chrome", 4.5, "muted and dimmed row text"],
  ["muted", "surface", 4.5, "placeholder and muted text in a field"],
  ["muted", "hover", 4.5, "muted text under the pointer"],
  ["muted-selected", "hover-strong", 4.5, "muted text on a selected row"],
  ["link", "chrome", 4.5, "Show everyone, settings headings"],
  ["link", "surface", 4.5, "settings links on a panel"],
  ["warn", "chrome", 4.5, "waiting count and warm wait"],
  ["bad", "chrome", 4.5, "stuck mark"],
  ["on-status", "good", 4.5, "busy badge glyph"],
  ["on-status", "warn", 4.5, "asking badge glyph"],
  ["on-status", "bad", 4.5, "locked badge glyph"],
  ["on-status", "muted", 4.5, "idle and snoozed badge glyph"],
  ["on-accent", "accent", 4.5, "pressed button text"],
  ["control-border", "surface", 3, "button border on its fill"],
  ["control-border", "chrome", 3, "button border, ticket chip, arrange cell outline"],
  ["field-border", "surface", 3, "field border on its fill"],
  ["field-border", "chrome", 3, "field border on the sidebar"],
  ["focus", "surface", 3, "focused field border on its fill"],
  ["focus", "chrome", 3, "focus ring and focused field border on the sidebar"],
  ["accent-border", "chrome", 3, "picked arrange cells, Yes border, new-item dot"],
  ["accent-border", "hover-strong", 3, "selected row bar, accent bar fill on its track"],
  ["good", "hover-strong", 3, "good bar fill on its track"],
  ["warn", "hover-strong", 3, "warn bar fill on its track"],
  ["bad", "hover-strong", 3, "bad bar fill on its track"],
  ["muted", "chrome", 3, "idle badge fill, arrange strip cells, tree spine"],
];

for (const [theme, tokens] of Object.entries(THEMES)) {
  const colours = palette(tokens);
  for (const [fg, bg, threshold, where] of PAIRS) {
    void test(`${theme}: ${fg} on ${bg} is ${String(threshold)}:1 or better (${where})`, () => {
      const front = colours[fg];
      const back = colours[bg];
      assert.ok(front && back, `${fg} and ${bg} are known`);
      const ratio = contrastRatio(front, back);
      assert.ok(ratio >= threshold, `${theme} ${fg} on ${bg}: ${ratio.toFixed(2)}:1 < ${String(threshold)}:1`);
    });
  }
}

void test("contrastRatio matches WCAG's own figures", () => {
  assert.equal(contrastRatio(parseColor("#000"), parseColor("#fff")).toFixed(2), "21.00");
  assert.equal(contrastRatio(parseColor("#767676"), parseColor("#fff")).toFixed(2), "4.54");
});

void test("a translucent colour is composited over what lies beneath", () => {
  const half = composite(parseColor("rgba(255, 255, 255, 0.5)"), parseColor("#000000"));
  assert.deepEqual([Math.round(half.r), Math.round(half.g), Math.round(half.b)], [128, 128, 128]);
});
