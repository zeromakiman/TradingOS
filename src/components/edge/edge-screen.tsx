import { ChartNoAxesCombined, FilterX, Landmark } from "lucide-react";
import Link from "next/link";
import { buttonClasses } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import type { DevicePreferences } from "@/components/shell/device-preferences";
import { PageHeader, SectionHeader } from "@/components/ui/page-header";
import { ENTRY_MODELS, TRADE_ORIGINS } from "@/domain/ledger";
import { MAX_LEDGER_ROWS } from "@/lib/performance-data";
import { SESSIONS } from "@/lib/trades-data";
import { rangeText } from "@/components/journal/view-model";
import { strategyDay } from "@/domain/time-display";
import { BreakdownExplorer } from "./breakdown-explorer";
import { EdgeDefinitions } from "./definitions";
import type { EdgeData } from "./edge-data";
import { ExportMenu } from "./export-menu";
import { journalArrival } from "./journal-link";
import { EdgeFilterBar, type FilterSelect } from "./filter-bar";
import { EdgeHeadline } from "./headline";
import {
  breakdownSections, calendarModel, curveData, dailyData, distributionBins, equitySampleLabel, exportLinks, exportUnavailable, headlineModel,
  isAllAccounts, MODEL_LABELS, noMatchDescription, ORIGIN_LABELS, periodLabel, resultsJournalLink, SESSION_LABELS, scopeLabel,
} from "./model";
import { EDGE_PATH, edgeHref, RANGE_LABELS, RANGE_PRESETS } from "./params";
import { EdgePendingRegion, EdgeTransition, PendingLink } from "./pending";
import { PerformanceCalendar } from "./performance-calendar";
import { accountFilterChip, activeFilterCount, filterQuery, linkFilterChips, unappliedNotice } from "./query";
import { DailyBars, DAYS_QUESTION, DaysSwitch, DistributionCard, EquityCard } from "./results-charts";

/**
 * EDGE (docs/V2_ARCHITECTURE.md §14.6): filter row → headline statistics → results over time → performance calendar
 * → breakdowns with drill-down links → calculation definitions. Server rendered; the filter row, the calendar and
 * the chart toggles are small client islands.
 */

export const EDGE_DESCRIPTION = "Deterministic statistics from your closed trades. Charts, calendar days and groups open the trades behind them.";

/** E1: the page's sections, one tap away, in a bar that stays under the top bar (anchors only). */
const JUMPS = [
  { href: "#edge-results", label: "Results" },
  { href: "#edge-curve", label: "Curve" },
  { href: "#edge-days", label: "Days" },
  { href: "#edge-distribution", label: "Distribution" },
  { href: "#edge-breakdowns", label: "Breakdowns" },
] as const;

