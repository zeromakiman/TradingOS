import type { Metadata } from "next";
import { Suspense } from "react";
import { loadTodayPage } from "@/components/today/load-today";
import { PeriodAccounts, PeriodChart, PeriodKpis, PeriodSummary } from "@/components/today/overview-section";
import { KpiLoading, PeriodCardLoading } from "@/components/today/period-figures";
import { TodayScreen } from "@/components/today/today-screen";
import { OVERVIEW_RANGE_LABELS, parseOverviewRange } from "@/domain/all-accounts-overview";

export const metadata: Metadata = { title: "Today · Trading OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * Today (docs/V2_ARCHITECTURE.md §14.1): the home workstation of the account context. `?account=` links switch the
 * context in the proxy before this page renders; first run shows the account onboarding. `?range=` (d, w, m, y, all)
 * and `?currency=` choose the period of the KPI row and the chart, in All Accounts and in one account.
 *
 * D (the default) is computed from today's closed trades in Today's own snapshot: no further read, so it renders with
 * the page. An explicit W, M, Y or All reads that period once (request-cached; in one account scoped to it, the owner's
 * approved TD-S read) and each part showing it streams behind its own boundary, so the verdict, live trades and plans
 * are never held back. The D/W/M/Y/All links are never prefetched, so no period is read before it is chosen.
 */
export default async function TodayPage({ searchParams }: { searchParams?: SearchParams } = {}) {
  const query = (await searchParams) ?? {};
  const options = { range: query.range, currency: query.currency };
  const range = parseOverviewRange(options.range);
  if (range === "d") return <TodayScreen page={await loadTodayPage(options)} />;
  const page = await loadTodayPage({ ...options, deferOverview: true });
  if (page.kind !== "today") return <TodayScreen page={page} />;
  const mode = page.view.context.mode;
  const key = `${page.view.day}:${range}:${options.currency ?? ""}`;
  const label = OVERVIEW_RANGE_LABELS[range].long;
  return (
    <TodayScreen
      page={page}
      period={{
        kpis: (
          <Suspense key={`kpis:${key}`} fallback={<KpiLoading />}>
            <PeriodKpis options={options} mode={mode} />
          </Suspense>
        ),
        summary: (
          <Suspense key={`summary:${key}`} fallback={null}>
            <PeriodSummary options={options} mode={mode} />
          </Suspense>
        ),
        chart: (
          <Suspense key={`chart:${key}`} fallback={<PeriodCardLoading title={`Cumulative P&L · ${label}`} />}>
            <PeriodChart options={options} display={page.view.display} mode={mode} />
          </Suspense>
        ),
        accounts:
          mode === "all" ? (
            <Suspense key={`accounts:${key}`} fallback={<PeriodCardLoading title={`P&L by account · ${label}`} />}>
              <PeriodAccounts options={options} />
            </Suspense>
          ) : null,
      }}
    />
  );
}
