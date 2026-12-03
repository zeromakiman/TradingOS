import { Database, Hourglass, PanelRight, ShieldAlert, ShieldCheck, ShieldQuestion, Sparkles } from "lucide-react";
import { type ReactNode, useId } from "react";
import { aiStatusLabel, firstSentence } from "@/domain/ai-summary";
import { formatTime, STRATEGY_TIME, type TimeDisplay } from "@/domain/time-display";
import { StatusPill } from "../ui/badge";
import { Button } from "../ui/button";
import { Callout } from "../ui/callout";
import { cx } from "../ui/cx";
import { TechnicalDetails } from "../ui/technical-details";
import {
  AI_INTERPRETATION_LABEL, type AiAssessmentModel, type AiCardItemModel, type AiCardSectionModel, type AiCardStatus, type AiFactModel, type AiRiskLine,
  dataToken, FROM_TRADING_OS_LABEL, type RiskLineDecision, riskLineText, type SourceChipModel, VIEW_FULL_ANALYSIS, withKeys,
} from "./model";
import { SourceChipList } from "./source-chip";
import { StaleNotice } from "./stale-revision-marker";

/**
 * Concise AI result card (docs/V2_ARCHITECTURE.md §11.1), designed for a 10–20 second read: the deterministic zone
 * (Risk Engine line, "From Trading OS" facts) always comes first and looks different from the advisory zone, which
 * shows the headline and at most two first-sentence items per section. Everything else lives in the full analysis
 * and in Technical details. Server-compatible: no client hooks.
 */

export type { AiCardItemModel, AiCardSectionModel, AiCardStatus, AiRiskLine } from "./model";

export const CONCISE_ITEMS = 2;

export interface AiHeadlineModel extends AiCardItemModel {
  /** Small label above the headline, for example "Why your thesis might be wrong". */
  label?: string;
}

export interface AiCardFailure {
  /** Human reason, for example "The AI provider did not respond in time." */
  reason: string;
  /** Accounting outcome in plain words. */
  accounting?: string | null;
}

export interface AiCardProps {
  /** Short card heading, for example "Setup analysis" or "Week of Oct 6–12". */
  title: string;
  /** Operation in words, for example "Analyze Setup". */
  operationLabel: string;
  /** When the result was saved (or requested, while in progress); shown as a time in `timeDisplay`. */
  completedAt: string;
  status: AiCardStatus;
  /** The deterministic Risk Engine status line; always leads pre-trade cards. */
  riskLine?: AiRiskLine | null;
  /** Concise sections; the card shows at most two items per section, each cut to its first sentence. */
  sections: readonly AiCardSectionModel[];
  /** For example "Based on draft revision 2 · current revision is 3". */
  staleNote?: string | null;
  /**
   * The full-analysis trigger: an element (usually `<FullAnalysisSheet>`, works in server components) or, inside a
   * client component, a handler that opens it (rendered as a "View full analysis" button).
   */
  onOpenFull?: ReactNode | (() => void);
  /** Ids, versions, provider and accounting fields; rendered inside a collapsed Technical details disclosure. */
  technical?: ReactNode;
  /** First sentence of the result's headline field with its citations. */
  headline?: AiHeadlineModel | null;
  /** Trade review assessments (`Plan adherence · Aligned`). */
  assessments?: readonly AiAssessmentModel[];
  /** Deterministic facts from Trading OS (sample size, net R, plan status); never AI text. */
  facts?: readonly AiFactModel[];
  /** Caveat under the facts, for example the small-sample note. */
  factsNote?: string | null;
  /** Shown instead of the sections when the status is FAILED. */
  failure?: AiCardFailure | null;
  /** Opens Technical details by default (Settings → Developer); defaults to the shell's developer-mode context. */
  developerMode?: boolean;
  timeDisplay?: TimeDisplay;
  /** Heading level of the title; section headings use the next level. */
  headingLevel?: 2 | 3 | 4;
  /** The request's one canonical cost string (`aiCostText`), shown beside the status line (R1). */
  cost?: string | null;
  /**
   * Section headings moved up on the phone, in this order, right after the facts (R4: periodic cards put Needs attention
   * and Focus next first); desktop keeps the contract order.
   */
  phoneFirst?: readonly string[];
  /** An action under a section, keyed by its heading (for example "Add to today's plan" under Focus next). */
  sectionActions?: Readonly<Record<string, ReactNode>>;
  className?: string;
}

type HeadingTag = "h2" | "h3" | "h4" | "h5";

function safeTime(at: string, display: TimeDisplay): string | null {
  try {
    return formatTime(at, display);
  } catch {
    return null;
  }
}

const RISK_STYLES: Readonly<Record<RiskLineDecision, { icon: typeof ShieldCheck; className: string }>> = {
  APPROVED: { icon: ShieldCheck, className: "border-pos/30 bg-pos-soft text-pos" },
  BLOCKED: { icon: ShieldAlert, className: "border-neg-border bg-neg-soft text-neg" },
  UNCHECKED: { icon: ShieldQuestion, className: "border-border-strong bg-surface-sunken text-2" },
  RECHECK: { icon: ShieldQuestion, className: "border-warn-border bg-warn-soft text-warn" },
};

