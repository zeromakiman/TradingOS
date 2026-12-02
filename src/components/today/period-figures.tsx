import Decimal from "decimal.js";
import { ChevronRight } from "lucide-react";
import { accountDashboardHref } from "@/components/accounts/copy";
import { formatTickMoney } from "@/components/charts/format";
import { LineChart } from "@/components/charts/line-chart";
import type { ChartDatum } from "@/components/charts/types";
import { Badge } from "@/components/ui/badge";
import { Callout } from "@/components/ui/callout";
import { SegmentedLinks } from "@/components/ui/choice";
import { cx } from "@/components/ui/cx";
import { Stat } from "@/components/ui/stat";
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableLink, TableRow } from "@/components/ui/table";
import {
  type BalanceTotal, OVERVIEW_RANGE_LABELS, OVERVIEW_RANGES, type OverviewFigures, type OverviewRange, type OverviewRow, type PnlSeries,
} from "@/domain/all-accounts-overview";
import { formatMoney, formatR, formatSignedMoney, plural } from "@/domain/format";
import { formatDay, formatTime, type TimeDisplay } from "@/domain/time-display";
import { SummaryToggle } from "./period-summary";
import type { OverviewState } from "./types";

/**
 * The period figures of Today (Option D, EXPERIENCE.md → Component Patterns): the KPI row with the balances caveat, the
 * D/W/M/Y/All control, the cumulative P&L chart and P&L by account, and the phone's performance summary. Every figure
 * appears once on the page: the KPI row (the phone summary on phones) holds the period totals, P&L by account the
 * per-account ones. Money stays per currency. Server components.
 */

export type ContextMode = "all" | "account";

/** Under 10 trades with R, win rate and average R are muted and tagged Early (TD3). */
export const EARLY_BELOW = 10;
export const PERFORMANCE_HEADING_ID = "today-performance";

const R_NOTE = "R is per-trade risk units";

const toneClass = (value: string | null): string => {
  if (value === null) return "text-1";
  const decimal = new Decimal(value);
  return decimal.isZero() ? "text-1" : decimal.isNegative() ? "value-neg" : "value-pos";
};

function formatRate(fraction: string | null): string {
  return fraction === null ? "—" : `${new Decimal(fraction).mul(100).toFixed(1)}%`;
}

export function periodHref(range: OverviewRange, currency: string | null): string {
  const params = new URLSearchParams();
  if (range !== "d") params.set("range", range);
  if (currency) params.set("currency", currency);
  const query = params.toString();
  return query ? `/today?${query}` : "/today";
}

/** What D/W/M/Y/All counts: "Trades closed today · UTC−5 exit day". */
export function periodNote(range: OverviewRange): string {
  return range === "d" ? "Trades closed today · UTC−5 exit day" : `Trades closed ${OVERVIEW_RANGE_LABELS[range].long.toLowerCase()} · UTC−5 exit day`;
}

/** "This week · Oct 19–Oct 23, by exit day (UTC−5)" (the chart's question: the period and its days). */
export function periodWords(range: OverviewRange, figures: OverviewFigures | null): string {
  const label = OVERVIEW_RANGE_LABELS[range].long;
  if (!figures || figures.from === null) return `${label}, by exit day (UTC−5)`;
  const days = figures.from === figures.to ? formatDay(figures.to) : `${formatDay(figures.from)}–${formatDay(figures.to)}`;
  return `${label} · ${days}, by exit day (UTC−5)`;
}

/** The D/W/M/Y/All links (`?range=`; never prefetched, so no period is read before it is chosen). */
export function PeriodControl({ range, currency, className }: { range: OverviewRange; currency: string | null; className?: string }) {
  return (
    <SegmentedLinks
      label="Period"
      size="sm"
      className={className}
      items={OVERVIEW_RANGES.map(entry => ({ label: OVERVIEW_RANGE_LABELS[entry].short, href: periodHref(entry, currency), current: entry === range }))}
    />
  );
}

