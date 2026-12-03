import { cx } from "@/components/ui/cx";
import type { TimeDisplay } from "@/domain/time-display";
import type { TradeDetail } from "@/lib/trades-data";
import { POSITION_NOW_PHONE_ORDER, type PositionNowFact, positionNow } from "./position-now";

/**
 * Position now (DESIGN.md → `position-now-strip`; EXPERIENCE.md T1): a 4 px accent edge and six facts, full width under
 * the header of a live trade. The current values (stop now, open size) are in the accent; the R basis stays neutral.
 * Phones show three across, leading with what changes. Renders nothing unless the trade is live. Server component.
 */

const PHONE_ORDER: Readonly<Record<number, string>> = { 1: "max-sm:order-1", 2: "max-sm:order-2", 3: "max-sm:order-3", 4: "max-sm:order-4", 5: "max-sm:order-5", 6: "max-sm:order-6" };

const VALUE_TONE: Readonly<Record<PositionNowFact["tone"], string>> = {
  current: "font-semibold text-accent",
  default: "font-semibold text-1",
  muted: "font-medium text-3",
  warning: "font-semibold text-warn",
};

export const POSITION_NOW_ID = "position-now";

export function PositionNowStrip({ detail, now, display }: { detail: TradeDetail; now: string; display: TimeDisplay }) {
  const facts = positionNow(detail, now, display);
  if (facts.length === 0) return null;
  return (
    <section id={POSITION_NOW_ID} aria-labelledby={`${POSITION_NOW_ID}-heading`} className="@container card min-w-0 border-l-4 border-l-accent px-4 py-3 sm:px-5" data-position-now="">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h2 id={`${POSITION_NOW_ID}-heading`} className="text-[0.9375rem] leading-6 font-semibold text-1">
          Position now
        </h2>
        <p className="t-caption max-sm:hidden">From your journal while live, as on Today</p>
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2.5 @3xl:grid-cols-6 @3xl:gap-x-4">
        {facts.map(fact => (
          <div key={fact.key} className={cx("flex min-w-0 flex-col", PHONE_ORDER[POSITION_NOW_PHONE_ORDER[fact.key]])} data-fact={fact.key}>
            <dt className="text-xs text-2">{fact.label}</dt>
            <dd className={cx("text-[0.9375rem] leading-6 num break-words @3xl:text-[1.0625rem]", VALUE_TONE[fact.tone])}>{fact.value}</dd>
            {fact.hint && <dd className="t-caption num">{fact.hint}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