/** `Risk Engine · Blocked — …`: deterministic, so it never carries the AI marker. */
export function RiskEngineLine({ line, className }: { line: AiRiskLine; className?: string }) {
  const style = RISK_STYLES[line.decision];
  const Icon = style.icon;
  return (
    <p
      className={cx("flex items-start gap-2 rounded-control border px-3 py-2 text-[0.8125rem] font-medium leading-5", style.className, className)}
      data-zone="risk-engine"
      data-decision={dataToken(line.decision)}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 flex-none" />
      <span>{riskLineText(line)}</span>
    </p>
  );
}

/** The cost chip (DESIGN.md › Cost chip): one canonical cost string of a request (`aiCostText`); nothing while it runs. */
export function CostChip({ cost, className }: { cost: string | null | undefined; className?: string }) {
  if (!cost) return null;
  return (
    <span className={cx("cost-chip", className)} data-zone="cost">
      {cost}
    </span>
  );
}

/** A figure stays at figure size; a sentence-long fact ("No pre-trade plan recorded") reads at the text size. */
const SHORT_FACT = 14;

/**
 * The facts block (DESIGN.md › Facts block, R4): a labelled region "From Trading OS · deterministic", sunken with a
 * strong border, holding the Risk Engine line and the facts. Its figures are never smaller than the AI text below it.
 */