/** "recorded Nov 18" (or "recorded Nov 8–Nov 10"). */
function recordedDays(total: BalanceTotal): string {
  return total.firstDay === total.lastDay ? `recorded ${formatDay(total.firstDay)}` : `recorded ${formatDay(total.firstDay)}–${formatDay(total.lastDay)}`;
}

/**
 * The balances caveat in one line: All Accounts sums the last recorded balances per currency ("Balances $221,191.68 ·
 * €12,320.35, the sum of last recorded balances per currency, not live equity, recorded Nov 18. Never added across
 * currencies."); one account shows its last recorded balance ("Last recorded balance $112,151.29 · not live equity ·
 * recorded Nov 18").
 */
export function balanceCaveat(figures: OverviewFigures | null, mode: ContextMode): string | null {
  const balances = figures?.balances ?? [];
  if (!balances.length) return null;
  if (mode === "account") return `Last recorded balance ${formatMoney(balances[0].total, balances[0].currency)} · not live equity · ${recordedDays(balances[0])}`;
  const first = balances[0];
  const last = balances.reduce((latest, entry) => (entry.lastDay > latest.lastDay ? entry : latest), first);
  const days = balances.every(entry => entry.firstDay === first.firstDay && entry.lastDay === first.lastDay) ? recordedDays(first) : `recorded up to ${formatDay(last.lastDay)}`;
  // The currency with the most accounts first (the KPI row's order when nothing closed).
  const sum = [...balances].sort((a, b) => b.accounts - a.accounts || (a.currency < b.currency ? -1 : 1)).map(entry => formatMoney(entry.total, entry.currency)).join(" · ");
  return `Balances ${sum}, the sum of last recorded balances per currency, not live equity, ${days}.${balances.length > 1 ? " Never added across currencies." : ""}`;
}

/** Net P&L per currency, the largest currency first; a period without trades reads zero in each of the context's currencies. */
function pnlLines(figures: OverviewFigures): { currency: string; netPnl: string | null }[] {
  // The context's main currency first: the one with the most trades in the period, else the most accounts.
  const accounts = new Map<string, number>();
  for (const row of figures.rows) accounts.set(row.account.currency, (accounts.get(row.account.currency) ?? 0) + 1);
  const byAccounts = (a: string, b: string) => (accounts.get(b) ?? 0) - (accounts.get(a) ?? 0) || (a < b ? -1 : 1);
  // Each of the context's currencies has a line, zero when none of its trades closed in the period.
  const zero = [...accounts.keys()].filter(currency => !figures.pnl.some(entry => entry.currency === currency)).map(currency => ({ currency, netPnl: "0", trades: 0 }));
  return [...figures.pnl, ...zero].sort((a, b) => b.trades - a.trades || byAccounts(a.currency, b.currency));
}

function moneyText(entry: { currency: string; netPnl: string | null }): string {
  return entry.netPnl === null ? `— ${entry.currency}` : new Decimal(entry.netPnl).isZero() ? formatMoney("0", entry.currency) : formatSignedMoney(entry.netPnl, entry.currency);
}

/** The figures of the KPI row and the phone summary, as words. */
export function kpiFigures(figures: OverviewFigures) {
  const early = figures.rTrades < EARLY_BELOW;
  return {
    pnl: pnlLines(figures),
    totalR: formatR(figures.totalR),
    winRate: formatRate(figures.winRate),
    winRateHint: `N = ${figures.rTrades}${figures.rTrades > 0 ? ` · ${figures.wins}W / ${figures.losses}L` : ""}`,
    averageR: formatR(figures.averageR),
    averageHint: `N = ${figures.rTrades}`,
    trades: String(figures.trades),
    rHint: figures.excludedNoRiskBasis > 0 ? `${figures.excludedNoRiskBasis} without recorded risk not in R` : R_NOTE,
    early,
  };
}

