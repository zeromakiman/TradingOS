import Decimal from "decimal.js";
import { ArrowRight, BookOpen, ChartNoAxesCombined, ChevronLeft, CircleAlert, CircleCheck, Info, OctagonAlert, Plus, Settings2, TriangleAlert } from "lucide-react";
import Link from "@/components/ui/app-link";
import type { ReactNode } from "react";
import { type AccountMetrics, BALANCE_FROM_TRADES_LABEL } from "@/domain/account-metrics";
import type { DailyAction, DailyStatus } from "@/domain/daily-status";
import { formatMoney, formatR, formatSignedMoney, plural } from "@/domain/format";
import { type CalendarMode, sampleCaveat } from "@/domain/performance";
import { formatDateTime, formatDay, strategyDay, strategyDayLabel, type TimeDisplay } from "@/domain/time-display";
import { DivergingBarChart } from "@/components/charts/bar-chart";
import { CalendarHeatmap } from "@/components/charts/calendar-heatmap";
import { formatTickMoney, formatTickR } from "@/components/charts/format";
import { LineChart } from "@/components/charts/line-chart";
import type { CalendarHeatmapDay, ChartDatum } from "@/components/charts/types";
import { StatusPill } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { Stat } from "@/components/ui/stat";
import { BreakdownExplorer } from "@/components/edge/breakdown-explorer";
import type { Measure } from "@/components/edge/measures";
import { type BreakdownSection, breakdownSample, groupSection, measureGroup, rCoverage, withoutRiskLabel } from "@/components/edge/model";
import { DAYS_QUESTION, DaysSwitch } from "@/components/edge/results-charts";
import { ViewPanel, ViewSwitch, ViewSwitchButtons } from "@/components/edge/view-switch";
import { edgeAccountHistoryHref } from "@/components/edge/query";
import type { AccountDashboard } from "@/lib/accounts-data";
import { accountHistoryDrill, accountHistoryJournalHref, breakdownHref, closedOnHref, type DrillDown, MAX_LEDGER_ROWS, tradeHref } from "@/lib/performance-data";
import { ConfirmUnchangedButton } from "./account-values-forms";
import { connectionLabel } from "./accounts-overview";
import { ContextSwitchScope } from "./context-switch-scope";
import { ARCHIVED_DASHBOARD_COPY, manageHref, planTradeHref, recordLiveTradeHref, typeAndBroker } from "./copy";
import { RiskPlanTable } from "./risk-plan-table";
import { TradeRows } from "./trade-rows";
import { HIT_AREA, KnownValue, Money, RValue, SignedMoney, STAT_GRID_4, STAT_GRID_5, TEXT_LINK, UnknownValue } from "./values";

/**
 * Account dashboard (docs/V2_ARCHITECTURE.md §9.4, §13.6, §14.8): what the trader recorded and what the account's
 * closed trades add up to, in the account's own currency. Every chart answers one question, has a table view and
 * drills into trades (points open the trade; days open the Journal filtered to that day). Live trades move to the top
 * while any exist (the next action, as on Today §14.1). An archived account can't be the working context (§9.2), so its
 * dashboard never links to a switch to it: its Journal, EDGE and drill-down links open All Accounts with the read-only
 * account filter instead (`historyLinks`). An active account's Plan Trade and Record Live Trade name it (`?account=`),
 * whatever the context. R figures count the closed trades with a recorded risk and say how many have none (§9.3).
 * When the account's trades could not all be read, no result or chart is drawn from part of them (`TooManyTrades`).
 */

/** The account's trade figures once every trade was read (`metrics.tradesUnknown === null`). */
type KnownFigures = Extract<AccountMetrics, { tradesUnknown: null }>;

const D = Decimal.clone({ precision: 100 });
/** The daily P&L bars stay readable: the most recent trading days with exits. */
export const DAILY_DAYS = 30;

export const CALENDAR_MODE_PARAMS: Readonly<Record<CalendarMode, string>> = Object.freeze({ NET_R: "net-r", NET_PNL: "net-pnl", GROSS_LOSS: "loss", COUNT: "trades" });
const CALENDAR_MODE_LABELS: Readonly<Record<CalendarMode, string>> = Object.freeze({ NET_R: "Net R", NET_PNL: "Net P&L", GROSS_LOSS: "Loss", COUNT: "Trades" });
const CALENDAR_VALUE_NAMES: Readonly<Record<CalendarMode, string>> = Object.freeze({ NET_R: "Net R", NET_PNL: "Net P&L", GROSS_LOSS: "Gross realized loss", COUNT: "Closed trades" });

export function parseCalendarMode(value: string | string[] | undefined): CalendarMode {
  const text = Array.isArray(value) ? value[0] : value;
  const entry = Object.entries(CALENDAR_MODE_PARAMS).find(([, param]) => param === text);
  return (entry?.[0] as CalendarMode | undefined) ?? "NET_R";
}

