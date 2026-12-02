import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { ClosedTodaySection } from "./closed-section";
import { TODAY_TITLE } from "./copy";
import { LiveTradesSection } from "./live-section";
import { NotesSection } from "./notes-section";
import { KpiRow, PerformanceHeader, PeriodControl, periodNote, PhoneSummary, PnlByAccountCard, PnlChartCard } from "./period-figures";
import { PlansWaitingSection } from "./plans-section";
import { RailPin } from "./rail-pin";
import { EmptyDay, NoActiveAccounts, Onboarding } from "./start-panels";
import { AccountPermissions } from "./status-section";
import type { TodayPage, TodayView } from "./types";
import { VerdictBar } from "./verdict-bar";

/**
 * Today (docs/V2_ARCHITECTURE.md §14.1; Option D, EXPERIENCE.md → Information Architecture): the trading workstation of
 * the account context, in All Accounts or one account.
 * - Desktop: the header with D/W/M/Y/All, the five KPI cards with the balances caveat, the verdict bar with the session
 *   ribbon, then a 65/35 workspace: live trades, plans waiting, closed today and notes beside a sticky rail (account
 *   permissions, the cumulative P&L chart, P&L by account in All Accounts). The rail stacks under the work column below
 *   1280 px.
 * - Phone: cockpit first (verdict, the swipeable permission strip, live cards), the performance summary button in the
 *   header, and the chart and P&L by account at the end.
 * Every figure appears once. Server-rendered from `TodayPage`; only clocks, toggles and inline actions are client components.
 */

/** The period parts: rendered from the snapshot on D, streamed behind their own boundaries on an explicit W/M/Y/All. */
export interface PeriodSlots {
  kpis: ReactNode;
  summary: ReactNode;
  chart: ReactNode;
  accounts: ReactNode;
}

function snapshotSlots(view: TodayView): PeriodSlots {
  const state = view.overview ?? null;
  const mode = view.context.mode;
  return {
    kpis: <KpiRow state={state} mode={mode} />,
    summary: <PhoneSummary state={state} mode={mode} />,
    chart: <PnlChartCard state={state} display={view.display} mode={mode} />,
    accounts: mode === "all" ? <PnlByAccountCard state={state} /> : null,
  };
}

function Header({ view, summary }: { view: TodayView; summary: ReactNode }) {
  return (
    <div className="today-header">
      <PageHeader
        className="mb-0 min-w-0"
        eyebrow={view.dayLabel}
        title={TODAY_TITLE}
        description={
          // Hidden on phones (globals.css: the account selector above names the context).
          <>
            {/* An account name of up to 100 characters wraps, even one without spaces, instead of widening the page. */}
            <span className="font-medium break-words text-1">{view.context.label}</span> · {view.context.detail}
            {/* The day is always the UTC−5 strategy day; say so when times are shown in another zone. */}
            {view.display.mode !== "strategy" && <span> · {view.zoneNote}</span>}
          </>
        }
      />
      <div className="flex flex-col items-end gap-1 max-md:hidden">
        <p className="t-caption">Period · {periodNote(view.range).replace(/^Trades/, "trades")}</p>
        <PeriodControl range={view.range} currency={view.overview?.currency ?? null} />
      </div>
      {summary}
    </div>
  );
}

function Workspace({ view, period }: { view: TodayView; period: PeriodSlots }) {
  const mode = view.context.mode;
  const live = view.live.length > 0;
  return (
    <div className="flex flex-col gap-2 md:gap-3.5">
      <Header view={view} summary={period.summary} />
      {period.kpis}
      <VerdictBar view={view} />
      <div className="today-workspace">
        <div className="today-work">
          {/* TD8: without live trades the column opens on Plans waiting; no empty Live trades section renders. */}
          {live && (
            <div className="today-slot-live">
              <LiveTradesSection trades={view.live} nowIso={view.now} showAccount={view.showAccount} truncated={view.liveTruncated} journalHref={view.liveJournalHref} />
            </div>
          )}
          {view.empty ? (
            <div className="today-slot-plans">
              <EmptyDay planHref={view.newTradeHrefs.plan} liveHref={view.newTradeHrefs.live} />
            </div>
          ) : (
            <>
              <div className="today-slot-plans">
                <PlansWaitingSection plans={view.plans} showAccount={view.showAccount} />
              </div>
              <div className="today-slot-closed">
                <ClosedTodaySection trades={view.closed} showAccount={view.showAccount} journalHref={view.closedJournalHref} truncated={view.closedTruncated} />
              </div>
            </>
          )}
          <div className="today-slot-notes">
            <NotesSection notes={view.notes} />
          </div>
        </div>
        <RailPin>
          <div className="today-slot-permissions">
            <AccountPermissions statuses={view.status} mode={mode} showToday={view.range !== "d"} />
          </div>
          <div className="today-slot-performance flex min-w-0 flex-col gap-3">
            <PerformanceHeader state={view.overview ?? { range: view.range, figures: null, currency: null }} mode={mode} />
            {period.chart}
            {period.accounts}
          </div>
        </RailPin>
      </div>
      {/* Phones: keeps the end of the page clear of the live trades' quick-action dock. */}
      {live && <div aria-hidden="true" className="-mt-2 h-14 md:hidden" />}
    </div>
  );
}

export function TodayScreen({ page, period }: { page: TodayPage; period?: PeriodSlots }) {
  switch (page.kind) {
    case "today":
      return <Workspace view={page.view} period={period ?? snapshotSlots(page.view)} />;
    case "onboarding":
      return (
        <div className="flex flex-col gap-6">
          <PageHeader className="mb-0" eyebrow={page.dayLabel} title={TODAY_TITLE} description="Set up the trading account you trade on to start your day." />
          <Onboarding />
        </div>
      );
    case "no-active":
      return (
        <div className="flex flex-col gap-6">
          <PageHeader className="mb-0" eyebrow={page.dayLabel} title={TODAY_TITLE} />
          <NoActiveAccounts archivedCount={page.archivedCount} />
        </div>
      );
  }
}