/** The five KPI cards (desktop and tablet; the phone shows them in the performance summary) and the caveat line. */
export function KpiRow({ state, mode }: { state: OverviewState | null; mode: ContextMode }) {
  const figures = state?.figures ?? null;
  const unknown = figures === null ? "The period figures could not be loaded. Reload the page to try again; the rest of Today is current." : figures.unknownReason;
  const caveat = balanceCaveat(figures, mode);
  if (unknown !== null || figures === null) {
    return (
      <section aria-label="Period figures" className="flex flex-col gap-2 max-md:hidden">
        <Callout tone={figures === null ? "negative" : "info"} role={figures === null ? "alert" : undefined}>
          {unknown}
        </Callout>
        {caveat && <p className="t-caption">{caveat}</p>}
      </section>
    );
  }
  const kpi = kpiFigures(figures);
  const [main, ...other] = kpi.pnl;
  return (
    <section aria-label={`Period figures · ${OVERVIEW_RANGE_LABELS[figures.range].long}`} className="flex flex-col gap-1.5 max-md:hidden">
      <div className="today-kpis grid grid-cols-3 gap-2.5 lg:grid-cols-5">
        <div className="card today-kpi border-l-4 border-l-accent">
          <Stat
            label="Net P&L"
            value={main ? <span className={cx("num", toneClass(main.netPnl))}>{moneyText(main)}</span> : "—"}
            hint={other.length ? <span className="num">{other.map(moneyText).join(" · ")}</span> : mode === "all" ? "One currency" : undefined}
          />
        </div>
        <div className="card today-kpi">
          <Stat label="Total R" value={<span className={cx("num", toneClass(figures.totalR))}>{kpi.totalR}</span>} hint={kpi.rHint} />
        </div>
        <div className="card today-kpi">
          <Stat label="Win rate" early={kpi.early} value={<span className="num">{kpi.winRate}</span>} hint={kpi.winRateHint} />
        </div>
        <div className="card today-kpi">
          <Stat label="Avg R" early={kpi.early} value={<span className={cx("num", !kpi.early && toneClass(figures.averageR))}>{kpi.averageR}</span>} hint={kpi.averageHint} />
        </div>
        <div className="card today-kpi">
          <Stat label="Trades" value={<span className="num">{kpi.trades}</span>} hint="closed in the period" />
        </div>
      </div>
      {caveat && <p className="t-caption">{caveat}</p>}
    </section>
  );
}

/**
 * The phone's performance summary (TD7): a native button in the header with the period, Total R and net P&L per
 * currency, closed on every visit (no stored state). Opened, it adds only what the button does not show.
 */
export function PhoneSummary({ state, mode }: { state: OverviewState | null; mode: ContextMode }) {
  const figures = state?.figures ?? null;
  const range = state?.range ?? "d";
  const label = OVERVIEW_RANGE_LABELS[range].long;
  if (figures === null || figures.unknownReason !== null) {
    return (
      <SummaryToggle period={label} figures={figures === null ? "Not available" : "—"} accessibleFigures={figures === null ? "figures not available" : (figures.unknownReason ?? "")}>
        <PhoneSummaryPanel state={state} mode={mode} />
      </SummaryToggle>
    );
  }
  const kpi = kpiFigures(figures);
  const parts = [kpi.totalR, ...kpi.pnl.map(moneyText)];
  return (
    <SummaryToggle period={label} figures={parts.join(" · ")} accessibleFigures={`Total R ${kpi.totalR}, net P&L ${kpi.pnl.map(moneyText).join(", ")}`}>
      <PhoneSummaryPanel state={state} mode={mode} />
    </SummaryToggle>
  );
}

function PhoneSummaryPanel({ state, mode }: { state: OverviewState | null; mode: ContextMode }) {
  const figures = state?.figures ?? null;
  const caveat = balanceCaveat(figures, mode);
  const known = figures !== null && figures.unknownReason === null;
  const kpi = known ? kpiFigures(figures) : null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="t-meta">Period</p>
        <PeriodControl range={state?.range ?? "d"} currency={state?.currency ?? null} />
      </div>
      {kpi ? (
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Win rate" early={kpi.early} value={<span className="num">{kpi.winRate}</span>} hint={kpi.winRateHint} />
          <Stat label="Avg R" early={kpi.early} value={<span className="num">{kpi.averageR}</span>} hint={kpi.averageHint} />
          <Stat label="Trades" value={<span className="num">{kpi.trades}</span>} hint="closed in the period" />
        </div>
      ) : (
        <p className="t-meta">{figures?.unknownReason ?? "The period figures could not be loaded. Reload the page to try again."}</p>
      )}
      {caveat && <p className="t-caption">{caveat}</p>}
      <a href={`#${PERFORMANCE_HEADING_ID}`} className="text-sm font-medium text-accent hover:underline">
        {mode === "all" ? "Chart and P&L by account ↓" : "Chart ↓"}
      </a>
    </div>
  );
}

