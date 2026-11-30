#!/usr/bin/env node
// Contrast check of the design tokens (WCAG 2.2 AA, DESIGN.md → Colors, review-accessibility.md): reads the light and
// dark token blocks of src/app/globals.css and reports every listed pair with its ratio and the minimum it must meet
// (4.5:1 for text, 3:1 for chart marks, rules and the focus ring, SC 1.4.11). It also fails when the dark block that
// follows the OS preference differs from `[data-theme="dark"]`, so the two dark themes cannot drift apart.
//
// Usage: node scripts/check-contrast.mjs [--css=<file>]   Exits 0 when every pair passes, 1 naming each failure.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TEXT = 4.5;
const MARK = 3;

/** [foreground, background, minimum, what], checked in both themes. */
export const CONTRAST_PAIRS = Object.freeze([
  ...["bg", "surface", "surface-raised", "surface-sunken"].flatMap(bg => [
    ["text", bg, TEXT, "body text"],
    ["text-2", bg, TEXT, "secondary text"],
    ["text-3", bg, TEXT, "muted text"],
  ]),
  ["accent", "surface", TEXT, "link and accent text"],
  ["accent", "bg", TEXT, "link and accent text"],
  ["accent", "accent-soft", TEXT, "Live pill, selected chip label"],
  ["on-accent", "accent", TEXT, "text on accent fills (primary button)"],
  ["on-accent", "accent-hover", TEXT, "text on accent fills, hovered"],
  ["on-danger", "neg-text", TEXT, "text on danger fills (confirmation dialogs)"],
  ...["surface", "pos-soft", "surface-sunken"].map(bg => ["pos-text", bg, TEXT, "profit text"]),
  ...["surface", "neg-soft", "surface-sunken"].map(bg => ["neg-text", bg, TEXT, "loss and blocked text"]),
  ["warn-text", "warn-soft", TEXT, "warning pill"],
  ["warn-text", "surface", TEXT, "warning text"],
  ...["surface", "ai-soft", "surface-sunken"].map(bg => ["ai-accent", bg, TEXT, "AI interpretation label"]),
  ["text", "ai-soft", TEXT, "body text on the AI wash"],
  ["ai-accent", "surface", MARK, "AI interpretation rule"],
  ["chart-neutral", "surface", MARK, "neutral bar and its insufficient-evidence outline"],
  ["chart-pos", "surface", MARK, "profit mark and its insufficient-evidence outline"],
  ["chart-neg", "surface", MARK, "loss mark and its insufficient-evidence outline"],
  ["series-1", "surface", MARK, "account series 1"],
  ["series-2", "surface", MARK, "account series 2"],
  ["series-3", "surface", MARK, "account series 3"],
  ["text-3", "surface", MARK, "reference line"],
  ...["surface", "bg", "surface-sunken", "accent-soft"].map(bg => ["accent", bg, MARK, "focus ring"]),
]);

const HEX = /^#[0-9a-f]{6}$/i;

/** The `--name: #rrggbb;` declarations of one CSS block body. */
function tokensOf(body) {
  const tokens = {};
  for (const match of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) tokens[match[1]] = match[2].toLowerCase();
  return tokens;
}

/** The body of the first block whose selector line matches `selector` (braces balanced). */
function blockAfter(css, selector) {
  const start = css.search(selector);
  if (start < 0) return null;
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  return null;
}

/**
 * The colour tokens of the light theme, the `[data-theme="dark"]` theme and the dark theme that follows the OS
 * (`@media (prefers-color-scheme: dark)` in the base layer), from globals.css text.
 */
export function parseThemes(css) {
  const text = String(css ?? "");
  const light = blockAfter(text, /:root,\s*\[data-theme="light"\]\s*\{/);
  const dark = blockAfter(text, /\n\s*\[data-theme="dark"\]\s*\{/);
  const media = blockAfter(text, /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)/);
  return { light: light ? tokensOf(light) : {}, dark: dark ? tokensOf(dark) : {}, systemDark: media ? tokensOf(media) : {} };
}

const channel = value => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = hex => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};

/** WCAG contrast ratio of two #rrggbb colours, rounded down to two decimals (never rounds a failure up to a pass). */
export function contrastRatio(a, b) {
  if (!HEX.test(a) || !HEX.test(b)) throw new Error(`Not a #rrggbb colour: ${HEX.test(a) ? b : a}`);
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.floor(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

/**
 * Every pair in both themes: `{ theme, fg, bg, ratio, min, what, pass }`, plus `problems` (a token a pair needs that a
 * theme lacks, or a system-dark token that differs from `[data-theme="dark"]`).
 */
export function contrastReport(themes, pairs = CONTRAST_PAIRS) {
  const rows = [];
  const problems = [];
  for (const theme of ["light", "dark"]) {
    const tokens = themes[theme] ?? {};
    for (const [fg, bg, min, what] of pairs) {
      const missing = [fg, bg].filter(name => !tokens[name]);
      if (missing.length) {
        problems.push(`${theme}: no --${missing.join(", --")} (needed for ${fg} on ${bg})`);
        continue;
      }
      const ratio = contrastRatio(tokens[fg], tokens[bg]);
      rows.push({ theme, fg, bg, ratio, min, what, pass: ratio >= min });
    }
  }
  const dark = themes.dark ?? {};
  const systemDark = themes.systemDark ?? {};
  for (const name of new Set([...Object.keys(dark), ...Object.keys(systemDark)])) {
    if (dark[name] !== systemDark[name]) problems.push(`dark: --${name} is ${dark[name] ?? "missing"} in [data-theme="dark"] but ${systemDark[name] ?? "missing"} in the OS dark theme`);
  }
  return { rows, problems };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const file = process.argv.find(value => value.startsWith("--css="))?.slice("--css=".length) || path.join(root, "src", "app", "globals.css");
  const { rows, problems } = contrastReport(parseThemes(fs.readFileSync(file, "utf8")));
  for (const row of rows) {
    console.log(`${row.pass ? "ok  " : "FAIL"} ${row.theme.padEnd(5)} ${`${row.fg} on ${row.bg}`.padEnd(32)} ${row.ratio.toFixed(2).padStart(6)}:1 (min ${row.min}:1) ${row.what}`);
  }
  for (const problem of problems) console.log(`FAIL ${problem}`);
  const failed = rows.filter(row => !row.pass).length + problems.length;
  console.log(failed ? `Contrast: ${failed} failure(s) in ${path.relative(root, file)}.` : `Contrast: all ${rows.length} pairs meet their minimum in both themes.`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
