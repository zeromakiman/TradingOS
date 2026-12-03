// biome-ignore-all lint/performance/noImgElement: owner-only evidence thumbnails are served privately (no-store) and must not enter the image optimizer cache.
import { Image as ImageIcon, Sparkles } from "lucide-react";
import Link from "@/components/ui/app-link";
import { Badge, StatusPill } from "@/components/ui/badge";
import { CustomModelMark, ModelName } from "@/components/trade/custom-model-label";
import { cx } from "@/components/ui/cx";
import type { TradeRowView, ValueView } from "./types";

/**
 * One Journal row (docs/V2_ARCHITECTURE.md §14.5): the whole row links to the trade. One markup serves both layouts,
 * chosen by the width of the list (container query). Below 60rem a two-line row (journal mockup P3): instrument, origin
 * and R; state, time, account, the evidence count and P&L; then a detail line (model, planned risk, tags) that a phone
 * shows only in Detailed mode (P9) and screen readers always get. From 60rem (a 1280px window with the sidebar open) a
 * table-like row whose columns line up with `JOURNAL_COLUMNS`, with a thumbnail only where evidence exists (P2).
 * Wrappers switch between `display: contents` and a real box so each value exists once in the DOM; every cell is placed
 * explicitly, so the DOM keeps reading order (instrument first, thumbnail last).
 */

/**
 * Grid template shared by the rows and the column header. Below 60rem: state, the trade line and the figures. Table
 * columns: thumbnail, trade, model (fits a custom name such as "TSP + IFVG + CISD", P6), planned risk, realized R, P&L,
 * state (fits the longest pill, "Locked · waiting for entry", after a wider gap from the numbers), tags, AI mark. Their
 * minimums add up to about the 60rem the table starts at; spare width goes to trade and tags first.
 */
export const JOURNAL_COLUMNS =
  "grid-cols-[auto_minmax(0,1fr)_auto] @min-[60rem]:grid-cols-[3rem_minmax(10rem,1.5fr)_9.5rem_4.75rem_4.75rem_minmax(5.5rem,0.5fr)_10.75rem_minmax(3rem,1.2fr)_1.25rem]";

/** Tables narrower than 70rem show one tag chip; the count after it covers the rest. */
const WIDE_TAG = "@min-[60rem]:@max-[70rem]:hidden";
const NARROW_TABLE_TAG = "hidden @min-[60rem]:@max-[70rem]:inline";

/**
 * Shown instead of the thumbnail below 64rem, where the list is never a table: a data URL, so a phone requests no
 * evidence image at all (P2), whatever the browser does with hidden lazy images.
 */
const NO_IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

const toneClass: Record<ValueView["tone"], string> = { pos: "value-pos", neg: "value-neg", neutral: "text-1", muted: "text-3" };

const screenshots = (count: number) => (count === 1 ? "1 screenshot" : `${count} screenshots`);

function Value({ value, label, className }: { value: ValueView; label: string; className?: string }) {
  return (
    <span className={cx("num", toneClass[value.tone], className)}>
      <span className="sr-only">{label}: </span>
      {value.srText ? (
        <>
          <span aria-hidden="true">{value.text}</span>
          <span className="sr-only">{value.srText}</span>
        </>
      ) : (
        value.text
      )}
    </span>
  );
}

/** The table's 48×30 thumbnail, only when the trade has evidence; no placeholder otherwise. */
function Thumbnail({ row }: { row: TradeRowView }) {
  if (!row.thumbnail) return null;
  return (
    <span className="relative block h-[1.875rem] w-12 overflow-hidden rounded-[0.25rem] border border-border bg-surface-sunken">
      {/* Decorative preview: the row text carries the trade; the trade page has the full gallery. */}
      <picture>
        <source media="(max-width: 63.99rem)" srcSet={NO_IMAGE} />
        <img src={row.thumbnail.src} alt="" loading="lazy" decoding="async" width={48} height={30} className="size-full object-cover" />
      </picture>
      {/* A fixed dark scrim in both themes, with the on-scrim text colour: it sits on the screenshot, not on a surface. */}
      {row.thumbnail.extra > 0 && (
        <span className="absolute right-0.5 bottom-0.5 rounded bg-[rgb(17_24_39/0.72)] px-0.5 text-[0.5625rem] leading-3 font-semibold text-on-scrim num">
          +{row.thumbnail.extra}
        </span>
      )}
      <span className="sr-only">{screenshots(row.evidenceCount)}</span>
    </span>
  );
}

/** Tag chips; screen readers get every tag in words instead of the chips and the "+n" summary. */
function Tags({ row }: { row: TradeRowView }) {
  const shown = row.tags.length;
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1 @min-[60rem]:col-start-8 @min-[60rem]:row-start-1 @min-[60rem]:flex-nowrap @min-[60rem]:overflow-hidden">
      <span className="sr-only">Tags: {row.tagsText}</span>
      {row.tags.map((tag, index) => (
        <span
          key={tag}
          aria-hidden="true"
          className={cx("max-w-36 min-w-0 truncate rounded bg-surface-sunken px-1.5 text-xs leading-5 text-2", index > 0 && WIDE_TAG)}
        >
          {tag}
        </span>
      ))}
      {row.hiddenTagCount > 0 && (
        <span aria-hidden="true" className={cx("flex-none text-xs text-3", shown > 1 && WIDE_TAG)}>
          +{row.hiddenTagCount}
        </span>
      )}
      {shown > 1 && (
        <span aria-hidden="true" className={cx("flex-none text-xs text-3", NARROW_TABLE_TAG)}>
          +{shown - 1 + row.hiddenTagCount}
        </span>
      )}
    </span>
  );
}

