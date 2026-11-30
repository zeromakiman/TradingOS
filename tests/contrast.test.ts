import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTRAST_PAIRS, contrastRatio, contrastReport, parseThemes } from "../scripts/check-contrast.mjs";

// Design-token contrast (scripts/check-contrast.mjs, `pnpm check:contrast`): every pair DESIGN.md names meets its
// WCAG 2.2 AA minimum in the light and the dark theme.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
const themes = parseThemes(css);

describe("design token contrast", () => {
  it("measures WCAG contrast ratios, never rounding a failure up", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBe(21);
    // 5.517:1, which review-accessibility.md rounds to 5.52: the check floors.
    expect(contrastRatio("#2f5bea", "#ffffff")).toBe(5.51);
    expect(contrastRatio("#ffffff", "#2f5bea")).toBe(5.51);
    expect(contrastRatio("#1baf7a", "#ffffff")).toBeLessThan(3);
    expect(() => contrastRatio("red", "#ffffff")).toThrow(/#rrggbb/);
  });

  it("passes every pair of globals.css in both themes, with the two dark themes identical", () => {
    const { rows, problems } = contrastReport(themes);
    expect(problems).toEqual([]);
    expect(rows).toHaveLength(CONTRAST_PAIRS.length * 2);
    expect(rows.filter(row => !row.pass)).toEqual([]);
  });

  it("defines the new tokens with their DESIGN.md values and the validated series-3", () => {
    expect(themes.light).toMatchObject({ "chart-neutral": "#6b8fd6", "ai-accent": "#6d4ad8", "ai-soft": "#f3efff", "series-3": "#159c74", "on-accent": "#ffffff", "on-danger": "#ffffff" });
    expect(themes.dark).toMatchObject({ "chart-neutral": "#7f9fe0", "ai-accent": "#a48bff", "ai-soft": "#221a3d", "series-3": "#199e70", "on-accent": "#0d1015", "on-danger": "#0d1015" });
  });

  it("fails a pair below its minimum, naming the tokens and the theme", () => {
    const shipped = { ...themes, light: { ...themes.light, "series-3": "#1baf7a" } };
    const failures = contrastReport(shipped).rows.filter(row => !row.pass);
    expect(failures).toEqual([expect.objectContaining({ theme: "light", fg: "series-3", bg: "surface", min: 3 })]);
  });

  it("reports a missing token and a dark theme that drifted from the OS dark theme", () => {
    const { problems } = contrastReport({ light: { ...themes.light, "ai-soft": undefined as unknown as string }, dark: themes.dark, systemDark: { ...themes.systemDark, "ai-accent": "#000000" } });
    expect(problems).toEqual(expect.arrayContaining([expect.stringMatching(/^light: no --ai-soft/), expect.stringMatching(/--ai-accent is #a48bff in \[data-theme="dark"\] but #000000/)]));
  });
});
