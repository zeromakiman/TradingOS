"use client";

import { useSyncExternalStore } from "react";
import type { PaletteTrade } from "./types";

/**
 * The symbols of the trades the shell already loaded for the command palette (the last 50, newest first), shared with
 * the trade forms' instrument chips (PT7) so they need no request of their own. Empty until the palette's data arrives,
 * and when it couldn't be read.
 */

const EMPTY: readonly string[] = Object.freeze([]);
let symbols: readonly string[] = EMPTY;
const listeners = new Set<() => void>();

/** Distinct symbols, newest first. */
export function recentSymbolsOf(trades: readonly Pick<PaletteTrade, "symbol">[]): readonly string[] {
  return [...new Set(trades.map(trade => trade.symbol).filter(Boolean))];
}

export function publishRecentSymbols(trades: readonly Pick<PaletteTrade, "symbol">[] | null | undefined) {
  const next = trades ? recentSymbolsOf(trades) : EMPTY;
  if (next.length === symbols.length && next.every((symbol, index) => symbol === symbols[index])) return;
  symbols = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRecentSymbols(): readonly string[] {
  return useSyncExternalStore(subscribe, () => symbols, () => EMPTY);
}