export function dashboardHref(accountId: string, month: string, mode: CalendarMode): string {
  const params = new URLSearchParams({ month });
  if (mode !== "NET_R") params.set("mode", CALENDAR_MODE_PARAMS[mode]);
  return `/accounts/${accountId}?${params.toString()}#calendar`;
}

export interface AccountDashboardViewProps {
  dashboard: AccountDashboard;
  display: TimeDisplay;
  month: string;
  mode: CalendarMode;
  /** The header's trading-account context of this request: `all` or an account id (see ContextSwitchScope). */
  currentContext: string;
  /** The device's breakdown and measure (cookies `tos_explorer`, `tos_measure`). */
  preferences?: AccountDashboardPreferences;
}

/**
 * The account's Journal and EDGE: an active account becomes the context (the data layer's links); an archived one,
 * which can never be the context (§9.2), opens in All Accounts with the read-only account filter.
 */
function historyLinks(dashboard: AccountDashboard): { journal: string; edge: string; manage: string } {
  const { account, links } = dashboard;
  if (account.status !== "ARCHIVED") return links;
  return { journal: accountHistoryJournalHref(account.id), edge: edgeAccountHistoryHref(account.id), manage: links.manage };
}

// ---------------------------------------------------------------------------------------------------------
// Header and today's status.
// ---------------------------------------------------------------------------------------------------------
/**
 * Plan Trade and Record Live Trade on this account (`?account=`): they open the forms with this account selected,
 * whatever the header's context was, and make it the context (§9.2). Archived accounts take no new trades. This is the
 * page's only pair (the explanation shown before the first closed trade does not repeat it), named as in the top bar,
 * and it stays secondary: the top bar's Plan Trade is the screen's primary action.
 */
function NewTradeLinks({ dashboard }: { dashboard: AccountDashboard }) {
  const { account } = dashboard;
  if (account.status !== "ACTIVE") return null;
  return (
    <>
      <Link href={planTradeHref(account.id)} prefetch={false} className={buttonClasses({ variant: "secondary" })} aria-label={`Plan Trade on ${account.name}`}>
        <Plus aria-hidden="true" />
        Plan Trade
      </Link>
      <Link href={recordLiveTradeHref(account.id)} prefetch={false} className={buttonClasses({ variant: "secondary" })} aria-label={`Record Live Trade on ${account.name}`}>
        <Plus aria-hidden="true" />
        Record Live Trade
      </Link>
    </>
  );
}

function DashboardHeader({ dashboard, display }: { dashboard: AccountDashboard; display: TimeDisplay }) {
  const { account, metrics } = dashboard;
  const links = historyLinks(dashboard);
  const archived = account.status === "ARCHIVED";
  const parts = [typeAndBroker(account.type, account.broker), metrics.platform.label, connectionLabel(dashboard.connection, display), account.currency];
  return (
    <PageHeader
      className="mb-0"
      eyebrow={
        <Link href="/accounts" className="inline-flex min-h-10 items-center gap-1 text-text-2 hover:text-text pointer-coarse:min-h-11">
          <ChevronLeft aria-hidden="true" className="size-4" />
          Accounts
        </Link>
      }
      title={account.name}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{[...new Set(parts)].join(" · ")}</span>
          {archived && <StatusPill tone="muted">Archived</StatusPill>}
        </span>
      }
      actions={
        <>
          <NewTradeLinks dashboard={dashboard} />
          <Link href={links.journal} prefetch={false} className={buttonClasses({ variant: "secondary" })}>
            <BookOpen aria-hidden="true" />
            Journal
          </Link>
          <Link href={links.manage} className={buttonClasses({ variant: "secondary" })}>
            <Settings2 aria-hidden="true" />
            Manage
          </Link>
        </>
      }
    />
  );
}

function actionHref(action: DailyAction, dashboard: AccountDashboard): string {
  switch (action.kind) {
    case "CONFIRM_ACCOUNT_VALUES":
      return manageHref(dashboard.account.id, "account-values");
    case "ADD_EXTERNAL_LOSS":
      return manageHref(dashboard.account.id, "external-losses");
    case "ADD_ENTRY_DETAILS":
      return "#live-trades";
    case "REFRESH":
      return `/accounts/${dashboard.account.id}`;
  }
}

const TODAY_HEADING = "account-today";

/** "Used today: 1 planned · 0 recorded live", each count kept with its words when the hint wraps on a phone. */
function usedToday(planned: number, unplanned: number): string {
  return `Used today: ${planned}\u00a0planned · ${unplanned}\u00a0recorded\u00a0live`;
}