function chartPoints(series: PnlSeries, display: TimeDisplay): ChartDatum[] {
  return series.points.map(point => ({
    key: point.key,
    label: point.kind === "start" ? "Start" : point.kind === "trade" ? formatTime(point.at as string, display) : formatDay(point.at as string),
    value: point.cumulative,
    valueLabel: formatSignedMoney(point.cumulative, series.currency),
    ...(point.tradeId ? { href: `/trades/${point.tradeId}` } : {}),
    ...(point.trades > 0 ? { detail: plural(point.trades, "trade") } : {}),
  }));
}

const tradesOf = (series: PnlSeries) => series.points.reduce((sum, point) => sum + point.trades, 0);

/** Cumulative P&L of the period, one currency at a time (TD4: green at or above 0, red below). */
export function PnlChartCard({ state, display, mode }: { state: OverviewState | null; display: TimeDisplay; mode: ContextMode }) {
  const figures = state?.figures ?? null;
  const range = state?.range ?? "d";
  const series = figures?.unknownReason === null ? figures.series : [];
  // The chosen currency, else the one with the most trades in the period (then by code).
  const busiest = [...series].sort((a, b) => tradesOf(b) - tradesOf(a))[0] ?? null;
  const chosen = series.find(entry => entry.currency === state?.currency) ?? busiest;
  const currencies = mode === "all" && series.length > 1 ? (
    <SegmentedLinks
      label="Chart currency"
      size="sm"
      items={series.map(entry => ({ label: entry.currency, href: periodHref(range, entry.currency), current: entry.currency === chosen?.currency }))}
    />
  ) : null;
  return (
    <div className="card min-w-0 px-3 py-2.5">
      <LineChart
        headingLevel={3}
        title={`Cumulative P&L · ${OVERVIEW_RANGE_LABELS[range].long}`}
        question={periodWords(range, figures)}
        sample={chosen && series.length > 1 ? `${chosen.currency} accounts · one currency at a time` : undefined}
        actions={currencies ?? undefined}
        series={chosen && !chosen.incomplete && chosen.points.length > 1 ? [{ id: `pnl-${chosen.currency}`, name: `Cumulative P&L (${chosen.currency})`, points: chartPoints(chosen, display) }] : []}
        xLabel={range === "d" ? "Exit" : "Day"}
        signBaseline={{ value: "0" }}
        formatTick={chosen ? formatTickMoney(chosen.currency) : undefined}
        empty={
          figures === null
            ? { title: "Not available", description: "The period figures could not be loaded. Reload the page to try again." }
            : figures.unknownReason
              ? { title: "Figures not shown", description: figures.unknownReason }
              : chosen?.incomplete
                ? { title: "Not charted", description: "A closed trade of this currency has no recorded P&L." }
                : { title: "No trades closed in this period.", description: mode === "all" ? "The line starts once a trade of any account is closed." : "The line starts once a trade is closed." }
        }
      />
    </div>
  );
}

function rowPnl(row: OverviewRow): { text: string; tone: string } {
  if (row.netPnl === null) return { text: "—", tone: "text-3" };
  return { text: row.trades === 0 ? formatMoney("0", row.account.currency) : formatSignedMoney(row.netPnl, row.account.currency), tone: toneClass(row.netPnl) };
}