/** The state pill; on a phone its shorter text ("Recheck"), with the full label as its accessible name. */
function State({ state }: { state: TradeRowView["state"] }) {
  if (state.short === state.label) return <StatusPill tone={state.tone}>{state.label}</StatusPill>;
  return (
    <StatusPill tone={state.tone}>
      <span aria-hidden="true" className="md:hidden">
        {state.short}
      </span>
      <span className="max-md:sr-only">{state.label}</span>
    </StatusPill>
  );
}

export function TradeRow({ row }: { row: TradeRowView }) {
  const riskExtra = row.plannedRisk.tone === "muted" ? null : `${row.plannedRisk.text} risk`;
  const metaExtras = row.model !== null || riskExtra !== null;
  const detail = metaExtras || row.tags.length > 0 || row.aiReviewed;
  return (
    <Link
      href={row.href}
      className={cx(
        // scroll-margin: focus never lands under the sticky day row above (SC 2.4.11).
        "relative grid scroll-mt-10 items-center gap-x-2 gap-y-1 px-3 py-1.5 text-1 no-underline transition-colors hover:bg-surface-sunken focus-visible:-outline-offset-2 sm:px-4 @min-[60rem]:gap-x-3 @min-[60rem]:gap-y-0 @min-[60rem]:py-1.5",
        JOURNAL_COLUMNS,
      )}
    >
      {/* Instrument, direction, origin; then when and where, and how much evidence. */}
      <span className="contents @min-[60rem]:col-start-2 @min-[60rem]:row-start-1 @min-[60rem]:flex @min-[60rem]:min-w-0 @min-[60rem]:flex-col">
        <span className="col-span-2 col-start-1 row-start-1 flex min-w-0 items-center gap-2 leading-5">
          <span className="flex-none font-semibold whitespace-nowrap">
            {row.symbol}
            {row.direction && <span className="font-normal text-2"> · {row.direction}</span>}
          </span>
          <Badge className="flex-none" title={row.origin.title ?? undefined}>
            {row.origin.label}
          </Badge>
        </span>
        <span className="col-start-2 row-start-2 flex min-w-0 items-center gap-1.5 t-meta">
          {/* The account truncates first; the time never does. */}
          <span className="min-w-0 truncate">
            <span className="num">{row.timeLabel}</span>
            {row.accountName && <span> · {row.accountName}</span>}
          </span>
          {row.evidenceCount > 0 && (
            <span className="inline-flex flex-none items-center gap-0.5 rounded border border-border px-1 text-xs leading-4 text-2 num @min-[60rem]:hidden">
              <ImageIcon aria-hidden="true" className="size-3" />
              <span aria-hidden="true">{row.evidenceCount}</span>
              <span className="sr-only">{screenshots(row.evidenceCount)}</span>
            </span>
          )}
        </span>
      </span>

      <span className="hidden @min-[60rem]:col-start-3 @min-[60rem]:row-start-1 @min-[60rem]:flex @min-[60rem]:min-w-0 @min-[60rem]:items-center @min-[60rem]:text-sm @min-[60rem]:text-2">
        <span className="sr-only">Model: </span>
        {row.model ? <span className="min-w-0 truncate" title={row.model}>{row.model}</span> : <span className="text-3">—</span>}
        {row.customModel && <CustomModelMark />}
      </span>
      <Value value={row.plannedRisk} label="Planned risk" className="hidden text-sm @min-[60rem]:col-start-4 @min-[60rem]:row-start-1 @min-[60rem]:block @min-[60rem]:text-right" />

      <Value value={row.realizedR} label="Realized R" className="col-start-3 row-start-1 text-right text-sm font-semibold @min-[60rem]:col-start-5" />
      <Value value={row.pnl} label="P&L" className="col-start-3 row-start-2 text-right text-[0.8125rem] @min-[60rem]:col-start-6 @min-[60rem]:row-start-1 @min-[60rem]:text-sm" />

      <span className="col-start-1 row-start-2 flex min-w-0 @min-[60rem]:col-start-7 @min-[60rem]:row-start-1 @min-[60rem]:pl-3">
        <State state={row.state} />
      </span>

      {/* Model, risk, tags and the AI mark: the detail line below 60rem (a phone shows it in Detailed mode only),
          separate columns in the table. */}
      {detail && (
      <span data-row-detail="" className="col-span-3 col-start-1 row-start-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 @min-[60rem]:contents">
        {metaExtras && (
          <span className="t-meta @min-[60rem]:hidden">
            {row.model && <ModelName name={row.model} custom={row.customModel} />}
            {row.model && riskExtra && " · "}
            {riskExtra}
          </span>
        )}
        {row.tags.length > 0 && <Tags row={row} />}
        {row.aiReviewed && (
          <span className="ml-auto flex text-accent @min-[60rem]:col-start-9 @min-[60rem]:row-start-1 @min-[60rem]:ml-0 @min-[60rem]:justify-end" title="AI-reviewed">
            <Sparkles aria-hidden="true" className="size-4" />
            <span className="sr-only">AI-reviewed</span>
          </span>
        )}
      </span>
      )}

      {/* Last in reading order (the row is read as instrument first); the table places it in the first column. */}
      <span className="hidden @min-[60rem]:col-start-1 @min-[60rem]:row-start-1 @min-[60rem]:block">
        <Thumbnail row={row} />
      </span>
    </Link>
  );
}
