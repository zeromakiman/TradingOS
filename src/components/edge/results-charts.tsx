import type { ReactNode } from "react";
import { DivergingBarChart, Histogram } from "@/components/charts/bar-chart";
import { formatTickMoney, formatTickR } from "@/components/charts/format";
import { LineChart } from "@/components/charts/line-chart";
import type { HistogramBin } from "@/components/charts/types";
import { Card, CardBody } from "@/components/ui/card";
import type { CurveData, DailyData } from "./model";
import { ViewPanel, ViewSwitch, ViewSwitchButtons } from "./view-switch";

/**
 * Results over time (§13.6, EDGE E2–E4): one equity card (cumulative R with its drawdown underneath, on the same time
 * axis), the Days card (Calendar | Daily bars, each with every mode it had) and the R distribution beside it. Every
 * chart names its trading question, shows its sample, has a table view, and drills down to the trade, the day or the
 * bin in the Journal.
 */

export const DAYS_QUESTION = "When am I winning or losing? · Which days drive results?";

/** E2: Cumulative R on top, the R drawdown "underwater" panel below, one card, one time axis. */
export function EquityCard({ id, curve, sample, xLabel = "Exit day" }: { id?: string; curve: CurveData; sample: string; xLabel?: string }) {
  return (
    <Card as="section" id={id} aria-label="Cumulative R and drawdown" className="scroll-mt-28">
      <CardBody>
        <LineChart
          title="Cumulative R"
          question="Is the process compounding? · Where am I giving profits back?"
          sample={sample}
          series={[{ id: "cumulative-r", name: "Cumulative R", points: curve.cumulative }]}
          underwater={{ name: "R drawdown", points: curve.drawdown, caption: "R drawdown · distance below the running peak" }}
          xLabel={xLabel}
          signBaseline={{ value: "0" }}
          formatTick={formatTickR}
          size="lg"
          empty={{ title: "No R results yet.", description: "Trades with a recorded risk appear here after they close." }}
        />
      </CardBody>
    </Card>
  );
}

/** The Calendar | Daily bars buttons, for a Days card's header (inside `DaysSwitch`). */
export function DaysViewButtons() {
  return (
    <ViewSwitchButtons
      group="days"
      label="Days shown as"
      options={[
        { value: "calendar", label: "Calendar" },
        { value: "bars", label: "Daily bars" },
      ]}
    />
  );
}

/**
 * E3: the Days card: the calendar (default) or daily bars, one at a time, both already rendered so switching sends no
 * request. `calendar` draws the calendar with the given header buttons; without one, the bars are shown alone.
 */
export function DaysSwitch({ calendar, bars }: { calendar: ((buttons: ReactNode) => ReactNode) | null; bars: (buttons: ReactNode) => ReactNode }) {
  if (!calendar) return <>{bars(null)}</>;
  return (
    <ViewSwitch group="days" defaultValue="calendar">
      <ViewPanel group="days" value="calendar">{calendar(<DaysViewButtons />)}</ViewPanel>
      <ViewPanel group="days" value="bars">{bars(<DaysViewButtons />)}</ViewPanel>
    </ViewSwitch>
  );
}

/** EDGE's daily bars: Net R, or net P&L in one currency at a time (the last `DAILY_WINDOW` trading days, the sample says so). */
export function DailyBars({ daily, days }: { daily: DailyData; days: ReactNode }) {
  const options = [
    { value: "r", label: "Net R" },
    ...daily.money.map(entry => ({ value: `pnl:${entry.currency}`, label: daily.money.length > 1 ? `Net P&L · ${entry.currency}` : "Net P&L" })),
  ];
  const actions = (
    <>
      {days}
      <ViewSwitchButtons label="Daily results in" options={options} />
    </>
  );
  return (
    // Remounts when the currencies change, so a choice that no longer exists never hides every variant.
    <ViewSwitch key={options.map(option => option.value).join("|")} defaultValue="r">
      <ViewPanel value="r">
        <DivergingBarChart title="Days" question={DAYS_QUESTION} sample={daily.rSample} data={daily.r} valueName="Net R" formatTick={formatTickR} actions={actions} />
      </ViewPanel>
      {daily.money.map(entry => (
        <ViewPanel key={entry.currency} value={`pnl:${entry.currency}`}>
          <DivergingBarChart
            title="Days"
            question={DAYS_QUESTION}
            sample={entry.sample}
            data={entry.data}
            valueName={`Net P&L · ${entry.currency}`}
            formatTick={formatTickMoney(entry.currency)}
            actions={actions}
          />
        </ViewPanel>
      ))}
    </ViewSwitch>
  );
}

/** E4: the R distribution, a third of the row beside Days on desktop. */
export function DistributionCard({ id, bins, sample }: { id?: string; bins: HistogramBin[]; sample: string }) {
  return (
    <Card as="section" id={id} aria-label="R distribution" className="scroll-mt-28">
      <CardBody>
        <Histogram
          title="R distribution"
          question="How are outcomes distributed?"
          sample={sample}
          bins={bins}
          formatEdge={formatTickR}
          binLabel="Realized R"
          empty={{ title: "No outcomes to distribute yet.", description: "Trades with a recorded risk appear here after they close." }}
        />
      </CardBody>
    </Card>
  );
}
