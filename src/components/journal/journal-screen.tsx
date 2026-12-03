import { BookOpen, ChevronLeft, ChevronRight, SearchX, Trash2, Wallet } from "lucide-react";
import Link from "@/components/ui/app-link";
import { buttonClasses } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/ui/pagination";
import { DateDefinition } from "./date-definition";
import { DensityToggle, JournalDensity, type JournalDensityValue } from "./density";
import { FilterBar } from "./filter-bar";
import { ClearFiltersLink, FilterLink, JournalNavProvider, RefetchRegion } from "./journal-nav";
import { TradeList } from "./trade-list";
import type { EmptyView, JournalView, QuickView } from "./types";

/**
 * Journal screen (docs/V2_ARCHITECTURE.md §14.5): a fast-scan list of every trade in the account context, grouped by
 * trade date, with quick views, URL-state filters and keyset pagination. Server-rendered from `JournalView`; only the
 * filter controls, the date definition, the density switch and the links that clear filters are client components.
 */

const EMPTY_ICONS = { "no-accounts": Wallet, "no-trades": BookOpen, "no-matches": SearchX, "end-of-list": BookOpen } as const;

function Empty({ empty }: { empty: EmptyView }) {
  const Icon = EMPTY_ICONS[empty.kind];
  return (
    <EmptyState
      className="card"
      headingLevel={2}
      icon={<Icon />}
      title={empty.title}
      description={empty.description}
      actions={empty.actions.map(action =>
        action.clearsFilters ? (
          <ClearFiltersLink key={action.href + action.label} href={action.href} className={buttonClasses({ variant: action.variant })}>
            {action.label}
          </ClearFiltersLink>
        ) : (
          <Link key={action.href + action.label} href={action.href} prefetch={action.prefetch} className={buttonClasses({ variant: action.variant })}>
            {action.label}
          </Link>
        ),
      )}
    />
  );
}

/** Quick views (P1): links to State filter URLs, not ARIA tabs; the current one carries `aria-current="page"`. */
function QuickViews({ views, className }: { views: QuickView[]; className?: string }) {
  return (
    <nav aria-label="Quick views" className={cx("segmented segmented-sm", className)}>
      {views.map(view => (
        <FilterLink
          key={view.key}
          href={view.href}
          aria-current={view.current ? "page" : undefined}
          className="segmented-label flex-1 justify-center pointer-coarse:min-h-11 md:flex-none"
        >
          {view.label}
        </FilterLink>
      ))}
    </nav>
  );
}

function DeletedTradesLink({ className }: { className?: string }) {
  return (
    <Link href="/trades/deleted" className={cx(buttonClasses({ variant: "ghost", size: "sm" }), className)}>
      <Trash2 aria-hidden="true" />
      {/* The phone's title row keeps it short (P4); the name stays "Deleted trades". */}
      <span>
        Deleted<span className="max-md:sr-only"> trades</span>
      </span>
    </Link>
  );
}

type PaginationView = NonNullable<JournalView["pagination"]>;

/** The way back: Newer, or Newest when the remembered trail is shorter than the way back. */
function newerLink(pagination: PaginationView) {
  if (pagination.newerHref) return { href: pagination.newerHref, label: "Newer" };
  return pagination.newestHref ? { href: pagination.newestHref, label: "Newest" } : null;
}

/** Newer and Older in the summary line as well (P8), beside the full pagination under the list. */
function TopPaging({ pagination }: { pagination: PaginationView }) {
  const newer = newerLink(pagination);
  const link = "inline-flex min-h-8 items-center font-medium text-accent no-underline hover:underline pointer-coarse:min-h-11";
  return (
    <span className="flex items-center gap-3">
      {newer && (
        <Link href={newer.href} rel="prev" className={link}>
          <ChevronLeft aria-hidden="true" className="size-3.5" />
          {newer.label}
        </Link>
      )}
      {pagination.olderHref && (
        <Link href={pagination.olderHref} rel="next" className={link}>
          Older
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </Link>
      )}
    </span>
  );
}

