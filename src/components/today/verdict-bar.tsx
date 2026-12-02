import { CircleCheck, OctagonX, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { STATUS_HEADING_ID } from "./dom-ids";
import { SessionRibbon } from "./session-ribbon";
import { AccountStatusDialogs } from "./status-actions";
import { ReasonList, statusAccount } from "./status-section";
import type { HeadlineTone, TodayView } from "./types";
import { VerdictAnnouncer } from "./verdict-announcer";

/**
 * The verdict bar (DESIGN.md → Verdict bar; EXPERIENCE.md → Verdict bar): whether you can trade, why not, stated once,
 * then the next session and the session ribbon. A 4 px edge in the verdict's colour, an icon and words (never colour
 * alone). One account lists its reasons with the action that resolves each.
 */

const ICON: Readonly<Record<HeadlineTone, ReactNode>> = {
  positive: <CircleCheck aria-hidden="true" />,
  warning: <TriangleAlert aria-hidden="true" />,
  negative: <OctagonX aria-hidden="true" />,
};

const TONE_TEXT: Readonly<Record<HeadlineTone, string>> = { positive: "text-pos", warning: "text-warn", negative: "text-neg" };

/** The words announced once when the verdict changes (never on a ribbon tick). */
export function verdictAnnouncement(view: Pick<TodayView, "verdict">): string {
  return view.verdict.reason ? `${view.verdict.headline}. ${view.verdict.reason}` : view.verdict.headline;
}

export function VerdictBar({ view }: { view: TodayView }) {
  const { verdict } = view;
  const single = view.context.mode === "account" ? view.status[0] : undefined;
  return (
    <section aria-labelledby={STATUS_HEADING_ID} className="card verdict-bar relative flex flex-col gap-1.5 px-4 pt-3 pb-2 md:gap-2 md:px-5" data-tone={verdict.tone}>
      {/* Wide screens keep the ribbon's time and next session at the right of this line (SessionRibbon, embedded). */}
      <h2 id={STATUS_HEADING_ID} tabIndex={-1} className="flex min-w-0 items-center gap-2 text-[1.0625rem] leading-6 font-bold text-1 lg:pr-[27rem]">
        <span className={cx("flex-none [&_svg]:size-5", TONE_TEXT[verdict.tone])}>{ICON[verdict.tone]}</span>
        <span className="min-w-0">{verdict.headline}</span>
      </h2>
      {verdict.reason && <p className="t-meta">{verdict.reason}</p>}
      {single && single.reasons.length > 0 && (
        <AccountStatusDialogs account={statusAccount(single)} focusFallbackId={STATUS_HEADING_ID}>
          <ReasonList status={single} />
        </AccountStatusDialogs>
      )}
      <SessionRibbon nowIso={view.now} embedded />
      <VerdictAnnouncer message={verdictAnnouncement(view)} />
    </section>
  );
}
