// The CLIProxy's screen as HTML (M.ORCH-T4928). Run only when the owner asks: npm test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMPBELL, linkPieces, paletteColor, runStyle } from "../src/renderer/terminal/screenHtml.ts";

void test("the first 16 palette colours are Windows Terminal's Campbell", () => {
  assert.equal(paletteColor(1), "#C50F1F");
  assert.equal(paletteColor(15), CAMPBELL[15]);
});

void test("the 256-colour cube and greys follow xterm's levels", () => {
  assert.equal(paletteColor(16), "#000000");
  assert.equal(paletteColor(196), "#FF0000");
  assert.equal(paletteColor(231), "#FFFFFF");
  assert.equal(paletteColor(232), "#080808");
  assert.equal(paletteColor(255), "#EEEEEE");
});

void test("a URL becomes a link and its trailing full stop stays text", () => {
  assert.deepEqual(linkPieces("see https://example.com/a?b=1."), [
    { text: "see " },
    { text: "https://example.com/a?b=1", href: "https://example.com/a?b=1" },
    { text: "." },
  ]);
});

void test("text with no URL is one plain piece", () => {
  assert.deepEqual(linkPieces("no links here"), [{ text: "no links here" }]);
});

void test("a run's style holds only what differs from the defaults", () => {
  assert.deepEqual(runStyle({ text: "x" }), {});
  assert.deepEqual(runStyle({ text: "x", fg: "#13A10E", bold: true, underline: true, strike: true }), {
    color: "#13A10E",
    fontWeight: "bold",
    textDecoration: "underline line-through",
  });
});
