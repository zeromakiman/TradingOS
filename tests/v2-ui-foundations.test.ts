import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ComponentType, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// Shared V2.2 UI foundations: per-device preference cookies, single-choice chips and segments, section disclosures.

vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }), headers: async () => ({ get: () => null }) }));
// A device preference never touches the database: any Supabase client creation fails these tests.
vi.mock("@/lib/supabase/server", () => {
  const forbidden = () => {
    throw new Error("database access in a device preference");
  };
  return { createClient: forbidden, requireUser: forbidden, getUser: forbidden };
});

const { BreakdownExplorer, initialBreakdown } = await import("@/components/edge/breakdown-explorer");
const { DEVICE_PREFERENCES, persistDevicePreference, resolveDevicePreferences } = await import("@/components/shell/device-preferences");
const { ChoiceChips, SegmentedControl } = await import("@/components/ui/choice");
const { hashTargets, scrollBehavior } = await import("@/components/ui/disclosure-hash");
const { SectionDisclosure } = await import("@/components/ui/section-disclosure");
const { getDevicePreferences } = await import("@/lib/account-context");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = fs.readFileSync(path.join(ROOT, "src", "app", "globals.css"), "utf8");
const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
/** createElement with the children as arguments, for components whose props require `children`. */
const withChildren = <P extends { children: ReactNode }>(type: ComponentType<P>, props: Omit<P, "children"> & { key?: string }, ...children: ReactNode[]) =>
  createElement(type as ComponentType<Omit<P, "children">>, props, ...children);

afterEach(() => {
  jar.clear();
  vi.unstubAllGlobals();
});

describe("per-device preference cookies", () => {
  it("resolves each preference from its cookie, falling back to the initial value for a missing or unknown one", () => {
    expect(resolveDevicePreferences(() => undefined)).toEqual({ journalDensity: "compact", explorerSelection: "model", edgeMeasure: "netR" });
    const stored: Record<string, string> = { tos_density: "detailed", tos_explorer: "session", tos_measure: "profitFactor" };
    expect(resolveDevicePreferences(name => stored[name])).toEqual({ journalDensity: "detailed", explorerSelection: "session", edgeMeasure: "profitFactor" });
    expect(resolveDevicePreferences(name => ({ tos_density: "huge", tos_measure: "<script>" })[name])).toMatchObject({ journalDensity: "compact", edgeMeasure: "netR" });
    expect(Object.values(DEVICE_PREFERENCES).map(entry => entry.cookie)).toEqual(["tos_density", "tos_explorer", "tos_measure"]);
  });

  it("reads them on the server from the request cookies, with no database call", async () => {
    jar.set("tos_explorer", "weekday");
    jar.set("tos_measure", "winRate");
    await expect(getDevicePreferences()).resolves.toEqual({ journalDensity: "compact", explorerSelection: "weekday", edgeMeasure: "winRate" });
  });

  it("renders a remembered breakdown in the server HTML, so a phone shows it on first paint without a flash", () => {
    const section = (key: "model" | "session", name: string, group: "Setup" | "Timing", label: string) => ({
      key, name, group, n: 3, title: `Net R ${name.toLowerCase()}`, question: "Which conditions perform?", categoryLabel: "Group", sample: "3 closed trades",
      data: [{ key: `${key}:a`, label, value: "1", valueLabel: "+1.00R" }],
    });
    const sections = [section("model", "By model", "Setup", "MODEL-GROUP"), section("session", "By entry session", "Timing", "SESSION-GROUP")];
    const markup = html(createElement(BreakdownExplorer, { sections, initialSelection: "session", initialMeasure: "netR" }));
    // The phone switch and the grouped list both show the remembered breakdown; only its chart is drawn.
    expect(markup).toMatch(/<option value="session" selected="">By entry session<\/option>/);
    expect(markup).toMatch(/name="edge-breakdown" checked="" value="session"/);
    expect(markup).toContain("SESSION-GROUP");
    expect(markup).not.toContain("MODEL-GROUP");
    expect(initialBreakdown(sections, "riskPercent")).toBe("model");
    expect(initialBreakdown(sections, undefined)).toBe("model");
  });

  it("remembers a new choice in a cookie for the next request, never an unknown value", () => {
    const set = vi.fn(async () => undefined);
    vi.stubGlobal("cookieStore", { set });
    persistDevicePreference("explorerSelection", "session");
    persistDevicePreference("edgeMeasure", "bogus");
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ name: "tos_explorer", value: "session", path: "/", sameSite: "lax" }));
  });

  it("never writes document.cookie: without the Cookie Store API the choice lasts until the page is left", () => {
    vi.stubGlobal("cookieStore", undefined);
    const document = { cookie: "" };
    vi.stubGlobal("document", document);
    persistDevicePreference("journalDensity", "detailed");
    expect(document.cookie).toBe("");
  });
});