function SectionBar() {
  return (
    <nav
      aria-label="Sections of this page"
      data-docked="top"
      className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 -mx-4 -my-2 overflow-x-auto border-border border-b bg-bg/95 px-4 py-2 backdrop-blur md:top-14 md:mx-0 md:px-0"
    >
      <ul className="flex w-max gap-1">
        {JUMPS.map(jump => (
          <li key={jump.href}>
            <a href={jump.href} className={buttonClasses({ variant: "ghost", size: "sm", className: "text-text-2 pointer-coarse:min-h-11" })}>
              {jump.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function filterSelects(data: EdgeData): FilterSelect[] {
  const { query, instruments } = data;
  return [
    {
      name: "model", label: "Model", value: query.model ?? "",
      options: [{ value: "", label: "All models" }, ...ENTRY_MODELS.map(model => ({ value: model, label: MODEL_LABELS[model] }))],
    },
    {
      name: "session", label: "Entry session", value: query.session ?? "",
      options: [{ value: "", label: "All sessions" }, ...SESSIONS.map(session => ({ value: session, label: SESSION_LABELS[session] }))],
    },
    {
      name: "origin", label: "Origin", value: query.origin ?? "",
      options: [{ value: "", label: "All origins" }, ...TRADE_ORIGINS.map(origin => ({ value: origin, label: ORIGIN_LABELS[origin] }))],
    },
    {
      name: "instrument", label: "Instrument", value: query.instrument ?? "",
      options: [{ value: "", label: "All instruments" }, ...instruments.map(symbol => ({ value: symbol, label: symbol }))],
    },
  ];
}

/**
 * P7: arriving from the Journal with filters EDGE does not apply: what is applied, what is not and why, and that EDGE
 * counts closed trades only. Never "these N trades": the sets can differ.
 */
function JournalArrivalNotice({ data }: { data: EdgeData }) {
  const arrival = journalArrival(data.query.journal, data.now);
  if (!arrival) return null;
  const { query } = data;
  const exitDays = rangeText(query.closedFrom, query.closedTo, strategyDay(data.now));
  const applied = [
    ...(query.model ? [`Model: ${MODEL_LABELS[query.model]}`] : []),
    ...(query.session ? [`Session: ${SESSION_LABELS[query.session]}`] : []),
    ...(query.origin ? [`Origin: ${ORIGIN_LABELS[query.origin]}`] : []),
    ...(query.instrument ? [`Instrument: ${query.instrument}`] : []),
    ...(exitDays ? [`Exit days: ${exitDays}`] : []),
    ...linkFilterChips(query, data.versionNames).map(chip => chip.label),
    ...(accountFilterChip(query, data.context) ? [accountFilterChip(query, data.context)?.label ?? ""] : []),
  ];
  const notApplied = arrival.dropped.map(filter => `${filter.label} (${filter.reason})`);
  return (
    <Callout tone="neutral" role="status" title="From the Journal: some filters were not applied.">
      <p>
        {applied.length > 0 && <>Applied: {applied.join(" · ")}. </>}
        Not applied: {notApplied.length > 1 ? `${notApplied.slice(0, -1).join(", ")} and ${notApplied[notApplied.length - 1]}` : notApplied[0]}. EDGE counts
        closed trades only, so these figures can cover different trades than the Journal list you came from.{" "}
        <Link href={arrival.backHref} prefetch={false} className="font-medium text-accent underline-offset-2 hover:underline">
          Back to the Journal
        </Link>
      </p>
    </Callout>
  );
}

function Notices({ data }: { data: EdgeData }) {
  // A V1 link's options EDGE does not apply (the last 30 trades, trades without an entry time): said, never dropped silently.
  const unapplied = unappliedNotice(data.query);
  if (!data.query.invalid.length && !data.truncated && !unapplied && !data.query.journal) return null;
  return (
    <div className="flex flex-col gap-2">
      <JournalArrivalNotice data={data} />
      {data.query.invalid.length > 0 && (
        <Callout tone="warning" role="status">
          Some filters in this link couldn't be read and were ignored.
        </Callout>
      )}
      {unapplied && (
        <Callout tone="warning" role="status">
          {unapplied}
        </Callout>
      )}
      {data.truncated && (
        <Callout tone="warning" title="Results are incomplete">
          {/* The read keeps the first rows by trade id, which says nothing about dates: never "the first" or "the latest". */}
          Figures cover {MAX_LEDGER_ROWS.toLocaleString("en-US")} of the closed trades that match, not a date range. Narrow the date range for complete statistics.
        </Callout>
      )}
    </div>
  );
}

export function EdgeScreen({ data, preferences }: { data: EdgeData; preferences?: Pick<DevicePreferences, "explorerSelection" | "edgeMeasure"> }) {
  const { context, query, view } = data;
  // The page without the origin filter (the origin comparison needs every origin).
  const withoutOrigin = edgeHref({ ...query, origin: undefined, month: undefined });
  const exportMenu = view && view.closedCount > 0 ? <ExportMenu links={exportLinks(data)} unavailable={exportUnavailable(data)} /> : undefined;
  const header = <PageHeader eyebrow={scopeLabel(context, query)} title="EDGE" description={EDGE_DESCRIPTION} actions={exportMenu} />;

  if (!view) {
    return (
      <>
        {header}
        <EmptyState
          icon={<Landmark />}
          headingLevel={2}
          title="Create your first trading account"
          description="EDGE measures the closed trades of your trading accounts. Add an account, then plan or record trades."
          actions={
            <Link href="/accounts/new" className={buttonClasses({ variant: "primary" })}>
              Create trading account
            </Link>
          }
        />
      </>
    );
  }

  const filtered = activeFilterCount(query) > 0;
  const all = isAllAccounts(context);
  const calendar = calendarModel(data, filterQuery(query));
  const filterBar = (
    <EdgeFilterBar
      // Remounts with every new filter state, so the controls always show what the URL says (also after "Reset").
      key={filterQuery(query)}
      state={{
        range: query.range, closedFrom: query.closedFrom, closedTo: query.closedTo, model: query.model, session: query.session, origin: query.origin,
        instrument: query.instrument, weekday: query.weekday, strategyVersionId: query.strategyVersionId, riskPlanVersionId: query.riskPlanVersionId,
        result: query.result, calendar: query.calendar, currency: query.currency,
      }}
      rangeOptions={RANGE_PRESETS.map(preset => ({ value: preset, label: RANGE_LABELS[preset] }))}
      selects={filterSelects(data)}
      accountFilter={accountFilterChip(query, context)}
      linkFilters={linkFilterChips(query, data.versionNames)}
    />
  );

  return (
    <EdgeTransition>
      {header}
      <div className="flex flex-col gap-6">
        {filterBar}
        <EdgePendingRegion className="flex flex-col gap-6">
          <Notices data={data} />
          {view.closedCount === 0 ? (
            filtered ? (
              <EmptyState
                icon={<FilterX />}
                headingLevel={2}
                title="No closed trades match these filters."
                description={noMatchDescription(query, data.now)}
                actions={
                  <PendingLink href={EDGE_PATH} className={buttonClasses({ variant: "secondary" })}>
                    Reset filters
                  </PendingLink>
                }
              />
            ) : (
              <EmptyState
                icon={<ChartNoAxesCombined />}
                headingLevel={2}
                title="No closed trades yet."
                description="Record or plan a trade; results appear here after you close it."
                actions={
                  <>
                    <Link href="/trades/new" className={buttonClasses({ variant: "primary" })}>
                      Plan Trade
                    </Link>
                    <Link href="/trades/live/new" className={buttonClasses({ variant: "secondary" })}>
                      Record Live Trade
                    </Link>
                  </>
                }
              />
            )
          ) : (
            <>
              <SectionBar />
              <EdgeHeadline id="edge-results" model={headlineModel(view)} period={periodLabel(query, data.now)} journal={resultsJournalLink(data)} />
              <EquityCard id="edge-curve" curve={curveData(view, data.rows, context)} sample={equitySampleLabel(view, all)} />
              <div className="grid gap-4 lg:grid-cols-3">
                <section id="edge-days" aria-label="Days" className="card scroll-mt-28 p-4 md:p-5 lg:col-span-2">
                  <DaysSwitch
                    calendar={
                      calendar
                        ? buttons => (
                            <PerformanceCalendar
                              key={`${calendar.month}|${calendar.baseQuery}`}
                              model={calendar}
                              initialMode={query.calendar}
                              initialCurrency={query.currency ?? null}
                              initialDay={query.day ?? null}
                              title="Days"
                              question={DAYS_QUESTION}
                              headingLevel={3}
                              viewSwitch={buttons}
                            />
                          )
                        : null
                    }
                    bars={buttons => <DailyBars daily={dailyData(view, data.rows)} days={buttons} />}
                  />
                </section>
                <DistributionCard
                  id="edge-distribution"
                  bins={distributionBins(view, data.rows)}
                  sample={`${view.distribution.count} ${view.distribution.count === 1 ? "trade" : "trades"} with recorded risk · 0.5R bins`}
                />
              </div>
              <section id="edge-breakdowns" aria-labelledby="edge-breakdowns-title" className="flex scroll-mt-28 flex-col gap-3">
                <SectionHeader
                  id="edge-breakdowns-title"
                  title="Breakdowns"
                  description="Every group shows its own sample, and no group is called better below 30 trades. The order never changes with the measure."
                />
                <BreakdownExplorer
                  allowCards
                  initialSelection={preferences?.explorerSelection}
                  initialMeasure={preferences?.edgeMeasure ?? "netR"}
                  sections={breakdownSections(view, data.rows, context, query.origin ? { label: ORIGIN_LABELS[query.origin], clearHref: withoutOrigin } : undefined)}
                />
              </section>
              <EdgeDefinitions rows={data.rows.length} truncated={data.truncated} />
            </>
          )}
        </EdgePendingRegion>
      </div>
    </EdgeTransition>
  );
}