export function JournalScreen({ view, density = "compact" }: { view: JournalView; density?: JournalDensityValue }) {
  // Filters only help when there is something to filter (or a filter explains an empty list).
  const showFilters = view.empty === null || view.empty.kind === "no-matches" || view.empty.kind === "end-of-list";
  return (
    <JournalNavProvider>
      <JournalDensity initial={density}>
        <div className="flex flex-col gap-3 md:gap-5">
          {/* Phone (P4): one title row with the context and Deleted trades; the quick views below it. */}
          <header className="page-header mb-0 gap-y-3 max-md:flex-col max-md:items-stretch">
            <div className="flex min-w-0 items-center justify-between gap-3 wrap-anywhere">
              <div className="min-w-0 max-md:flex max-md:items-baseline max-md:gap-2">
                <h1 className="page-header-title">Journal</h1>
                <p className="page-header-description max-md:mt-0 max-md:truncate max-md:text-sm">
                  <span className="font-medium text-1">{view.contextLabel}</span>
                  <span className="max-md:hidden"> · Every trade and its decision history, newest first</span>
                </p>
              </div>
              <DeletedTradesLink className="md:hidden" />
            </div>
            <div className="flex min-w-0 items-center gap-3">
              <QuickViews views={view.quickViews} className="max-md:flex max-md:w-full" />
              <DeletedTradesLink className="max-md:hidden" />
            </div>
          </header>
          {showFilters && <FilterBar filters={view.filters} />}
          {view.notices.map(notice => (
            <Callout key={notice.text} tone={notice.tone} role={notice.tone === "negative" ? "alert" : "status"}>
              {notice.text}
            </Callout>
          ))}
          <RefetchRegion className="flex flex-col gap-3">
            <h2 className="sr-only">Trades</h2>
            {/* Announces the outcome of a filter change: the count, or the empty state's title. */}
            <p className="sr-only" aria-live="polite">
              {view.resultSummary ?? view.empty?.title}
            </p>
            {view.resultSummary && (
              // The summary line: the count, Newer and Older (P8); the zone and how trades are dated at the end on
              // desktop, right after the count on the phone (P4), where the Compact | Detailed switch closes it (P9).
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-3">
                <span aria-hidden="true">
                  <span className="max-md:hidden">{view.resultSummary}</span>
                  <span className="md:hidden">{view.compactSummary}</span>
                </span>
                <span className="flex items-center gap-x-1.5 max-md:-ml-1.5 md:order-last md:ml-auto md:gap-x-3">
                  <span aria-hidden="true" className="md:hidden">
                    ·
                  </span>
                  <span>
                    <span className="max-md:hidden">Times in </span>
                    {view.zoneLabel}
                  </span>
                  <span aria-hidden="true" className="md:hidden">
                    ·
                  </span>
                  <DateDefinition definition={view.dateDefinition} note={view.dateNote} />
                </span>
                {view.pagination && <TopPaging pagination={view.pagination} />}
                {view.edgeLink && (
                  // P7: the same filters in EDGE, never "these N trades" (EDGE counts closed trades by exit day).
                  <Link href={view.edgeLink.href} prefetch={false} title={view.edgeLink.title ?? undefined} className="font-medium text-accent underline-offset-2 hover:underline md:order-last">
                    {view.edgeLink.label} →
                  </Link>
                )}
                <DensityToggle className="ml-auto md:hidden" />
              </div>
            )}
            {view.empty ? <Empty empty={view.empty} /> : <TradeList groups={view.groups} />}
            {view.pagination && (
              <Pagination
                label="Journal pages"
                summary={view.pagination.summary}
                previous={newerLink(view.pagination)}
                next={view.pagination.olderHref ? { href: view.pagination.olderHref, label: "Older" } : null}
              />
            )}
          </RefetchRegion>
        </div>
      </JournalDensity>
    </JournalNavProvider>
  );
}
