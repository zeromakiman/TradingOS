import { DIRECTION_LABELS, RESULT_LABELS, STATE_LABELS } from "@/components/journal/labels";
import { rangeText } from "@/components/journal/view-model";
import { formatPercent } from "@/domain/format";
import { strategyDay } from "@/domain/time-display";
import { journalHref, parseTradeFilters, type TradeFilters } from "@/lib/trades-data";
import { edgeHref } from "./params";

/**
 * Journal → EDGE (EDGE P7, `.working/directions-edge.html#p7map`). The link carries only what EDGE reads with the same
 * meaning (model, session, origin, instrument, a closed result, entry weekday, strategy and risk-plan versions, exit
 * days and the read-only account filter) and names everything it drops: the Journal's trade-day dates (EDGE dates by
 * exit day), states and reviews (EDGE counts closed trades only), an open result, and the filters EDGE has no
 * equivalent for. It never claims the same trade set: the link reads "Statistics in EDGE", never "these N trades".
 */

/** The parameter that brings the Journal's filters along, for EDGE's arrival notice and its way back. */
export const JOURNAL_PARAM = "journal";

/** A Journal filter EDGE does not apply, in words, with why. */
export interface DroppedFilter {
  key: string;
  label: string;
  reason: string;
}

const NO_EQUIVALENT = "EDGE has no such filter";

/** The Journal filters EDGE leaves out, in the order the Journal shows them. */
export function droppedFilters(filters: TradeFilters, today: string): DroppedFilter[] {
  const dropped: DroppedFilter[] = [];
  const date = rangeText(filters.from, filters.to, today);
  if (date) dropped.push({ key: "date", label: `Date: ${date}`, reason: "the Journal dates trades by trade day; EDGE uses exit days" });
  if (filters.states?.length) {
    dropped.push({ key: "state", label: `State: ${filters.states.map(state => STATE_LABELS[state]).join(", ")}`, reason: "EDGE counts closed trades only" });
  }
  if (filters.reviewed !== undefined) dropped.push({ key: "reviewed", label: `Review: ${filters.reviewed ? "Reviewed" : "Pending"}`, reason: "EDGE has no review filter" });
  if (filters.aiReviewed !== undefined) dropped.push({ key: "ai", label: `AI review: ${filters.aiReviewed ? "Yes" : "No"}`, reason: "EDGE has no review filter" });
  if (filters.result === "OPEN") dropped.push({ key: "result", label: `Result: ${RESULT_LABELS.OPEN}`, reason: "EDGE has no open trades" });
  for (const tag of filters.tags ?? []) dropped.push({ key: `tag:${tag}`, label: `Tag: ${tag}`, reason: "EDGE has no tag filter" });
  if (filters.q) dropped.push({ key: "q", label: `Search: “${filters.q}”`, reason: "EDGE has no search" });
  if (filters.customModel) dropped.push({ key: "customModel", label: "Custom model", reason: NO_EQUIVALENT });
  if (filters.direction) dropped.push({ key: "direction", label: `Direction: ${DIRECTION_LABELS[filters.direction]}`, reason: NO_EQUIVALENT });
  if (filters.riskPercent) dropped.push({ key: "risk", label: `Planned risk: ${formatPercent(filters.riskPercent)}`, reason: NO_EQUIVALENT });
  if (filters.rFrom || filters.rTo) dropped.push({ key: "r-range", label: "R range", reason: NO_EQUIVALENT });
  if (filters.currency) dropped.push({ key: "currency", label: `Currency: ${filters.currency}`, reason: NO_EQUIVALENT });
  return dropped;
}

/** EDGE with the Journal filters it applies with the same meaning, plus the Journal's own filters when some are dropped. */
export function journalEdgeLink(filters: TradeFilters, now: string): { href: string; dropped: DroppedFilter[] } {
  const dropped = droppedFilters(filters, strategyDay(now));
  const closed = filters.closedFrom !== undefined || filters.closedTo !== undefined;
  const base = edgeHref({
    range: closed ? "custom" : "all",
    closedFrom: filters.closedFrom,
    closedTo: filters.closedTo,
    model: filters.model,
    session: filters.session,
    origin: filters.origin,
    instrument: filters.instrument,
    weekday: filters.weekday,
    strategyVersionId: filters.strategyVersionId,
    riskPlanVersionId: filters.riskPlanVersionId,
    result: filters.result === "OPEN" ? undefined : filters.result,
    accountFilter: filters.accountFilter,
    calendar: "NET_R",
  });
  if (!dropped.length) return { href: base, dropped };
  // The Journal's own filters ride along (re-read with the Journal's parser on arrival, never shown raw).
  const journal = journalHref(filters).replace(/^\/journal\??/, "");
  return { href: `${base}${base.includes("?") ? "&" : "?"}${new URLSearchParams({ [JOURNAL_PARAM]: journal }).toString()}`, dropped };
}

/** EDGE's arrival notice from a Journal link: the dropped filters (re-read from the link) and the way back. */
export function journalArrival(raw: string | undefined, now: string): { dropped: DroppedFilter[]; backHref: string } | null {
  if (raw === undefined) return null;
  const { filters } = parseTradeFilters(new URLSearchParams(raw));
  const dropped = droppedFilters(filters, strategyDay(now));
  if (!dropped.length) return null;
  return { dropped, backHref: journalHref(filters) };
}
