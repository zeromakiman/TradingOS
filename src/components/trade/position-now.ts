import Decimal from "decimal.js";
import { formatMoneyUp, formatPercent, formatPrice, formatQuantity, stripZeros } from "@/domain/format";
import type { LedgerTrade } from "@/domain/ledger";
import { closeLegs, livePartialCloses } from "@/domain/partial-closes";
import { displayDay, formatDay, formatTime, type Instant, type TimeDisplay } from "@/domain/time-display";
import type { TradeDetail } from "@/lib/trades-data";
import { unitWord } from "./copy";
import { liveStopMove, type StopMove, whenLabel } from "./model";

/**
 * Position now (EXPERIENCE.md → Component Patterns, T1): what a live position is now, from what the journal recorded
 * while it was live. The newest stop move, the size still open after the journaled partial closes, the entry, the
 * planned target and the initial risk basis. Today's live card reads the same stop, partial closes and initial risk
 * through the helpers here, so both screens describe one position the same way. Partial closes are journal records,
 * not accounting events (§3.6), and a moved stop never changes the R basis: nothing here recomputes risk or P&L. Pure.
 */

const D = Decimal.clone({ precision: 60 });

const NOT_RECORDED = "Not recorded";

/** A partial close as the journal recorded it (Today's `PartialClose` and the close form's records both fit). */
export interface JournaledPartial {
  percent: string | null;
  quantity: string | null;
  price: string | null;
  recordedAt: string;
}

/** "15:28" on the display's current day, else just the day ("Oct 23"): when a stop moved, as Today's card says it. */
export function shortWhen(instant: Instant, now: Instant, display: TimeDisplay): string {
  return displayDay(instant, display) === displayDay(now, display) ? formatTime(instant, display) : formatDay(instant, display);
}

function sizeText(quantity: string, step: string | null, unit: string): string {
  return `${formatQuantity(quantity, step)}${unit ? ` ${unit}` : ""}`;
}

/** "30% closed", "1.50 lots closed", "2 partial closes": what the journal says was taken off the position. */
export function partialsHint(partials: readonly JournaledPartial[], step: string | null, unit: string): string | null {
  if (partials.length === 0) return null;
  if (partials.length === 1) {
    const [only] = partials;
    if (only.percent !== null) return `${stripZeros(only.percent)}% closed`;
    return only.quantity !== null ? `${sizeText(only.quantity, step, unit)} closed` : "Partly closed";
  }
  // Sizes add up exactly; percentages are never added (each may refer to what was left at the time).
  if (partials.every(partial => partial.quantity !== null)) {
    return `${sizeText(partials.reduce((total, partial) => total.plus(partial.quantity as string), new D(0)).toFixed(), step, unit)} closed`;
  }
  return `${partials.length} partial closes`;
}

/** Whether a moved stop sits exactly at the entry (break-even). */
export function stopAtEntry(entryPrice: string | null, move: Pick<StopMove, "price">): boolean {
  return entryPrice !== null && new D(move.price).eq(entryPrice);
}

/**
 * The money at risk at entry, the R denominator, which a moved stop or a partial close never changes: "$1,090.11" with
 * "1R · 1.00% planned" (planned trades), or null when no risk is recorded.
 */
export function initialRiskOf(trade: Pick<LedgerTrade, "initial_risk" | "origin" | "requested_risk_percent">, currency: string): { value: string; hint: string } | null {
  if (trade.initial_risk === null) return null;
  const planned = trade.origin === "PLANNED" && trade.requested_risk_percent !== null ? ` · ${formatPercent(trade.requested_risk_percent)} planned` : "";
  return { value: formatMoneyUp(trade.initial_risk, currency), hint: `1R${planned}` };
}

/** A size the journal implies (a percent of the position): exact when it is on the size step, else `≈` the nearest step. */
function impliedSize(quantity: string, step: string | null, unit: string): string {
  const value = new D(quantity);
  if (step === null || !/^\d+(\.\d+)?$/.test(step) || new D(step).lte(0) || value.mod(step).isZero()) return sizeText(quantity, step, unit);
  return `≈ ${sizeText(value.toNearest(step, Decimal.ROUND_HALF_UP).toFixed(), step, unit)}`;
}

export type PositionTone = "current" | "default" | "muted" | "warning";

export interface PositionNowFact {
  key: "entry" | "stop" | "initialStop" | "openSize" | "initialRisk" | "target";
  label: string;
  value: string;
  tone: PositionTone;
  hint: string | null;
}

/** Desktop order (six across); phones lead with what changes: stop now, open size, initial risk. */
export const POSITION_NOW_PHONE_ORDER: Readonly<Record<PositionNowFact["key"], number>> = {
  stop: 1, openSize: 2, initialRisk: 3, entry: 4, initialStop: 5, target: 6,
};

