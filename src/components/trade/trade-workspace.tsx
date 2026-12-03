import { Fragment, type ReactNode, Suspense } from "react";
import { PreTradeAiPanel } from "@/components/ai/pre-trade-ai-panel";
import { preTradePlacement } from "@/components/ai/pre-trade-placement";
import { TradeReviewAiPanel } from "@/components/ai/trade-review-ai-panel";
import { toGalleryItems } from "@/components/evidence/gallery-model";
import { EvidenceSelectionProvider } from "@/components/evidence/selection";
import { cx } from "@/components/ui/cx";
import { formatDay } from "@/domain/time-display";
import { LoadingState, Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { TechnicalDetailsTarget } from "@/components/ui/technical-details";
import type { TimeDisplay } from "@/domain/time-display";
import type { TradeDetail } from "@/lib/trades-data";
import { TrashedTradeBanner } from "./delete-dialogs";
import { EvidenceSection } from "./evidence-section";
import { ExecutionSection } from "./execution-section";
import { TradeHashFocus } from "./journal-focus";
import { journalKindsFor } from "./journal/composer-model";
import { JournalSection } from "./journal-section";
import { LiveTradeDock } from "./live-trade-dock";
import { aiRiskDecision, aiRiskLine, duplicateNotes, evidenceMode, lockSummary, type MainSection, type WorkspaceBlock, workspaceLayout } from "./model";
import { PlanSection } from "./plan-section";
import { PositionNowStrip } from "./position-now-strip";
import { RecordingUploadNotice } from "./recording-upload-notice";
import { TECHNICAL_AI_TARGET } from "./reveal";
import { ResultSection } from "./result-section";
import { ReviewSection } from "./review-section";
import { TechnicalSection } from "./technical-section";
import { TradeHeader } from "./trade-header";
import { TradeProgress } from "./trade-progress";
import type { TradeExtras } from "./workspace-data";

/**
 * Trade workspace (docs/V2_ARCHITECTURE.md §14.4): header with the one next action, stepper or live-first banner, then
 * Plan · Execution · Result · Review in the main column and Journal + Evidence beside it (desktop), or one column on
 * phones whose order follows the trade. While live (T1–T5), Position now leads under the header, Close trade heads the
 * main column above the collapsed plan and Plan vs reality, and phones get the docked Note · Stop · Partial · Close
 * bar. One Technical details closes the page (T7). Once a trade is no longer a draft, its pre-trade AI analyses stay readable in a section after the Plan. Paid AI
 * panels stream in behind their own Suspense boundaries and never run anything on load. A link to one of
 * the page's targets (`/trades/<id>#close-trade`, `#record-entry`, `#review`, …) opens it once the trade is on the page
 * (`TradeHashFocus`). Server component.
 */

/** Per-request idempotency keys of the page's actions (a retry of the same submission replays it). */
export interface WorkspaceKeys {
  composer: string;
  duplicate: string;
  discard: string;
  reopen: string;
  review: string;
  entryDetails: string;
}

export function newWorkspaceKeys(): WorkspaceKeys {
  return {
    composer: crypto.randomUUID(), duplicate: crypto.randomUUID(), discard: crypto.randomUUID(), reopen: crypto.randomUUID(), review: crypto.randomUUID(),
    entryDetails: crypto.randomUUID(),
  };
}

export interface TradeWorkspaceProps {
  detail: TradeDetail;
  extras: TradeExtras;
  /** Server time of this request. */
  now: string;
  display: TimeDisplay;
  developerMode: boolean;
  keys: WorkspaceKeys;
}

/** Placeholder of a streaming AI panel; `framed` when the panel is a workspace section of its own. */
function AiPanelSkeleton({ label, framed = false }: { label: string; framed?: boolean }) {
  const skeleton = (
    <LoadingState label={label} className="flex flex-col gap-3">
      <Skeleton width="8rem" height="1.25rem" />
      <SkeletonText lines={2} />
      <div className="flex gap-2">
        <Skeleton width="10rem" height="2.5rem" />
        <Skeleton width="10rem" height="2.5rem" />
      </div>
    </LoadingState>
  );
  return framed ? (
    <div className="card min-w-0">
      <div className="card-body">{skeleton}</div>
    </div>
  ) : (
    skeleton
  );
}

/**
 * Desktop placement of each block (from 1280px): the main column spans both rows on the left; the other two stack in
 * a 28rem column on the right, wide enough for the composer, the timeline and 240px+ thumbnails. Narrower screens show
 * one column in DOM order.
 */
const BLOCK_CLASS: Readonly<Record<WorkspaceBlock, string>> = {
  main: "flex min-w-0 flex-col gap-5 xl:col-start-1 xl:row-span-2 xl:row-start-1 xl:gap-6",
  journal: "min-w-0 xl:col-start-2",
  evidence: "min-w-0 xl:col-start-2",
};

export function TradeWorkspace({ detail, extras, now, display, developerMode, keys }: TradeWorkspaceProps) {
  const layout = workspaceLayout(detail);
  const mode = evidenceMode(detail);
  const lifecycle = detail.state.lifecycle;
  const gallery = toGalleryItems(detail.evidence.items);
  const lock = detail.draft ? lockSummary(detail, extras.lockUsage) : null;
  const archived = detail.account.status === "ARCHIVED";
  // Pre-trade AI tools serve a plan that can still be locked: only an open draft of an active account runs them
  // (§3.2, §9). Its analyses stay readable afterwards: in the Plan of an archived account's draft, and in a section of
  // their own once the trade is no longer a draft (only when there are any, so other trades show nothing).
  const placement = preTradePlacement({
    origin: detail.origin, lifecycle, hasDraft: detail.draft !== null, accountArchived: archived,
    requests: detail.ai.history ? detail.ai.history.preTrade.reduce((total, group) => total + group.rows.length, 0) : null,
    completed: detail.ai.activity.preTradeAnalyses,
  });
  // The AI cards' internals join the page's one Technical details (T7).
  const preTradeAi = placement ? (
    <TechnicalDetailsTarget target={TECHNICAL_AI_TARGET}>
    <Suspense fallback={<AiPanelSkeleton label={placement.tools ? "Loading AI tools" : "Loading pre-trade AI"} framed={placement.frame === "section"} />}>
      <PreTradeAiPanel
        tradeId={detail.tradeId}
        accountId={detail.account.id}
        accountArchived={archived}
        currentRevision={detail.draft?.revision ?? detail.revisionCount}
        riskDecision={aiRiskDecision(detail)}
        riskLine={aiRiskLine(detail)}
        frame={placement.frame}
        developerMode={developerMode}
      />
    </Suspense>
    </TechnicalDetailsTarget>
  ) : null;
  const reviewAi = lifecycle === "CLOSED" || lifecycle === "REVIEWED" ? (
    <TechnicalDetailsTarget target={TECHNICAL_AI_TARGET}>
      <Suspense fallback={<AiPanelSkeleton label="Loading AI review" />}>
        <TradeReviewAiPanel tradeId={detail.tradeId} accountId={detail.account.id} accountArchived={archived} closed noPlan={detail.origin !== "PLANNED"} developerMode={developerMode} />
      </Suspense>
    </TechnicalDetailsTarget>
  ) : null;

  const sections: Readonly<Record<MainSection, ReactNode>> = {
    plan: (
      <>
        <PlanSection detail={detail} extras={extras} now={now} display={display} lock={lock} discardKey={keys.discard} ai={placement?.frame === "plan" ? preTradeAi : null} />
        {placement?.frame === "section" && preTradeAi}
      </>
    ),
    execution: <ExecutionSection detail={detail} extras={extras} now={now} display={display} entryDetailsKey={keys.entryDetails} />,
    result: <ResultSection detail={detail} now={now} display={display} />,
    review: layout.review ? (
      <ReviewSection detail={detail} mode={layout.review} now={now} display={display} keys={{ review: keys.review, reopen: keys.reopen }} ai={reviewAi} />
    ) : null,
  };
  const blocks: Readonly<Record<WorkspaceBlock, ReactNode>> = {
    main: layout.main.map(key => <Fragment key={key}>{sections[key]}</Fragment>),
    journal: (
      <JournalSection
        detail={detail}
        display={display}
        developerMode={developerMode}
        mode={mode}
        gallery={gallery}
        composerKey={keys.composer}
        sticky={layout.stickyComposer}
        collapseBeforeEntry={layout.live}
      />
    ),
    evidence: <EvidenceSection detail={detail} mode={mode} gallery={gallery} developerMode={developerMode} />,
  };
  // A trade in Deleted trades stays readable but takes no changes until it is restored (0020).
  const trashedAt = detail.technical.ledger.trashed_at;
  // Side blocks take the right column's rows in their DOM order.
  let row = 0;
  const grid = (
    <div
      className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_28rem] xl:grid-rows-[auto_1fr] xl:gap-6"
      data-blocks={layout.blocks.join(" ")}
      inert={trashedAt !== null}
    >
      {layout.blocks.map(block => {
        const sideRow = block === "main" ? null : ++row;
        return (
          <div key={block} className={cx(BLOCK_CLASS[block], sideRow === 1 && "xl:row-start-1", sideRow === 2 && "xl:row-start-2")} data-block={block}>
            {blocks[block]}
          </div>
        );
      })}
    </div>
  );

  return (
    // A live trade keeps room under the page for the phone's docked bar (T5), so nothing sits beneath it.
    <div className={cx("flex flex-col gap-5 lg:gap-6", layout.live && "max-md:pb-16")} data-trade-workspace={lifecycle.toLowerCase()}>
      {trashedAt !== null && <TrashedTradeBanner tradeId={detail.tradeId} trashedOn={formatDay(trashedAt, display)} />}
      <TradeHeader
        detail={detail}
        now={now}
        display={display}
        lock={lock}
        keys={{ duplicate: keys.duplicate, discard: keys.discard, reopen: keys.reopen }}
        duplicateNotes={duplicateNotes(detail)}
      />
      {/* Screenshots Record Live Trade staged that didn't upload (PT6); nothing renders otherwise. */}
      <RecordingUploadNotice tradeId={detail.tradeId} />
      {/* A live trade's phone page goes from the title to Position now (T2): the Live pill already says where it is. */}
      <div className={cx("contents", layout.live && "max-md:hidden")}>
        <TradeProgress detail={detail} now={now} display={display} />
      </div>
      {layout.live && <PositionNowStrip detail={detail} now={now} display={display} />}
      {mode.selectable ? <EvidenceSelectionProvider max={mode.max}>{grid}</EvidenceSelectionProvider> : grid}
      <TechnicalSection detail={detail} developerMode={developerMode} gallery={gallery} />
      <TradeHashFocus key={detail.tradeId} />
      {layout.live && trashedAt === null && (
        <LiveTradeDock
          title={detail.title}
          since={detail.technical.ledger.entered_at}
          nowIso={now}
          management={journalKindsFor(mode.timingHint).includes("STOP_CHANGE")}
        />
      )}
    </div>
  );
}
