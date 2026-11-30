"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { persistDevicePreference } from "@/components/shell/device-preferences";
import { cx } from "@/components/ui/cx";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";

/**
 * Phones show one breakdown at a time, picked from a list, instead of eight cards in a column; from 768px every card
 * is shown. All cards are in the HTML (server rendered); the picker only changes which one a phone displays.
 */

const SelectedBreakdown = createContext<string | null>(null);

export type BreakdownOption = { value: string; label: string };

/** The breakdown a phone shows first: the remembered one when this page offers it, else the first. */
export function initialBreakdown(options: readonly BreakdownOption[], remembered: string | undefined): string {
  return options.find(option => option.value === remembered)?.value ?? options[0]?.value ?? "";
}

/**
 * `initial` is the device's remembered breakdown (cookie `tos_explorer`, read on the server), so the first paint
 * already shows it; a new pick is remembered for the next visit.
 */
export function BreakdownSwitch({ options, initial, children }: { options: BreakdownOption[]; initial?: string; children: ReactNode }) {
  const [selected, setSelected] = useState(() => initialBreakdown(options, initial));
  const choose = (value: string) => {
    setSelected(value);
    persistDevicePreference("explorerSelection", value);
  };
  return (
    <SelectedBreakdown.Provider value={selected}>
      {options.length > 1 && (
        <Field label="Breakdown shown" labelHidden className="md:hidden">
          <Select value={selected} onChange={event => choose(event.target.value)}>
            {options.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {children}
    </SelectedBreakdown.Provider>
  );
}

/** One breakdown card: hidden on phones unless it is the picked one. */
export function BreakdownPanel({ value, children }: { value: string; children: ReactNode }) {
  const selected = useContext(SelectedBreakdown);
  return <div className={cx(selected !== null && selected !== value && "max-md:hidden")}>{children}</div>;
}
