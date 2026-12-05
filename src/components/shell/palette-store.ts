"use client";

import { useSyncExternalStore } from "react";
import type { PaletteIndex, PaletteTrade } from "./types";

/**
 * What the shell already loaded for the command palette (its live trades and last 50 trades), shared with the rest of
 * the page so nothing else reads it again: the trade forms' instrument chips (PT7) and the live count in the
 * navigation (S5). Empty until the palette's data arrives, and when it couldn't be read.
 */

interface PaletteFacts {
  /** Distinct symbols of the recent trades, newest first. */
  symbols: readonly string[];
  /** Live trades across every account; 0 until known. */
  liveCount: number;
}

const EMPTY: PaletteFacts = Object.freeze({ symbols: Object.freeze([]), liveCount: 0 });
let facts: PaletteFacts = EMPTY;
const listeners = new Set<() => void>();

/** Distinct symbols, newest first. */
export function recentSymbolsOf(trades: readonly Pick<PaletteTrade, "symbol">[]): readonly string[] {
  return [...new Set(trades.map(trade => trade.symbol).filter(Boolean))];
}

export function publishPaletteTrades(data: Pick<PaletteIndex, "liveTrades" | "recentTrades"> | null | undefined) {
  const symbols = data ? recentSymbolsOf(data.recentTrades) : EMPTY.symbols;
  const liveCount = data?.liveTrades.length ?? 0;
  const sameSymbols = symbols.length === facts.symbols.length && symbols.every((symbol, index) => symbol === facts.symbols[index]);
  if (sameSymbols && liveCount === facts.liveCount) return;
  facts = { symbols: sameSymbols ? facts.symbols : symbols, liveCount };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useRecentSymbols(): readonly string[] {
  return useSyncExternalStore(subscribe, () => facts.symbols, () => EMPTY.symbols);
}

export function useLiveTradeCount(): number {
  return useSyncExternalStore(subscribe, () => facts.liveCount, () => 0);
}
