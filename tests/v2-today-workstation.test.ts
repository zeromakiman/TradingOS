import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { PhoneSummary } from "@/components/today/period-figures";
import { railPinned } from "@/components/today/rail-rule";
import { currentLabelSide, ribbonModel } from "@/components/today/ribbon-model";
import type { AccountStatusView, OverviewState } from "@/components/today/types";
import { VerdictAnnouncer } from "@/components/today/verdict-announcer";
import { verdictAnnouncement } from "@/components/today/verdict-bar";
import { NO_RISK_PLAN_HEADLINE, statusPill, verdictView } from "@/components/today/view-model";
import { allAccountsOverview } from "@/domain/all-accounts-overview";

// Today as the Option D workstation (EXPERIENCE.md → Today; acceptance TD1–TD9): the rules behind the verdict bar, the
// permission rows, the ribbon, the sticky rail and the phone's performance summary.

const row = (name: string, headline: string, allowed: boolean, tone: AccountStatusView["tone"] = allowed ? "positive" : "negative") =>
  ({ name, headline, allowed, tone, stale: false }) as AccountStatusView;

describe("the verdict bar states the verdict once", () => {
  it("names every blocking reason once, with the accounts it applies to", () => {
    const verdict = verdictView(
      [row("FTMO 100K", "Trading blocked: Dead Pool until 18:00", false), row("Personal 12K", "Trading blocked: Dead Pool until 18:00", false), row("Demo 100K", "Daily trade limit reached", false)],
      "all",
    );
    expect(verdict).toEqual({
      tone: "negative",
      headline: "Trading is blocked on every account",
      reason: "Dead Pool until 18:00 on FTMO 100K and Personal 12K · Daily trade limit reached on Demo 100K",
    });
  });

  it("says how many accounts are blocked, amber (never the blocked red) while some can trade", () => {
    const verdict = verdictView([row("FTMO 100K", "You can trade", true), row("Personal 12K", "Trading blocked: confirm today's balance", false)], "all");
    expect(verdict).toEqual({ tone: "warning", headline: "1 of 2 accounts blocked", reason: "Confirm today's balance on Personal 12K" });
    expect(verdictView([row("FTMO 100K", "You can trade", true), row("Demo 100K", "You can trade", true)], "all")).toEqual({
      tone: "positive", headline: "You can trade on every account", reason: null,
    });
  });

  it("uses the account's own headline in one account's Today (its reasons are listed with their actions)", () => {
    expect(verdictView([row("FTMO 100K", "Trading blocked: Dead Pool until 18:00", false)], "account")).toEqual({
      tone: "negative", headline: "Trading blocked: Dead Pool until 18:00", reason: null,
    });
  });

  it("announces a change of verdict once, politely, and nothing on the first render", () => {
    const html = renderToStaticMarkup(createElement(VerdictAnnouncer, { message: "Trading is blocked on every account" }));
    expect(html).toBe('<p role="status" aria-live="polite" aria-atomic="true" class="sr-only"></p>');
    expect(verdictAnnouncement({ verdict: { tone: "negative", headline: "Trading is blocked on every account", reason: "Dead Pool until 18:00 on FTMO 100K" } })).toBe(
      "Trading is blocked on every account. Dead Pool until 18:00 on FTMO 100K",
    );
  });
});

describe("permission rows name the state in a pill", () => {
  it("maps each dailyStatusV2 headline to a short state; the sentence stays in the verdict bar", () => {
    const pill = (headline: string, allowed = false, extra: Partial<{ stale: boolean; tone: "positive" | "warning" | "negative" }> = {}) =>
      statusPill({ allowed, stale: false, headline, tone: allowed ? "positive" : "negative", ...extra });
    expect(pill("Trading blocked: Dead Pool until 18:00")).toEqual({ label: "Dead Pool", tone: "negative" });
    expect(pill("Daily trade limit reached")).toEqual({ label: "Limit reached", tone: "negative" });
    expect(pill("Daily loss limit reached")).toEqual({ label: "Loss limit reached", tone: "negative" });
    expect(pill("Daily risk cap reached")).toEqual({ label: "Risk cap reached", tone: "negative" });
    expect(pill("Trading blocked: confirm today's balance")).toEqual({ label: "Confirm balance", tone: "negative" });
    expect(pill("You can trade", true)).toEqual({ label: "Open", tone: "positive" });
    expect(pill("You can trade", true, { tone: "warning" })).toEqual({ label: "Open", tone: "warning" });
    expect(pill(NO_RISK_PLAN_HEADLINE, false, { tone: "warning" })).toEqual({ label: "No risk plan", tone: "warning" });
    expect(pill("Usage is from another day", false, { stale: true })).toEqual({ label: "Refresh needed", tone: "warning" });
  });
});

