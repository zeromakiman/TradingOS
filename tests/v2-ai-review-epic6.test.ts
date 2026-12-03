import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Epic 6 · Review and AI (EXPERIENCE.md › Facts-first AI card, Cost and budget, Adopt AI text, Previous AI review link;
// acceptance criteria R1–R9): the canonical cost strings, facts before the AI, adopting AI text without writing, the
// budget beside the button and the period links. Rendered on the server; no request is sent.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

import { budgetPresentation, type BudgetSnapshot } from "@/ai/budget";
import {
  ADOPT_PLAN_TTL_MS, adoptableText, adoptSourceLine, appendAdopted, parsePlanAdoption,
} from "@/components/ai/adopt";
import { aiBudgetLine, aiMonthUsageText, budgetMonthStart, type MonthUsageRow } from "@/components/ai/ai-budget-summary";
import { AiCard, type AiCardProps } from "@/components/ai/ai-card";
import { AiScreenshotPicker, type AiScreenshotOption } from "@/components/ai/ai-screenshot-picker";
import { aiCostText, type CostAccounting } from "@/components/ai/model";
import { EvidenceSelectionProvider } from "@/components/evidence/selection";
import type { FunctionComponent } from "react";
import { historyMonthUsage } from "@/components/review/history-view";
import type { HistoryContent } from "@/components/review/review-data";
import { previousReviewed } from "@/components/review/review-data";

const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const accounting = (patch: Partial<CostAccounting>): CostAccounting => ({ reservedMicros: 50_000, chargedMicros: null, disposition: null, ...patch });

describe("R1 · one canonical cost string per request, from the loaded accounting fields", () => {
  it("names the cost of a completed request", () => {
    expect(aiCostText(accounting({ chargedMicros: 20_000, disposition: "SETTLED" }), "COMPLETED")).toBe("Cost €0.02");
    // Sub-cent costs round up, as every budget figure does (a cost is never understated).
    expect(aiCostText(accounting({ chargedMicros: 8_000, disposition: "SETTLED" }), "COMPLETED")).toBe("Cost €0.01");
  });

  it("says a failure released its hold and charged nothing", () => {
    expect(aiCostText(accounting({ disposition: "CANCELLED" }), "FAILED")).toBe("Held €0.05 · released, nothing charged");
    expect(aiCostText(accounting({ chargedMicros: 0, disposition: "SETTLED" }), "FAILED")).toBe("Held €0.05 · released, nothing charged");
    expect(aiCostText(accounting({ holdExpired: true }), "FAILED")).toBe("Held €0.05 · released, nothing charged");
    const noUsage = { decision: "NO_PROVIDER_USAGE_CONFIRMED" as const, reconciledMicros: 0, releasedMicros: 50_000, additionalMicros: 0 };
    expect(aiCostText(accounting({ disposition: "UNCERTAIN", accountingReview: noUsage }), "FAILED")).toBe("Held €0.05 · released, nothing charged");
  });

  it("says a failure with a recorded cost charged it and released the rest", () => {
    expect(aiCostText(accounting({ chargedMicros: 20_000, disposition: "SETTLED" }), "FAILED")).toBe("€0.02 charged · rest of the hold released");
    const confirmed = { decision: "USAGE_CONFIRMED" as const, reconciledMicros: 20_000, releasedMicros: 30_000, additionalMicros: 0 };
    expect(aiCostText(accounting({ disposition: "UNCERTAIN", accountingReview: confirmed }), "FAILED")).toBe("€0.02 charged · rest of the hold released");
    // Nothing of the hold was left to release: the cost alone.
    expect(aiCostText(accounting({ chargedMicros: 50_000, disposition: "SETTLED" }), "FAILED")).toBe("Cost €0.05");
  });

  it("keeps an unconfirmed cost as held, awaiting review", () => {
    expect(aiCostText(accounting({ disposition: "UNCERTAIN" }), "FAILED")).toBe("Held €0.05 · awaiting accounting review");
    expect(aiCostText(accounting({ disposition: "UNCERTAIN" }), "COMPLETED")).toBe("Held €0.05 · awaiting accounting review");
    expect(aiCostText(accounting({ disposition: null }), "FAILED")).toBe("Held €0.05 · awaiting accounting review");
  });

  it("shows nothing while a request runs, and €0.00 when nothing was held", () => {
    expect(aiCostText(accounting({}), "IN_PROGRESS")).toBeNull();
    expect(aiCostText(accounting({ reservedMicros: null }), "FAILED")).toBe("Cost €0.00");
  });
});

const CARD: AiCardProps = {
  title: "Week of Nov 9–15",
  operationLabel: "Weekly Review",
  completedAt: "2026-11-18T20:28:00Z",
  status: "COMPLETED",
  cost: "Cost €0.02",
  facts: [{ label: "Sample", value: "3 trades" }, { label: "Net R", value: "+4.43R" }],
  factsNote: "3 completed trades — early sample.",
  headline: { label: "Summary", text: "3 completed trades this week.", sources: [{ label: "Sample · 3 trades", kind: "sample" }] },
  sections: [
    { heading: "Went well", items: [{ text: "Every plan was locked.", sources: [{ label: "Sample · 3 trades", kind: "sample" }] }] },
    { heading: "Needs attention", items: [{ text: "Note early closes.", sources: [{ label: "US100 long · Nov 9", kind: "trade", href: "/trades/x" }] }] },
    { heading: "Focus next", items: [{ text: "Write the invalidation.", sources: [] }] },
  ],
  phoneFirst: ["Needs attention", "Focus next"],
  sectionActions: { "Focus next": createElement("span", { "data-test": "adopt" }, "Add to today's plan") },
};

const card = (props: Partial<AiCardProps> = {}) => renderToStaticMarkup(createElement(AiCard, { ...CARD, ...props }));

describe("R4 · facts first, then the AI, each a labelled region", () => {
  it("puts the labelled facts block before the labelled AI block, with the cost beside the status line", () => {
    const html = card();
    const text = visible(html);
    expect(text).toContain("Weekly Review · Completed");
    expect(html).toMatch(/<span class="cost-chip" data-zone="cost">Cost €0.02<\/span>/);
    const facts = html.indexOf('class="facts-block');
    const ai = html.indexOf('class="ai-block');
    expect(facts).toBeGreaterThan(0);
    expect(ai).toBeGreaterThan(facts);
    for (const [region, label] of [["facts-block", "From Trading OS · deterministic"], ["ai-block", "AI interpretation · advisory"]] as const) {
      const match = new RegExp(`<section aria-labelledby="([^"]+)" class="${region}[^"]*"`).exec(html);
      expect(match).not.toBeNull();
      expect(html).toMatch(new RegExp(`<p id="${match?.[1]}"[^>]*>.*?${label.replace("·", "·")}</p>`));
    }
  });

  it("shows figures at figure size, never smaller than the AI text, and a sentence-long fact at text size", () => {
    const html = card({ facts: [{ label: "Plan", value: "No pre-trade plan recorded" }, { label: "Realized R", value: "+1.26R" }] });
    expect(html).toContain('<dd class="facts-figure">+1.26R</dd>');
    expect(html).toContain('<dd class="facts-figure" data-size="text">No pre-trade plan recorded</dd>');
    // AI sentences use the body size (no smaller text class).
    expect(html).toMatch(/<p class="leading-6 text-text">Note early closes\.<\/p>/);
  });

  it("shows the sample once, in the facts block, and keeps the other citations", () => {
    const html = card();
    expect(html.match(/data-kind="sample"/g) ?? []).toHaveLength(0);
    expect(visible(html)).toContain("Sample 3 trades");
    expect(html).toContain('data-kind="trade"');
  });

  it("orders Needs attention and Focus next first on the phone, and keeps the written order on desktop", () => {
    const html = card();
    const order = (heading: string) => new RegExp(`class="([^"]*)" data-section="${heading}"`).exec(html)?.[1] ?? "";
    expect(order("Needs attention")).toContain("max-md:order-1");
    expect(order("Focus next")).toContain("max-md:order-2");
    expect(order("Went well")).toContain("max-md:order-4");
    // The DOM (and desktop) order is the contract's.
    expect(html.indexOf('data-section="Went well"')).toBeLessThan(html.indexOf('data-section="Needs attention"'));
    // A card without phone order carries no order classes.
    expect(card({ phoneFirst: [] })).not.toContain("max-md:order-");
  });

  it("puts an adopt action under its section only", () => {
    const html = card();
    const focus = html.indexOf('data-section="Focus next"');
    expect(html.indexOf('data-test="adopt"')).toBeGreaterThan(focus);
    expect(html.match(/data-test="adopt"/g)).toHaveLength(1);
  });

  it("shows a failure's cost string with its explanation, and no AI block", () => {
    const html = card({ status: "FAILED", cost: "Held €0.05 · released, nothing charged", failure: { reason: "The AI provider did not respond in time.", accounting: "Nothing was charged; the held amount was released." } });
    expect(visible(html)).toContain("Held €0.05 · released, nothing charged");
    expect(html).not.toContain("ai-block");
    expect(html).toContain("facts-block");
  });
});

describe("R6 · adopting AI text pre-fills, appends and never writes", () => {
  it("appends the text and its removable source line below what is already written", () => {
    const adopted = { text: "Keep writing the invalidation.", source: "From AI review · Nov 18" };
    expect(appendAdopted("", adopted)).toBe("Keep writing the invalidation.\nFrom AI review · Nov 18");
    expect(appendAdopted("Bias: long above 18,200.\n\n", adopted)).toBe("Bias: long above 18,200.\n\nKeep writing the invalidation.\nFrom AI review · Nov 18");
  });

  it("names the review's day in the source line", () => {
    expect(adoptSourceLine("2026-11-18T20:28:00Z")).toBe("From AI review · Nov 18");
  });

  it("takes every item of the section in full, by the section's id", () => {
    const full = [
      { id: "summary", items: [{ text: "Summary." }] },
      { id: "focusNext", items: [{ text: "First focus. With detail." }, { text: "Second focus." }] },
    ];
    expect(adoptableText(full, ["focusNext", "monitorNext"])).toBe("First focus. With detail.\nSecond focus.");
    expect(adoptableText([{ id: "monitorNext", items: [{ text: "Monitor this." }] }], ["focusNext", "monitorNext"])).toBe("Monitor this.");
    expect(adoptableText(full, ["keyLesson"])).toBeNull();
    expect(adoptableText(null, ["keyLesson"])).toBeNull();
  });

  it("hands the plan text to the same account's Today only, while it is fresh", () => {
    const now = Date.UTC(2026, 11, 3, 15);
    const raw = JSON.stringify({ accountId: "a", text: "Focus.", source: "From AI review · Dec 1", at: now - 1000 });
    expect(parsePlanAdoption(raw, "a", now)).toEqual({ text: "Focus.", source: "From AI review · Dec 1" });
    expect(parsePlanAdoption(raw, "b", now)).toBeNull();
    expect(parsePlanAdoption(raw, "a", now + ADOPT_PLAN_TTL_MS + 1000)).toBeNull();
    expect(parsePlanAdoption("not json", "a", now)).toBeNull();
    expect(parsePlanAdoption(null, "a", now)).toBeNull();
  });
});

const snapshot = (patch: Partial<BudgetSnapshot> = {}): BudgetSnapshot => ({
  enabled: true, budgetCents: 1000, usedMicros: 1_400, heldMicros: 0, uncertain: false, period: "2026-11-01", resetAt: "2026-12-01T05:00:00.000Z", ...patch,
});

describe("R2 · the budget beside the button, and the month's requests only when the month is complete", () => {
  it("says what is left of the month's budget and when it resets", () => {
    const s = snapshot({ usedMicros: 140_000 });
    expect(aiBudgetLine({ snapshot: s, presentation: budgetPresentation(s, true) })).toBe("€9.86 of €10.00 left this month · resets Dec 1");
    expect(aiBudgetLine(null)).toBeNull();
    expect(aiBudgetLine({ snapshot: null, presentation: null })).toBeNull();
  });

  const row = (requestedAt: string, chargedMicros: number | null, disposition: string | null = "SETTLED"): MonthUsageRow => ({
    requestedAt, status: "COMPLETED", technical: { reservedMicros: 50_000, chargedMicros, disposition },
  });

  it("counts the month's requests from 00:00 UTC−5 on the 1st and averages their recorded cost", () => {
    expect(new Date(budgetMonthStart("2026-11-01") ?? 0).toISOString()).toBe("2026-11-01T05:00:00.000Z");
    const rows = [row("2026-11-20T10:00:00Z", 20_000), row("2026-11-02T10:00:00Z", 10_000), row("2026-11-01T04:59:00Z", 50_000), row("2026-11-03T10:00:00Z", null, "CANCELLED")];
    // Three requests in the month (one just before it is not), costs 0.02, 0.01 and 0 → average €0.01.
    expect(aiMonthUsageText(rows, "2026-11-01")).toBe("3 requests this month · average €0.01");
    expect(aiMonthUsageText([row("2026-11-20T10:00:00Z", null, null)], "2026-11-01")).toBe("1 request this month");
    expect(aiMonthUsageText([], "2026-11-01")).toBeNull();
  });

  const content = (patch: Partial<HistoryContent>, rows: (MonthUsageRow & { accountId: string })[]): HistoryContent =>
    ({
      kind: "history", historyKind: "all", newestHref: null, olderHref: null, error: null,
      groups: [{ key: "d", day: null, label: "Day", entries: rows }],
      ...patch,
    }) as unknown as HistoryContent;

  it("leaves the line out unless the page lists every request of that account's month", () => {
    const rows = [{ ...row("2026-11-20T10:00:00Z", 20_000), accountId: "a" }];
    expect(historyMonthUsage(content({}, rows), "a", "2026-11-01")).toBe("1 request this month · average €0.02");
    // An older page exists and this one does not reach back past the month's start: incomplete.
    expect(historyMonthUsage(content({ olderHref: "/review/history?before=x" }, rows), "a", "2026-11-01")).toBeNull();
    // It does reach back past the start: complete.
    const reaching = [...rows, { ...row("2026-10-30T10:00:00Z", 10_000), accountId: "a" }];
    expect(historyMonthUsage(content({ olderHref: "/review/history?before=x" }, reaching), "a", "2026-11-01")).toBe("1 request this month · average €0.02");
    // Not the newest page, a kind filter, another account's rows, or no budget month.
    expect(historyMonthUsage(content({ newestHref: "/review/history" }, rows), "a", "2026-11-01")).toBeNull();
    expect(historyMonthUsage(content({ historyKind: "periodic" }, rows), "a", "2026-11-01")).toBeNull();
    expect(historyMonthUsage(content({}, [...rows, { ...row("2026-11-21T10:00:00Z", 1), accountId: "b" }]), "a", "2026-11-01")).toBeNull();
    expect(historyMonthUsage(content({}, rows), "a", null)).toBeNull();
  });
});

describe("R5 · the previous AI review comes from the periods already read", () => {
  it("finds the latest reviewed period before the selected one", () => {
    expect(previousReviewed(new Set(["2026-10-26", "2026-11-02", "2026-11-16"]), "2026-11-09")).toBe("2026-11-02");
    expect(previousReviewed(new Set(["2026-09", "2026-07"]), "2026-10")).toBe("2026-09");
    expect(previousReviewed(new Set(["2026-11-16"]), "2026-11-09")).toBeNull();
    expect(previousReviewed(undefined, "2026-11-09")).toBeNull();
  });
});

describe("R7 · the AI screenshot picker is the gallery's own selection", () => {
  // The provider takes its children as createElement's third argument.
  const Selection = EvidenceSelectionProvider as FunctionComponent<{ max: number; initialSelected?: string[] }>;
  const options: AiScreenshotOption[] = [
    { id: "e1", name: "M5 chart", time: "15:28", thumbUrl: "/api/evidence/e1?variant=thumb" },
    { id: "e2", name: "H1 chart", time: "15:30", thumbUrl: "/api/evidence/e2?variant=thumb" },
  ];

  it("lists the trade's thumbnails as labelled checkboxes reflecting the selection", () => {
    const html = renderToStaticMarkup(
      createElement(Selection, { max: 4, initialSelected: ["e2"] }, createElement(AiScreenshotPicker, { options })),
    );
    expect(visible(html)).toContain("Screenshots to include (1 of 4)");
    expect(html).toContain('aria-label="Include M5 chart, 15:28"');
    expect(html).toContain('src="/api/evidence/e1?variant=thumb"');
    const boxes = html.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).not.toContain("checked");
    expect(boxes[1]).toContain('checked=""');
  });

  it("renders nothing outside the gallery's selection or without screenshots", () => {
    expect(renderToStaticMarkup(createElement(AiScreenshotPicker, { options }))).toBe("");
    expect(renderToStaticMarkup(createElement(Selection, { max: 4 }, createElement(AiScreenshotPicker, { options: [] })))).toBe("");
  });
});