describe("single-choice chips and segments", () => {
  const options = [
    { value: "0.25", label: "0.25%" },
    { value: "0.50", label: "0.50%" },
    { value: "1.00", label: "1.00%" },
  ];

  it("are native radio groups with a group label, so the arrow keys move the choice", () => {
    const chips = html(createElement(ChoiceChips, { name: "risk", legend: "Risk per trade", options, defaultValue: "0.50" }));
    expect(chips).toMatch(/^<fieldset class="choice-group"><legend class="choice-legend">Risk per trade<\/legend>/);
    const radios = chips.match(/<input[^>]*>/g) ?? [];
    expect(radios).toHaveLength(3);
    for (const radio of radios) expect(radio).toMatch(/type="radio" name="risk"/);
    expect(radios.filter(radio => radio.includes("checked"))).toEqual([expect.stringContaining('value="0.50"')]);
    const segments = html(createElement(SegmentedControl, { name: "direction", legend: "Direction", options: [{ value: "LONG", label: "Long" }, { value: "SHORT", label: "Short" }], defaultValue: "SHORT" }));
    expect(segments.match(/type="radio" name="direction"/g)).toHaveLength(2);
  });

  it("never show selection by fill alone: a selected chip has a check glyph, a selected segment an accent underline and weight 650", () => {
    expect(css).toMatch(/\.chip-toggle:has\(input:checked\)::before \{\s*content: "✓" \/ "";/);
    expect(css).toMatch(/\.segmented-label\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 -2px 0 var\(--accent\)[^}]*font-weight: 650;/);
  });
});

describe("section disclosures", () => {
  it("are a heading with a native button that names the section and states aria-expanded; the content stays in the HTML", () => {
    const closed = html(withChildren(SectionDisclosure, { id: "definitions", title: "Calculation definitions" }, "Expectancy is the mean R."));
    expect(closed).toContain('<section id="definitions" aria-labelledby="definitions-heading"');
    expect(closed).toMatch(/<h2 id="definitions-heading" tabindex="-1"[^>]*><button type="button" class="disclosure-summary" aria-expanded="false" aria-controls="definitions-panel">/);
    expect(closed).toContain("<span>Calculation definitions</span>");
    expect(closed).toMatch(/<div id="definitions-panel" class="disclosure-body" hidden="">Expectancy is the mean R.<\/div>/);
    const open = html(withChildren(SectionDisclosure, { id: "plan", title: "Show locked plan", headingLevel: 3, defaultOpen: true }, "Plan"));
    expect(open).toMatch(/<h3 id="plan-heading"[^>]*><button[^>]*aria-expanded="true"/);
    expect(open).toContain('<div id="plan-panel" class="disclosure-body">Plan</div>');
  });

  it("open for their own #hash only (encoded or not), which moves focus to the heading", () => {
    expect(hashTargets("#definitions", "definitions")).toBe(true);
    expect(hashTargets("#before%20entry", "before entry")).toBe(true);
    expect(hashTargets("#definitions-2", "definitions")).toBe(false);
    expect(hashTargets("", "definitions")).toBe(false);
    expect(hashTargets("#%E0%A4%A", "%E0%A4%A")).toBe(true);
  });

  it("expand and jump instantly with prefers-reduced-motion", () => {
    expect(scrollBehavior(true)).toBe("auto");
    expect(scrollBehavior(false)).toBe("smooth");
    // The base layer's reduced-motion reset makes every transition (the chevron included) and scroll instant.
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*::before,\s*::after \{[^}]*transition-duration: 0\.01ms !important;[^}]*scroll-behavior: auto !important;/);
  });
});
