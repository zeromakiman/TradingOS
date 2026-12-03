"use client";

import type { ReactNode } from "react";
import { useRecentSymbols } from "@/components/shell/recent-symbols";
import { cx } from "@/components/ui/cx";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { GroupError, RequiredLegend } from "./form-parts";

/**
 * Instrument chips on both trade forms (EXPERIENCE.md › Instrument chips, PT7). An account with 6 or fewer instruments
 * shows each as a chip. A larger one shows up to 4 recent symbols (the trades the shell already loaded for the palette,
 * intersected with the account's instruments, newest first) and "All instruments", the full list. Nothing is read for
 * them: no request.
 */

/** Every instrument is a chip up to this many on the account. */
export const ALL_AS_CHIPS_MAX = 6;
/** Recent chips beside "All instruments" on a larger account. */
export const RECENT_CHIPS_MAX = 4;

interface PickerInstrument {
  id: string;
  symbol: string;
}

/** The chips an account shows, and whether the full list ("All instruments") is offered beside them. */
export function instrumentChips<T extends PickerInstrument>(instruments: readonly T[], recentSymbols: readonly string[]): { chips: T[]; all: boolean } {
  if (instruments.length <= ALL_AS_CHIPS_MAX) return { chips: [...instruments], all: false };
  const bySymbol = new Map(instruments.map(item => [item.symbol, item]));
  const chips: T[] = [];
  for (const symbol of recentSymbols) {
    const match = bySymbol.get(symbol);
    if (match && !chips.includes(match)) chips.push(match);
    if (chips.length === RECENT_CHIPS_MAX) break;
  }
  return { chips, all: true };
}

export interface InstrumentPickerProps {
  /** Id of the group (focus and error targets). */
  id: string;
  name: string;
  instruments: readonly PickerInstrument[];
  value: string;
  onChange: (instrumentId: string) => void;
  disabled: boolean;
  error?: string;
  hint: ReactNode;
  /** Shown in place of the chips while there is nothing to pick ("Choose an account first", "No instruments yet"). */
  placeholder: string;
  /** Record Live Trade's "Other symbol": a last chip, or the last entry of All instruments. */
  extra?: { value: string; label: string };
}

export function InstrumentPicker({ id, name, instruments, value, onChange, disabled, error, hint, placeholder, extra }: InstrumentPickerProps) {
  const recent = useRecentSymbols();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  // Nothing to choose from yet: the disabled select says why, as before.
  if (instruments.length === 0 && !extra) {
    return (
      <Field label="Instrument" required id={id} error={error} hint={hint}>
        <Select value="" disabled>
          <option value="" disabled>
            {placeholder}
          </option>
        </Select>
      </Field>
    );
  }

  const { chips, all } = instrumentChips(instruments, recent);
  const chipOptions = [...chips.map(item => ({ value: item.id, label: item.symbol })), ...(extra && !all ? [extra] : [])];
  const onChip = chipOptions.some(option => option.value === value);

  return (
    <div id={id} className="flex min-w-0 flex-col gap-1.5">
      <fieldset className="choice-group" disabled={disabled} aria-describedby={cx(hintId, error && errorId) || undefined}>
        <legend className="choice-legend">
          <RequiredLegend>Instrument</RequiredLegend>
        </legend>
        <div className="filter-chips">
          {chipOptions.map(option => (
            <label key={option.value} className="chip-toggle">
              <input
                className="sr-only"
                type="radio"
                name={name}
                value={option.value}
                required
                checked={value === option.value}
                onChange={event => {
                  if (event.target.checked) onChange(option.value);
                }}
              />
              {option.label}
            </label>
          ))}
          {all && (
            <Select
              aria-label="All instruments"
              value={onChip ? "" : value}
              aria-invalid={error ? true : undefined}
              className="min-h-10 w-auto min-w-40 rounded-pill"
              onChange={event => onChange(event.target.value)}
            >
              <option value="" disabled>
                All instruments
              </option>
              {instruments.map(item => (
                <option key={item.id} value={item.id}>
                  {item.symbol}
                </option>
              ))}
              {extra && <option value={extra.value}>{extra.label}…</option>}
            </Select>
          )}
        </div>
      </fieldset>
      <p id={hintId} className="field-hint flex flex-wrap gap-x-1">
        {all && chips.length > 0 && <span>Recent on this account ·</span>}
        {hint}
      </p>
      <GroupError id={errorId} message={error} />
    </div>
  );
}