describe("the session ribbon (TD9)", () => {
  it("puts the current segment's label in the half the now-marker is not in, at every minute of the day", () => {
    const day = Date.parse("2026-12-02T05:00:00.000Z"); // 00:00 UTC−5
    for (let minute = 0; minute < 1440; minute += 7) {
      const model = ribbonModel(day + minute * 60_000);
      const current = model.segments.find(segment => segment.current);
      if (!current) throw new Error(`no current segment at minute ${minute}`);
      const side = currentLabelSide(current, model.minute);
      const middle = current.from + (current.to - current.from) / 2;
      // The label (narrower than half the segment) sits in the other half than the marker.
      expect(side === "end" ? model.minute < middle : model.minute >= middle, `minute ${minute}`).toBe(true);
    }
  });
});

describe("the sticky rail (TD1, Pattern semantics)", () => {
  it("pins only while all of it fits under the top bar, so it unsticks when taller than the window or at 200% text", () => {
    // 1440×730: a 658 px rail under the 56 px top bar fits; one more pixel does not leave room for the gaps.
    expect(railPinned({ railHeight: 658, viewportHeight: 730, topOffset: 56 })).toBe(true);
    expect(railPinned({ railHeight: 667, viewportHeight: 730, topOffset: 56 })).toBe(false);
    // 200% text halves the CSS viewport: the same rail scrolls with the page.
    expect(railPinned({ railHeight: 658, viewportHeight: 500, topOffset: 56 })).toBe(false);
    expect(railPinned({ railHeight: 0, viewportHeight: 1000, topOffset: 56 })).toBe(false);
  });
});

describe("the phone performance summary (TD7)", () => {
  const trade = (id: string, currency: string, net: string, r: string | null) => ({
    id, account_id: currency === "USD" ? "usd-account" : "eur-account", currency, net_pnl: net, realized_r: r, exited_at: "2026-12-02T15:00:00Z", outcome: "WIN",
  });
  const state: OverviewState = {
    range: "d",
    currency: null,
    figures: allAccountsOverview({
      range: "d", today: "2026-12-02", truncated: false,
      trades: [trade("t1", "USD", "1686.30", "3.06"), trade("t2", "USD", "-295.00", "-0.79")] as never,
      accounts: [
        { id: "usd-account", name: "FTMO 100K", currency: "USD", status: "ACTIVE" },
        { id: "eur-account", name: "Personal 12K", currency: "EUR", status: "ACTIVE" },
      ],
      balances: [{ accountId: "usd-account", currency: "USD", balance: "112151.29", day: "2026-12-02" }],
    }),
  };

  it("is a native button with the period, Total R and net P&L per currency, closed on every visit", () => {
    const html = renderToStaticMarkup(createElement(PhoneSummary, { state, mode: "all" }));
    expect(html).toMatch(/<button type="button" aria-expanded="false" aria-controls="today-summary-[^"]+"/);
    expect(html).toContain("+2.27R · +$1,391.30 · €0.00");
    expect(html).toContain("Performance summary, Today: Total R +2.27R, net P&amp;L +$1,391.30, €0.00");
    // The panel is a labelled region, hidden until opened; it adds only what the button does not show.
    expect(html).toMatch(/<section id="today-summary-[^"]+" aria-label="Performance summary · Today" hidden=""/);
    for (const part of ["Win rate", "Avg R", "Early", "Trades", "Chart and P&amp;L by account ↓"]) expect(html, part).toContain(part);
    expect(html).toContain("Balances $112,151.29, the sum of last recorded balances per currency, not live equity, recorded Dec 2.");
    expect(html).toContain('href="#today-performance"');
  });
});