/** "5.37 lots" for a trade without journaled partial closes; "70% · ≈ 3.76 lots" with "30% closed at 1.33291". */
function openSizeFact(detail: TradeDetail, display: TimeDisplay, now: Instant): PositionNowFact {
  const ledger = detail.technical.ledger;
  const tick = detail.instrument?.tickSize ?? null;
  const step = detail.instrument?.quantityStep ?? null;
  const unit = unitWord(detail.instrument?.quantityUnit);
  const records = livePartialCloses(detail.timeline);
  const base = { key: "openSize" as const, label: "Open size" };
  if (ledger.quantity === null) return { ...base, value: NOT_RECORDED, tone: "muted", hint: partialsHint(records, step, unit) };
  const legs = closeLegs(records, { quantity: ledger.quantity }, !detail.timelineTruncated);
  if (legs.kind === "NONE") return { ...base, value: sizeText(ledger.quantity, step, unit), tone: "current", hint: "Nothing closed yet" };
  if (legs.kind === "SPLIT") {
    const size = impliedSize(legs.remaining, step, unit);
    const value = legs.remainingPercent !== null ? `${stripZeros(legs.remainingPercent)}% · ${size}` : size;
    const closed = partialsHint(records, step, unit) ?? "Partly closed";
    // One partial close names its price and when it was recorded, as the journal shows it.
    const [only] = legs.legs;
    const hint = legs.legs.length === 1 ? `${closed} at ${formatPrice(only.price, tick)} · ${shortWhen(only.recordedAt, now, display)}` : closed;
    return { ...base, value, tone: "current", hint };
  }
  // The journal's partial closes don't say how much is still open (a missing size or percent, or more than the position):
  // the recorded size stays, with what the journal says was taken off.
  return { key: "openSize", label: "Size", value: sizeText(ledger.quantity, step, unit), tone: "default", hint: partialsHint(records, step, unit) };
}

/**
 * The six facts of Position now for a live trade; empty for any other state. Wording follows Today's live card: "Stop
 * now 1.33494 · At entry · moved 15:28", "Open size 70% · ≈ 3.76 lots · 30% closed at 1.33291", "Initial stop 1.33697
 * · R basis".
 */
export function positionNow(detail: TradeDetail, now: Instant, display: TimeDisplay): PositionNowFact[] {
  if (detail.state.lifecycle !== "LIVE") return [];
  const ledger = detail.technical.ledger;
  const tick = detail.instrument?.tickSize ?? null;
  const price = (value: string | null) => (value === null ? null : formatPrice(value, tick));
  const entry = price(ledger.entry_price);
  const initialStop = price(ledger.initial_stop);
  const move = liveStopMove(detail.timeline);
  const atPlan = detail.origin === "PLANNED" && ledger.entry_price !== null && ledger.planned_entry !== null && new D(ledger.entry_price).eq(ledger.planned_entry);
  const entered = ledger.entered_at !== null ? whenLabel(ledger.entered_at, now, display) : null;
  const risk = initialRiskOf(ledger, detail.account.currency);
  const target = price(ledger.planned_target);
  const stop: PositionNowFact = move
    ? {
      key: "stop", label: "Stop now", value: formatPrice(move.price, tick), tone: "current",
      hint: stopAtEntry(ledger.entry_price, move) ? `At entry · moved ${shortWhen(move.recordedAt, now, display)}` : `Moved ${shortWhen(move.recordedAt, now, display)}`,
    }
    : { key: "stop", label: "Stop now", value: initialStop ?? NOT_RECORDED, tone: initialStop ? "current" : "muted", hint: initialStop ? "Not moved" : null };
  return [
    {
      key: "entry", label: "Entry", value: entry ?? NOT_RECORDED, tone: entry ? "default" : "muted",
      hint: [entered, atPlan ? "at the planned entry" : null].filter(Boolean).join(" · ") || null,
    },
    stop,
    { key: "initialStop", label: "Initial stop", value: initialStop ?? NOT_RECORDED, tone: initialStop ? "default" : "muted", hint: initialStop ? "R basis" : null },
    openSizeFact(detail, display, now),
    risk
      ? { key: "initialRisk", label: "Initial risk", value: risk.value, tone: "default", hint: risk.hint }
      : { key: "initialRisk", label: "Initial risk", value: NOT_RECORDED, tone: "warning", hint: null },
    detail.origin === "PLANNED"
      ? {
        key: "target", label: "Target", value: target ?? NOT_RECORDED, tone: target ? "default" : "muted",
        hint: ledger.planned_rr !== null ? `planned · ${new D(ledger.planned_rr).toDecimalPlaces(2, D.ROUND_DOWN).toFixed(2)}R` : "planned",
      }
      : { key: "target", label: "Target", value: "No plan", tone: "muted", hint: "Recorded live, without a target" },
  ];
}