/** Per-account period P&L (All Accounts only: one account's KPI row already holds the same figures). */
export function PnlByAccountCard({ state }: { state: OverviewState | null }) {
  const figures = state?.figures ?? null;
  const rows = figures?.rows ?? [];
  const known = figures !== null && figures.unknownReason === null;
  const range = state?.range ?? "d";
  return (
    <section aria-labelledby="today-pnl-by-account" className="card min-w-0 px-3 py-2.5">
      <h3 id="today-pnl-by-account" className="mb-0.5 text-sm font-semibold text-1">
        P&L by account · {OVERVIEW_RANGE_LABELS[range].long}
      </h3>
      {rows.length === 0 ? (
        <p className="t-meta">No active trading accounts.</p>
      ) : (
        <Table caption="P&L by account in the period" cards className="text-sm md:[&_td]:px-2 md:[&_td]:py-1 md:[&_th]:px-2 md:[&_th]:py-1 md:[&_td:first-child]:pl-1 md:[&_th:first-child]:pl-1">
          <TableHead>
            <TableRow>
              <TableHeaderCell>Account</TableHeaderCell>
              <TableHeaderCell align="end">P&L</TableHeaderCell>
              <TableHeaderCell align="end">R</TableHeaderCell>
              <TableHeaderCell align="end">Trades</TableHeaderCell>
              <TableHeaderCell align="end">Win rate</TableHeaderCell>
              <TableHeaderCell align="end">
                <span className="sr-only">Open</span>
              </TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(row => {
              const pnl = rowPnl(row);
              const href = accountDashboardHref(row.account);
              return (
                <TableRow key={row.account.id} interactive>
                  <TableCell primary className="max-w-32 xl:max-w-36">
                    <TableLink href={href} className="flex min-w-0 items-center gap-2">
                      <span className="truncate" title={row.account.name}>
                        {row.account.name}
                      </span>
                    </TableLink>
                    {row.account.status === "ARCHIVED" && (
                      <>
                        {" "}
                        <Badge className="ml-1">Archived</Badge>
                      </>
                    )}
                  </TableCell>
                  <TableCell align="end" label="P&L" className={cx("num", known && pnl.tone)}>{known ? pnl.text : "—"}</TableCell>
                  <TableCell align="end" label="R" className="num">{known ? formatR(row.netR) : "—"}</TableCell>
                  <TableCell align="end" label="Trades" className="num">{known ? row.trades : "—"}</TableCell>
                  <TableCell align="end" label="Win rate" className="num">{known ? formatRate(row.winRate) : "—"}</TableCell>
                  <TableCell align="end" className="w-6">
                    <TableLink href={href} aria-label={`Open ${row.account.name}`} className="inline-flex text-3">
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </TableLink>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

/** The phone's end section heading: the period control and what it counts (the totals are in the summary at the top). */
export function PerformanceHeader({ state, mode }: { state: OverviewState | null; mode: ContextMode }) {
  const range = state?.range ?? "d";
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-0.5 md:hidden">
      <div className="min-w-0">
        <h2 id={PERFORMANCE_HEADING_ID} tabIndex={-1} className="scroll-mt-20 text-base font-semibold text-1">
          Performance
        </h2>
        <p className="t-caption">
          {periodNote(range)} · {mode === "all" ? "All Accounts" : "This account"} · Totals are in the summary at the top
        </p>
      </div>
      <PeriodControl range={range} currency={state?.currency ?? null} />
    </div>
  );
}

/** Placeholders while an explicit W, M, Y or All period streams in (the rest of Today is already on screen). */
export function KpiLoading() {
  return (
    <section aria-label="Period figures" aria-busy="true" className="max-md:hidden">
      <div className="today-kpis grid grid-cols-3 gap-2.5 lg:grid-cols-5">
        {["Net P&L", "Total R", "Win rate", "Avg R", "Trades"].map(label => (
          <div key={label} className="card today-kpi">
            <Stat label={label} value={<span className="text-3">…</span>} />
          </div>
        ))}
      </div>
      <p role="status" className="sr-only">
        Loading the period figures…
      </p>
    </section>
  );
}

export function PeriodCardLoading({ title }: { title: string }) {
  return (
    <div className="card min-w-0 p-4" aria-busy="true">
      <p className="text-sm font-semibold text-1">{title}</p>
      <p className="t-meta mt-2">Loading…</p>
    </div>
  );
}