export function FactsBlock({ riskLine, facts = [], note, className }: { riskLine?: AiRiskLine | null; facts?: readonly AiFactModel[]; note?: string | null; className?: string }) {
  const labelId = useId();
  if (!riskLine && facts.length === 0 && !note) return null;
  return (
    <section aria-labelledby={labelId} className={cx("facts-block flex flex-col gap-1.5", className)} data-zone="deterministic">
      <p id={labelId} className="facts-label flex items-center gap-1.5">
        <Database aria-hidden="true" className="size-3.5 flex-none" />
        {FROM_TRADING_OS_LABEL}
      </p>
      {riskLine && <RiskEngineLine line={riskLine} />}
      {facts.length > 0 && (
        <dl className="flex flex-wrap gap-x-7 gap-y-1.5" data-zone="trading-os">
          {withKeys(facts, fact => fact.label).map(({ key, value: fact }) => (
            <div key={key} className="flex min-w-0 flex-col">
              <dt className="text-xs leading-4 text-3">{fact.label}</dt>
              <dd className="facts-figure" data-size={fact.value.length > SHORT_FACT ? "text" : undefined}>
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {note && <p className="t-caption">{note}</p>}
    </section>
  );
}

/** "AI interpretation · advisory": the label of the AI block, in the AI accent; the words never rely on the colour. */
export function AiInterpretationLabel({ id, className }: { id?: string; className?: string }) {
  return (
    <p id={id} className={cx("ai-label flex items-center gap-1.5", className)} data-zone="ai-label">
      <Sparkles aria-hidden="true" className="size-3.5 flex-none" />
      {AI_INTERPRETATION_LABEL}
    </p>
  );
}

/** The card shows the sample once, in the facts block, so the AI block drops its repeated sample chips (R4). */
function withoutSample(sources: readonly SourceChipModel[], drop: boolean): readonly SourceChipModel[] {
  return drop ? sources.filter(source => source.kind !== "sample") : sources;
}

/** Phone order of a section moved up (R4): 1, 2, …; the rest follow; desktop keeps the order as written. */
const PHONE_ORDER = ["max-md:order-1", "max-md:order-2", "max-md:order-3"] as const;
const PHONE_REST = "max-md:order-4";

function phoneOrder(heading: string, phoneFirst: readonly string[]): string | undefined {
  if (phoneFirst.length === 0) return undefined;
  const at = phoneFirst.indexOf(heading);
  return at >= 0 && at < PHONE_ORDER.length ? PHONE_ORDER[at] : PHONE_REST;
}

/** Assessment pills; the word always accompanies the tone. */
export function AssessmentList({ assessments, className }: { assessments: readonly AiAssessmentModel[]; className?: string }) {
  if (assessments.length === 0) return null;
  return (
    <ul aria-label="Assessments" className={cx("flex flex-wrap gap-1.5", className)}>
      {withKeys(assessments, assessment => assessment.label).map(({ key, value: assessment }) => (
        <li key={key}>
          <StatusPill tone={assessment.tone}>
            {assessment.label} · {assessment.value}
          </StatusPill>
        </li>
      ))}
    </ul>
  );
}

interface ConciseSection {
  heading: string;
  items: AiCardItemModel[];
  more: number;
}

function conciseSections(sections: readonly AiCardSectionModel[]): ConciseSection[] {
  return sections
    .filter(section => section.items.length > 0)
    .map(section => ({
      heading: section.heading,
      items: section.items.slice(0, CONCISE_ITEMS).map(item => ({ text: firstSentence(item.text), sources: item.sources })),
      more: Math.max(0, section.items.length - CONCISE_ITEMS),
    }));
}

function FullTrigger({ onOpenFull }: { onOpenFull: AiCardProps["onOpenFull"] }) {
  if (typeof onOpenFull === "function") {
    return (
      <Button type="button" variant="secondary" size="sm" icon={<PanelRight aria-hidden="true" />} onClick={onOpenFull}>
        {VIEW_FULL_ANALYSIS}
      </Button>
    );
  }
  return <>{onOpenFull}</>;
}

export function AiCard({
  title, operationLabel, completedAt, status, riskLine, sections, staleNote, onOpenFull, technical, headline, assessments = [], facts = [], factsNote,
  failure, developerMode, timeDisplay = STRATEGY_TIME, headingLevel = 3, cost, phoneFirst = [], sectionActions = {}, className,
}: AiCardProps) {
  const titleId = useId();
  const aiId = useId();
  const Heading = `h${headingLevel}` as HeadingTag;
  const SectionHeading = `h${headingLevel + 1}` as HeadingTag;
  const time = safeTime(completedAt, timeDisplay);
  const concise = conciseSections(sections);
  const dropSample = facts.some(fact => fact.label === "Sample");
  const rest = phoneOrder("", phoneFirst);
  const hasFooter = Boolean(onOpenFull) || Boolean(technical);

  return (
    <article className={cx("card flex min-w-0 flex-col", className)} aria-labelledby={titleId} data-status={dataToken(status)}>
      <header className="flex flex-col gap-1.5 px-4 pt-4 md:px-5 md:pt-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="t-caption">
            {operationLabel} · {aiStatusLabel(status)}
            {time && (
              <>
                {" · "}
                <time dateTime={completedAt}>{time}</time>
              </>
            )}
          </p>
          <CostChip cost={cost} />
        </div>
        <Heading id={titleId} className="card-title">
          {title}
        </Heading>
        {staleNote && <StaleNotice text={staleNote} className="self-start" />}
      </header>

      <div className="flex flex-col gap-3 p-4 md:p-5">
        <FactsBlock riskLine={riskLine} facts={facts} note={factsNote} />

        {status === "COMPLETED" && (
          <section aria-labelledby={aiId} className="ai-block flex flex-col gap-3" data-zone="ai">
            <AiInterpretationLabel id={aiId} className={phoneFirst.length > 0 ? "max-md:order-first" : undefined} />
            {headline && (
              <div className={cx("flex flex-col gap-1.5", rest)}>
                {headline.label && <p className="text-[0.8125rem] font-semibold text-text">{headline.label}</p>}
                <p className="leading-6 text-text">{firstSentence(headline.text)}</p>
                <SourceChipList sources={withoutSample(headline.sources, dropSample)} />
              </div>
            )}
            {assessments.length > 0 && <AssessmentList assessments={assessments} className={rest} />}
            {withKeys(concise, section => section.heading).map(({ key, value: section }) => (
              <div key={key} className={cx("flex flex-col gap-1", phoneOrder(section.heading, phoneFirst))} data-section={section.heading}>
                <SectionHeading className="text-[0.8125rem] font-semibold text-text">{section.heading}</SectionHeading>
                <ul className="flex flex-col gap-2">
                  {withKeys(section.items, item => item.text).map(({ key: itemKey, value: item }) => (
                    <li key={itemKey} className="flex flex-col gap-1">
                      <p className="leading-6 text-text">{item.text}</p>
                      <SourceChipList sources={withoutSample(item.sources, dropSample)} />
                    </li>
                  ))}
                </ul>
                {section.more > 0 && <p className="t-caption">+{section.more} more in the full analysis</p>}
                {sectionActions[section.heading]}
              </div>
            ))}
          </section>
        )}
        {status !== "COMPLETED" && (
          <div className="flex flex-col gap-3" data-zone="ai">
          {status === "FAILED" && (
            <Callout tone="warning" title={failure?.reason ?? "The request did not complete."}>
              {failure?.accounting ?? "Earlier results are unchanged."}
            </Callout>
          )}
          {status === "IN_PROGRESS" && (
            <p className="t-meta flex items-center gap-2" role="status">
              <Hourglass aria-hidden="true" className="size-4 flex-none" />
              Still running. The result appears here once it is saved; refresh to check.
            </p>
          )}
          </div>
        )}
      </div>

      {hasFooter && (
        <footer className="flex flex-col gap-2 border-t border-border px-4 py-3 md:px-5">
          {onOpenFull && (
            <div className="flex flex-wrap items-center gap-2">
              <FullTrigger onOpenFull={onOpenFull} />
            </div>
          )}
          {technical && <TechnicalDetails developerMode={developerMode} label={title}>{technical}</TechnicalDetails>}
        </footer>
      )}
    </article>
  );
}
