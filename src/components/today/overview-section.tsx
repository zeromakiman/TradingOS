import type { TimeDisplay } from "@/domain/time-display";
import { loadTodayOverview, type TodayPageOptions } from "./load-today";
import { type ContextMode, KpiRow, PhoneSummary, PnlByAccountCard, PnlChartCard } from "./period-figures";

/**
 * The parts of Today that wait for an explicit W, M, Y or All period (each awaits the same request-cached read, so the
 * period is read once). The route wraps each in its own Suspense boundary, so the verdict, live trades and plans render
 * first. D never comes here: its figures come with Today's own snapshot.
 */

export async function PeriodKpis({ options, mode }: { options: TodayPageOptions; mode: ContextMode }) {
  return <KpiRow state={await loadTodayOverview(options)} mode={mode} />;
}

export async function PeriodSummary({ options, mode }: { options: TodayPageOptions; mode: ContextMode }) {
  return <PhoneSummary state={await loadTodayOverview(options)} mode={mode} />;
}

export async function PeriodChart({ options, display, mode }: { options: TodayPageOptions; display: TimeDisplay; mode: ContextMode }) {
  return <PnlChartCard state={await loadTodayOverview(options)} display={display} mode={mode} />;
}

export async function PeriodAccounts({ options }: { options: TodayPageOptions }) {
  return <PnlByAccountCard state={await loadTodayOverview(options)} />;
}
