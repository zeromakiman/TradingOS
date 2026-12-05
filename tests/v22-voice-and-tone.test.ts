import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// G6 · Copy (acceptance-criteria.md; EXPERIENCE.md › Voice and Tone): the approved strings exist verbatim in the
// source, and the forbidden wordings don't. The screens' own suites check where each string renders.

const SRC = path.resolve(__dirname, "..", "src");

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.(ts|tsx)$/.test(entry.name) ? [file] : [];
  });
}

const files = sources(SRC).map(file => ({ file: path.relative(SRC, file).replace(/\\/g, "/"), text: fs.readFileSync(file, "utf8") }));
const ui = files.filter(({ file }) => file.startsWith("components/") || file.startsWith("app/"));
const anywhere = (needle: string) => files.filter(({ text }) => text.includes(needle)).map(({ file }) => file);

describe("V2.2 Voice and Tone strings (G6)", () => {
  it.each([
    "From Trading OS · deterministic",
    "AI interpretation · advisory",
    "AI review done",
    "Balance from trades excludes deposits, withdrawals and payouts: Trading OS doesn't record cash flows. Recorded balance and equity are the values you entered, so they can differ from it.",
    "needed to lock",
    "Affects risk check",
    "Statistics in EDGE",
    "(some filters not applied)",
    "released, nothing charged",
    "charged · rest of the hold released",
    "awaiting accounting review",
    "left this month",
    "At entry · moved",
    "R basis",
    "Planned · not available yet",
    "Saved in this browser",
  ])("uses %j verbatim", needle => {
    expect(anywhere(needle).length).toBeGreaterThan(0);
  });

  it("never promises a platform version", () => {
    const promises = ui.filter(({ text }) => /planned for V\d\.\d/i.test(text)).map(({ file }) => file);
    expect(promises).toEqual([]);
  });

  it("never says 'these N trades' for the Journal → EDGE link", () => {
    // EDGE's drill-down back to the Journal ("Open these 3 trades in the Journal") is exact and stays.
    const offenders = ui.filter(({ text }) => /these (\$\{[^}]+\}|\d+) trades (in|on) EDGE/.test(text)).map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("never labels the balance gap as unexplained or missing", () => {
    const offenders = ui.filter(({ text }) => /(unexplained|missing) (balance|difference|gap|cash)/i.test(text)).map(({ file }) => file);
    expect(offenders).toEqual([]);
  });
});