function TodayCard({ dashboard, status }: { dashboard: AccountDashboard; status: DailyStatus }) {
  const { workspace, account } = dashboard;
  const observation = workspace.observation;
  const needsConfirmation = !status.stale && !status.stats.accountValues.confirmedToday;
  return (
    <Card as="section" aria-labelledby={TODAY_HEADING}>
      <CardHeader>
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle id={TODAY_HEADING}>Today on this account</CardTitle>
          <p className="t-caption">{strategyDayLabel(status.day)}</p>
        </div>
        <StatusPill tone={status.tone} icon={status.tone === "positive" ? <CircleCheck aria-hidden="true" className="size-3.5" /> : <CircleAlert aria-hidden="true" className="size-3.5" />}>
          {status.headline}
        </StatusPill>
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        {status.stats && (
          <div className={STAT_GRID_4}>
            <Stat label="Trades left" value={status.stats.trades.label} hint={usedToday(status.stats.trades.planned, status.stats.trades.unplanned)} />
            <Stat label="Daily risk" value={status.stats.risk.label} hint={status.stats.risk.cap ? `Cap ${formatMoney(status.stats.risk.cap, account.currency)}` : "Set a cap in Risk policy"} />
            <Stat
              label="Realized losses today"
              value={formatMoney(status.stats.losses.total, account.currency)}
              hint={
                <>
                  {!new D(status.stats.losses.external).isZero() && `Includes ${formatMoney(status.stats.losses.external, account.currency)} external · `}
                  <Link href={manageHref(account.id, "external-losses")} className={cx("text-accent hover:underline", HIT_AREA)}>
                    Add external loss
                  </Link>
                </>
              }
            />
            <Stat
              label="Account values"
              value={status.stats.accountValues.confirmedToday ? "Confirmed" : "Not confirmed"}
              hint={status.stats.accountValues.label}
            />
          </div>
        )}
        {status.reasons.length > 0 && (
          <ul className="flex flex-col gap-2">
            {status.reasons.map(reason => (
              <li key={reason.code} className="flex items-start gap-2 text-sm">
                {reason.severity === "BLOCK" ? (
                  <OctagonAlert aria-hidden="true" className="mt-0.5 size-4 flex-none text-neg" />
                ) : (
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 flex-none text-warn" />
                )}
                <span className="min-w-0">
                  <span className="sr-only">{reason.severity === "BLOCK" ? "Blocks new plans: " : "Warning: "}</span>
                  {reason.message}
                  {reason.action && reason.action.kind !== "CONFIRM_ACCOUNT_VALUES" && (
                    <>
                      {" "}
                      <Link href={actionHref(reason.action, dashboard)} className={cx("font-medium text-accent hover:underline", HIT_AREA)}>
                        {reason.action.label}
                      </Link>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {needsConfirmation && observation && (
          <div className="flex flex-wrap items-center gap-3 rounded-control bg-surface-sunken p-3">
            <p className="min-w-0 flex-1 text-sm">
              Last recorded {formatDay(observation.tradingDay)}: balance <Money value={observation.balance} currency={account.currency} className="font-medium" />, equity{" "}
              <Money value={observation.equity} currency={account.currency} className="font-medium" />.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <ConfirmUnchangedButton accountId={account.id} observationId={observation.id} focusAfter={TODAY_HEADING} />
              <Link href={manageHref(account.id, "account-values")} className={buttonClasses({ variant: "ghost" })}>
                Enter new values
              </Link>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Value and result cards.
// ---------------------------------------------------------------------------------------------------------
/** `Recorded today` or `Recorded Oct 16` (strategy day of the values). */
export function recordedOn(day: string, today: string): string {
  return day === today ? "Recorded today" : `Recorded ${formatDay(day, undefined, { year: day.slice(0, 4) !== today.slice(0, 4) })}`;
}

/** A1: why Balance from trades and the recorded values can differ. A gap is explained, never measured. */
export const CASH_FLOW_STATEMENT =
  "Balance from trades excludes deposits, withdrawals and payouts: Trading OS doesn't record cash flows. Recorded balance and equity are the values you entered, so they can differ from it.";

function ValueCards({ dashboard }: { dashboard: AccountDashboard }) {
  const { metrics } = dashboard;
  const currency = metrics.currency;
  const today = strategyDay(dashboard.now);
  return (
    <Card as="section" aria-labelledby="account-values-heading">
      <CardHeader>
        <CardTitle id="account-values-heading">Account values</CardTitle>
        {dashboard.account.status === "ACTIVE" && (
          <Link href={manageHref(dashboard.account.id, "account-values")} className={TEXT_LINK}>
            Update values
          </Link>
        )}
      </CardHeader>
      <CardBody>
        <div className={STAT_GRID_5}>
          <Stat
            label="Recorded balance"
            value={<KnownValue known={metrics.lastBalance} render={value => formatMoney(value.amount, currency)} />}
            hint={metrics.lastBalance.value ? recordedOn(metrics.lastBalance.value.day, today) : metrics.lastBalance.unknownReason}
          />
          <Stat
            label="Recorded equity"
            value={<KnownValue known={metrics.lastEquity} render={value => formatMoney(value.amount, currency)} />}
            hint={metrics.lastEquity.value ? recordedOn(metrics.lastEquity.value.day, today) : metrics.lastEquity.unknownReason}
          />
          <Stat
            label="Starting balance"
            value={<KnownValue known={metrics.startingBalance} render={value => formatMoney(value, currency)} />}
            hint={metrics.startingBalance.value === null ? metrics.startingBalance.unknownReason : "As set in the profile"}
          />
          {metrics.tradesUnknown === null ? (
            <Stat label="Realized P&L" value={<SignedMoney value={metrics.realizedPnl} currency={currency} />} hint={`${plural(metrics.closedCount, "closed trade")} in Trading OS`} />
          ) : (
            <Stat label="Realized P&L" value={<UnknownValue reason={metrics.tradesUnknown} />} hint={metrics.tradesUnknown} />
          )}
          <Stat
            label="Balance from trades"
            value={<KnownValue known={metrics.balanceFromTrades} render={value => formatMoney(value, currency)} />}
            hint={metrics.balanceFromTrades.value === null ? metrics.balanceFromTrades.unknownReason : BALANCE_FROM_TRADES_LABEL}
          />
        </div>
        <p className="t-meta mt-4 flex items-start gap-1.5 border-border border-t pt-3">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 flex-none" />
          <span>{CASH_FLOW_STATEMENT}</span>
        </p>
      </CardBody>
    </Card>
  );
}

function ResultCards({ metrics }: { metrics: KnownFigures }) {
  return (
    <Card as="section" aria-labelledby="account-results-heading">
      <CardHeader>
        <CardTitle id="account-results-heading">Results</CardTitle>
        <p className="t-caption">{sampleCaveat(metrics.rTrades)}</p>
      </CardHeader>
      <CardBody>
        <div className={STAT_GRID_5}>
          <Stat label="Today" value={<SignedMoney value={metrics.todayPnl} currency={metrics.currency} />} hint="Trades closed today (UTC−5)" />
          <Stat label="This month" value={<SignedMoney value={metrics.monthPnl} currency={metrics.currency} />} hint="Trades closed this month" />
          <Stat
            label="Cumulative R"
            value={<KnownValue known={metrics.cumulativeR} render={value => <RValue value={value} />} />}
            hint={
              metrics.excludedNoRiskBasis > 0
                ? `${plural(metrics.rTrades, "trade")} with R · ${metrics.excludedNoRiskBasis} without recorded risk`
                : `${plural(metrics.rTrades, "trade")} with R`
            }
          />
          <Stat
            label="Max R drawdown"
            value={<KnownValue known={metrics.maxDrawdownR} render={value => <RValue value={new D(value).isZero() ? "0" : new D(value).neg().toFixed()} />} />}
            hint="Largest fall from a cumulative R peak"
          />
          <Stat label="Trades" value={<span className="num">{metrics.closedCount} closed</span>} hint={metrics.openCount ? `${metrics.openCount} live now` : "None live now"} />
        </div>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Charts.
// ---------------------------------------------------------------------------------------------------------

const NO_R_EMPTY = { title: "No closed trades with a recorded risk yet.", description: "Plan or record a trade on this account; R results appear here after you close it." };

/**
 * Day and group drill-downs open the Journal in this account's context (`href`, from the data layer). An archived
 * account can't be that context (the switch would be refused and the Journal would list every account), so its
 * drill-downs open All Accounts with the read-only account filter (`history`, given that drill-down).
 */
function journalDrill(dashboard: AccountDashboard, href: string | null, history: (drill: DrillDown) => string | null): string | undefined {
  if (href === null) return undefined;
  return dashboard.account.status === "ARCHIVED" ? (history(accountHistoryDrill(dashboard.account.id)) ?? undefined) : href;
}

/** The equity card (A3) and the Days card's daily bars (A4): the same series as before, one card each. */
function dashboardCharts(dashboard: AccountDashboard, metrics: KnownFigures, display: TimeDisplay): { equity: ReactNode; bars: (days: ReactNode) => ReactNode } {
  const { account } = dashboard;
  const currency = account.currency;
  const hasR = dashboard.curve.length > 1;
  const rSample = `${plural(metrics.rTrades, "trade")} with R${metrics.excludedNoRiskBasis ? ` · ${metrics.excludedNoRiskBasis} without recorded risk not shown` : ""}`;
  // Axis labels stay short (the exit day); the tooltip names the trade.
  const tradeLabel = (sequence: number, at: string | null) => (sequence === 0 ? "Start" : at ? formatDay(at, display) : `Trade ${sequence}`);
  const tradeNote = (sequence: number, extra?: string) => [sequence === 0 ? null : `Trade ${sequence}`, extra].filter(Boolean).join(" · ") || undefined;

  // The curve starts at the starting balance (sequence 0): the baseline of the sign rule.
  const startingBalance = dashboard.balanceCurve?.[0]?.sequence === 0 ? dashboard.balanceCurve[0].balance : null;
  const balance: ChartDatum[] = (dashboard.balanceCurve ?? []).length > 1
    ? (dashboard.balanceCurve ?? []).map(point => ({
        key: `${point.sequence}`,
        label: tradeLabel(point.sequence, point.at),
        value: point.balance,
        valueLabel: formatMoney(point.balance, currency),
        href: point.tradeId ? tradeHref(point.tradeId) : undefined,
        detail: point.at ? tradeNote(point.sequence, `closed ${formatDateTime(point.at, display)}`) : "Starting balance",
      }))
    : [];
  const cumulative: ChartDatum[] = hasR
    ? dashboard.curve.map(point => ({
        key: `${point.sequence}`,
        label: tradeLabel(point.sequence, point.at),
        value: point.cumulativeR,
        valueLabel: formatR(point.cumulativeR),
        href: point.tradeId ? tradeHref(point.tradeId) : undefined,
        detail: tradeNote(point.sequence, point.r === null ? undefined : `result ${formatR(point.r)}`),
      }))
    : [];
  const drawdown = hasR
    ? dashboard.drawdown.map(point => ({
        key: `${point.sequence}`,
        label: tradeLabel(point.sequence, point.at),
        value: point.drawdownR,
        href: point.tradeId ? tradeHref(point.tradeId) : undefined,
        detail: tradeNote(point.sequence),
      }))
    : [];
  const recentDays = dashboard.daily.slice(-DAILY_DAYS);
  const daily: ChartDatum[] = recentDays.map(point => {
    const money = point.money.find(entry => entry.currency === currency);
    return {
      key: point.day,
      label: formatDay(point.day),
      value: money?.netPnl ?? null,
      valueLabel: money ? formatSignedMoney(money.netPnl, currency) : "—",
      href: journalDrill(dashboard, point.href, drill => closedOnHref(point.day, drill)),
      // The bar is every trade's P&L; its R covers only the trades with a recorded risk, and says so.
      detail: `${plural(point.closed, "trade")} · ${rCoverage(point.netR, point.rTrades, point.closed)}`,
    };
  });
  const dailySample = dashboard.daily.length > DAILY_DAYS ? `Last ${DAILY_DAYS} of ${dashboard.daily.length} trading days with exits` : plural(dashboard.daily.length, "trading day");

  const equityButtons = (
    <ViewSwitchButtons
      group="equity"
      label="Equity shown in"
      options={[
        { value: "money", label: "Money" },
        { value: "r", label: "R" },
      ]}
    />
  );
  const dailyButtons = (
    <ViewSwitchButtons
      group="daily"
      label="Daily results in"
      options={[
        { value: "pnl", label: `Net P&L · ${currency}` },
        { value: "r", label: "Net R" },
      ]}
    />
  );
  const dailyR: ChartDatum[] = recentDays.map((point, index) => ({
    ...daily[index],
    value: point.netR,
    valueLabel: point.netR === null ? "No recorded risk" : formatR(point.netR),
  }));

  return {
    equity: (
      <Card as="section" aria-label="Equity" id="equity" className="scroll-mt-20">
        <CardBody>
          {/* A3: Money (Balance from trades, the default) | R (Cumulative R with its drawdown underneath). No money drawdown. */}
          <ViewSwitch group="equity" defaultValue="money">
            <ViewPanel group="equity" value="money">
              <LineChart
                title="Balance from trades"
                question="How has the account grown from closed trades?"
                sample={`${BALANCE_FROM_TRADES_LABEL} · never recorded balances · ${plural(metrics.closedCount, "closed trade")} · ${currency}`}
                series={[{ id: "balance", name: "Balance from trades", points: balance }]}
                includeZero={false}
                signBaseline={startingBalance === null ? undefined : { value: startingBalance, label: `Starting balance ${formatMoney(startingBalance, currency)}` }}
                xLabel="Trade"
                formatTick={formatTickMoney(currency)}
                size="lg"
                actions={equityButtons}
                empty={
                  dashboard.balanceCurve === null
                    ? {
                        title: "Needs a starting balance.",
                        description: "Trading OS does not estimate one. Add the starting balance in Manage → Profile.",
                        actions: (
                          <>
                            {equityButtons}
                            <Link href={manageHref(account.id)} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                              Add starting balance
                            </Link>
                          </>
                        ),
                      }
                    : { title: "No closed trades yet.", description: "The line starts at the starting balance and moves with each closed trade's net P&L." }
                }
              />
            </ViewPanel>
            <ViewPanel group="equity" value="r">
              <LineChart
                title="Cumulative R"
                question="Is the process compounding? · Where am I giving profits back?"
                sample={rSample}
                series={[{ id: "cumulative-r", name: "Cumulative R", points: cumulative }]}
                underwater={hasR ? { name: "R drawdown", points: drawdown, caption: "R drawdown · distance below the running peak" } : undefined}
                xLabel="Trade"
                signBaseline={{ value: "0" }}
                formatTick={formatTickR}
                size="lg"
                actions={equityButtons}
                empty={{ ...NO_R_EMPTY, actions: equityButtons }}
              />
            </ViewPanel>
          </ViewSwitch>
        </CardBody>
      </Card>
    ),
    bars: (days: ReactNode) => (
      <ViewSwitch group="daily" defaultValue="pnl">
        <ViewPanel group="daily" value="pnl">
          <DivergingBarChart
            title="Days"
            question={DAYS_QUESTION}
            sample={`${dailySample} · ${currency} · UTC−5 strategy days`}
            data={daily}
            valueName="Net P&L"
            categoryLabel="Day"
            formatTick={formatTickMoney(currency)}
            actions={
              <>
                {days}
                {dailyButtons}
              </>
            }
            empty={{ title: "No closed trades yet.", description: "Each bar is one trading day's net P&L once trades close." }}
          />
        </ViewPanel>
        <ViewPanel group="daily" value="r">
          <DivergingBarChart
            title="Days"
            question={DAYS_QUESTION}
            sample={`${dailySample} · trades with recorded risk · UTC−5 strategy days`}
            data={dailyR}
            valueName="Net R"
            categoryLabel="Day"
            formatTick={formatTickR}
            actions={
              <>
                {days}
                {dailyButtons}
              </>
            }
            empty={{ title: "No closed trades yet.", description: "Each bar is one trading day's net R once trades close." }}
          />
        </ViewPanel>
      </ViewSwitch>
    ),
  };
}

function DaysCard({ dashboard, month, mode, bars }: { dashboard: AccountDashboard; month: string; mode: CalendarMode; bars: (days: ReactNode) => ReactNode }) {
  const { calendar, account } = dashboard;
  const today = strategyDay(dashboard.now);
  const days: CalendarHeatmapDay[] = calendar.days
    .filter(day => day.inMonth)
    .map(day => ({
      day: day.day,
      value: day.value,
      href: journalDrill(dashboard, day.href, drill => closedOnHref(day.day, drill)),
      // Net R covers the day's trades with a recorded risk: the ones without are counted where the day is shown.
      detail: day.closed ? [plural(day.closed, "closed trade"), withoutRiskLabel(day.closed - day.rTrades)].filter(Boolean).join(" · ") : undefined,
    }));
  const modeLinks = (Object.keys(CALENDAR_MODE_LABELS) as CalendarMode[]).map(item => ({
    href: dashboardHref(account.id, month, item),
    label: CALENDAR_MODE_LABELS[item],
    current: item === mode,
  }));
  const nextAllowed = calendar.nextMonth <= today.slice(0, 7);
  return (
    <section id="calendar" aria-label="Days" className="scroll-mt-20">
      <Card>
        <CardBody>
          <DaysSwitch
            bars={bars}
            calendar={buttons => (
          <CalendarHeatmap
            title="Days"
            question={DAYS_QUESTION}
            actions={buttons}
            sample={`${plural(calendar.closed, "closed trade")} this month · ${mode === "NET_PNL" || mode === "GROSS_LOSS" ? `${account.currency} · ` : ""}UTC−5 strategy days`}
            month={month}
            mode={mode}
            currency={account.currency}
            valueName={CALENDAR_VALUE_NAMES[mode]}
            days={days}
            today={today}
            modeLinks={modeLinks}
            previousMonth={{ href: dashboardHref(account.id, calendar.previousMonth, mode), label: "Previous month" }}
            nextMonth={nextAllowed ? { href: dashboardHref(account.id, calendar.nextMonth, mode), label: "Next month" } : undefined}
            emptyNote="No trades closed on this account this month."
          />
            )}
          />
        </CardBody>
      </Card>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Trades, breakdowns, risk plans, links.
// ---------------------------------------------------------------------------------------------------------
/** A5: one Trades card: the account's live trades first (when there are any), then the recent trades. */
function TradesCard({ dashboard, display }: { dashboard: AccountDashboard; display: TimeDisplay }) {
  const { liveTrades, recentTrades } = dashboard;
  return (
    <Card as="section" aria-labelledby="account-trades" className="scroll-mt-20">
      <CardHeader>
        <CardTitle id="account-trades">Trades</CardTitle>
        <Link href={historyLinks(dashboard).journal} prefetch={false} className={TEXT_LINK}>
          All in Journal
        </Link>
      </CardHeader>
      <CardBody className="flex flex-col gap-5">
        {liveTrades.length > 0 && (
          <section aria-labelledby="live-trades" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="live-trades" className="font-semibold text-sm">
                Live
              </h3>
              <StatusPill tone="live">{liveTrades.length} live</StatusPill>
              <p className="t-caption">Open a trade to add to its journal or close it.</p>
            </div>
            <TradeRows rows={liveTrades} display={display} now={dashboard.now} label="Live trades" />
          </section>
        )}
        <section aria-labelledby="recent-trades" className="flex flex-col gap-2">
          <h3 id="recent-trades" className="font-semibold text-sm">
            Recent
          </h3>
          {recentTrades.length ? (
            <TradeRows rows={recentTrades} display={display} now={dashboard.now} label="Recent trades" />
          ) : (
            <EmptyState compact title="No trades on this account yet." description="Plan a trade or record a live one; it appears here right away." />
          )}
        </section>
      </CardBody>
    </Card>
  );
}

/** Words for the group of trades without the dimension (the domain's "Unknown"). */
const MISSING_GROUP = { model: "Model not recorded", session: "Entry time not recorded" } as const;

/**
 * A6: the approved explorer and measure selector, limited to what the dashboard computes (By model, By session). Each
 * group carries "N = 9 · 1 without risk · Insufficient evidence" (EDGE's words) and opens the Journal on this account.
 */
function accountSections(dashboard: AccountDashboard, metrics: KnownFigures): BreakdownSection[] {
  const sample = breakdownSample({ closed: metrics.closedCount, excludedNoRiskBasis: metrics.excludedNoRiskBasis });
  return (["model", "session"] as const).map(key =>
    groupSection(
      {
        key,
        name: key === "model" ? "By model" : "By entry session",
        group: key === "model" ? "Setup" : "Timing",
        question: key === "model" ? "Which entry model performs?" : "Which session performs?",
        categoryLabel: key === "model" ? "Model" : "Session",
        sample,
      },
      dashboard.breakdowns[key].map(group =>
        measureGroup(group, group.value === null ? MISSING_GROUP[key] : group.label, journalDrill(dashboard, group.href, drill => breakdownHref(group, drill)) ?? null),
      ),
      dashboard.allMetrics,
    ),
  );
}

function AccountBreakdowns({ dashboard, metrics, preferences }: { dashboard: AccountDashboard; metrics: KnownFigures; preferences: AccountDashboardPreferences }) {
  return (
    <section aria-labelledby="account-breakdowns" className="flex flex-col">
      <SectionHeader
        id="account-breakdowns"
        title="Breakdowns"
        description="N counts a group's trades with a recorded risk. Below 30 a group shows a tendency at most; below 10 the evidence is insufficient."
      />
      <BreakdownExplorer
        sections={accountSections(dashboard, metrics)}
        initialSelection={preferences.explorerSelection}
        initialMeasure={preferences.edgeMeasure}
        footer={
          <Link href={historyLinks(dashboard).edge} prefetch={false} className={cx(TEXT_LINK, "inline-flex items-center gap-1.5")}>
            All breakdowns for this account in EDGE
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        }
      />
    </section>
  );
}

/** The versions that apply today or later; earlier ones stay one click away. */
function RiskPlanHistory({ plans, currency }: { plans: AccountDashboard["riskPlans"]; currency: string }) {
  const current = plans.filter(plan => plan.status === "ACTIVE" || plan.status === "SCHEDULED");
  const earlier = plans.filter(plan => plan.status !== "ACTIVE" && plan.status !== "SCHEDULED");
  return (
    <div className="flex flex-col gap-3">
      <RiskPlanTable plans={current} currency={currency} />
      {earlier.length > 0 && (
        <Disclosure summary={`Earlier versions · ${earlier.length}`} bodyClassName="pt-1">
          <RiskPlanTable plans={earlier} currency={currency} />
        </Disclosure>
      )}
    </div>
  );
}

/**
 * One explanation instead of six empty charts while the account has no closed trade. It names no action of its own:
 * the header's Plan Trade and Record Live Trade are on this account already.
 */
function NoResultsYet() {
  return (
    <Card as="section" aria-labelledby="no-results">
      <CardBody>
        <EmptyState
          icon={<ChartNoAxesCombined />}
          headingLevel={2}
          title={<span id="no-results">No closed trades on this account yet.</span>}
          description="Balance from trades, cumulative R, drawdown, daily P&L, the calendar and the model and session groups appear after the first trade is closed."
        />
      </CardBody>
    </Card>
  );
}

/**
 * In place of results and charts while the account's trades could not all be read (`dashboard.truncated`): the read
 * pages by id, so what it holds is an arbitrary part of the trades, and nothing is ever added up or drawn from a part.
 */
function TooManyTrades({ dashboard }: { dashboard: AccountDashboard }) {
  const links = historyLinks(dashboard);
  return (
    <Card as="section" aria-labelledby="too-many-trades">
      <CardBody>
        <EmptyState
          icon={<ChartNoAxesCombined />}
          headingLevel={2}
          title={<span id="too-many-trades">More trades than this page can add up.</span>}
          description={`This account has more than ${MAX_LEDGER_ROWS.toLocaleString("en-US")} live and closed trades. Its results, charts, calendar and model and session groups would cover only part of them, so they are not shown here. EDGE and the Journal show its trades for a date range.`}
          actions={
            <>
              <Link href={links.edge} prefetch={false} className={buttonClasses({ variant: "secondary" })}>
                <ChartNoAxesCombined aria-hidden="true" />
                Open EDGE
              </Link>
              <Link href={links.journal} prefetch={false} className={buttonClasses({ variant: "secondary" })}>
                <BookOpen aria-hidden="true" />
                Open Journal
              </Link>
            </>
          }
        />
      </CardBody>
    </Card>
  );
}

function QuickLinks({ dashboard }: { dashboard: AccountDashboard }) {
  const links = historyLinks(dashboard);
  const items = [
    { href: links.journal, icon: <BookOpen aria-hidden="true" />, title: "Journal", description: "Every trade of this account, with filters and search.", prefetch: false },
    { href: links.edge, icon: <ChartNoAxesCombined aria-hidden="true" />, title: "EDGE", description: "Statistics, calendar and breakdowns for this account.", prefetch: false },
    { href: links.manage, icon: <Settings2 aria-hidden="true" />, title: "Manage", description: "Profile, values, external losses, risk policy, instruments.", prefetch: true },
  ];
  return (
    <nav aria-label="Account links" className="grid gap-3 sm:grid-cols-3">
      {items.map(item => (
        <Link
          key={item.title}
          href={item.href}
          prefetch={item.prefetch}
          className="card flex items-start gap-3 p-4 text-text no-underline transition-colors hover:border-border-strong hover:bg-surface-sunken"
        >
          <span className="flex size-8 flex-none items-center justify-center rounded-control bg-accent-soft text-accent [&_svg]:size-4">{item.icon}</span>
          <span className="flex min-w-0 flex-col">
            <span className="font-medium">{item.title}</span>
            <span className="t-caption">{item.description}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

/** Results, charts, calendar, trades and groups: all of them, one explanation instead, or why none can be shown. */
function TradeResults({ dashboard, display, month, mode, preferences }: { dashboard: AccountDashboard; display: TimeDisplay; month: string; mode: CalendarMode; preferences: AccountDashboardPreferences }) {
  const { metrics } = dashboard;
  const trades = <TradesCard dashboard={dashboard} display={display} />;
  if (metrics.tradesUnknown !== null) {
    return (
      <>
        <TooManyTrades dashboard={dashboard} />
        {trades}
      </>
    );
  }
  if (metrics.closedCount === 0) {
    return (
      <>
        <NoResultsYet />
        {(dashboard.recentTrades.length > 0 || dashboard.liveTrades.length > 0) && trades}
      </>
    );
  }
  const charts = dashboardCharts(dashboard, metrics, display);
  return (
    <>
      <ResultCards metrics={metrics} />
      {charts.equity}
      <DaysCard dashboard={dashboard} month={month} mode={mode} bars={charts.bars} />
      {trades}
      <AccountBreakdowns dashboard={dashboard} metrics={metrics} preferences={preferences} />
    </>
  );
}

/** The device's explorer choices (cookies, read on the server). */
export type AccountDashboardPreferences = { explorerSelection?: string; edgeMeasure: Measure };

export function AccountDashboardView({ dashboard, display, month, mode, currentContext, preferences = { edgeMeasure: "netR" } }: AccountDashboardViewProps) {
  const { account, workspace } = dashboard;
  const archived = account.status === "ARCHIVED";
  return (
    <ContextSwitchScope current={currentContext} className="flex flex-col gap-6">
      <DashboardHeader dashboard={dashboard} display={display} />
      {archived && (
        <Callout
          tone="neutral"
          title="This account is archived."
          action={
            <Link href={dashboard.links.manage} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              Restore in Manage
            </Link>
          }
        >
          {ARCHIVED_DASHBOARD_COPY}
        </Callout>
      )}
      {!archived && workspace.gaps.includes("INSTRUMENTS") && (
        <Callout
          tone="warning"
          title="No instruments yet."
          action={
            <Link href={manageHref(account.id, "instruments")} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              Add an instrument
            </Link>
          }
        >
          Plans need at least one instrument with its tick size and tick value in {account.currency}.
        </Callout>
      )}
      {!archived && workspace.status && <TodayCard dashboard={dashboard} status={workspace.status} />}
      <ValueCards dashboard={dashboard} />
      <TradeResults dashboard={dashboard} display={display} month={month} mode={mode} preferences={preferences} />
      <section aria-labelledby="risk-plan-history" className="flex flex-col">
        <SectionHeader
          id="risk-plan-history"
          title="Risk plan history"
          description="Each trade keeps the risk plan version it was checked with."
          actions={
            <Link href={manageHref(account.id, "risk-policy")} className={cx(buttonClasses({ variant: "ghost", size: "sm" }))}>
              Change risk policy
            </Link>
          }
        />
        <RiskPlanHistory plans={dashboard.riskPlans} currency={account.currency} />
      </section>
      <QuickLinks dashboard={dashboard} />
    </ContextSwitchScope>
  );
}
