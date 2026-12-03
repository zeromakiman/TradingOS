"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { type DevicePreferences, persistDevicePreference } from "@/components/shell/device-preferences";
import { SegmentedControl } from "@/components/ui/choice";

/**
 * Journal row density on the phone (journal mockup P9): Compact (two lines, the default) or Detailed (a third line with
 * model, planned risk and tags). Switching only changes `data-density` on the list, so it is instant and sends no
 * request; the choice is remembered per device (cookie `tos_density`, read on the server, so the next page renders it
 * without a flash). Desktop rows are not affected (globals.css › Journal density).
 */

export type JournalDensityValue = DevicePreferences["journalDensity"];

const DensityContext = createContext<{ density: JournalDensityValue; choose: (value: JournalDensityValue) => void }>({
  density: "compact",
  choose: () => undefined,
});

const OPTIONS = [
  { value: "compact", label: "Compact" },
  { value: "detailed", label: "Detailed" },
] as const;

export function JournalDensity({ initial, children }: { initial: JournalDensityValue; children: ReactNode }) {
  const [density, setDensity] = useState(initial);
  const choose = (value: JournalDensityValue) => {
    setDensity(value);
    persistDevicePreference("journalDensity", value);
  };
  return (
    <DensityContext.Provider value={{ density, choose }}>
      <div data-density={density} className="contents">
        {children}
      </div>
    </DensityContext.Provider>
  );
}

/** The phone's Compact | Detailed switch, a labelled radio group in the summary line. */
export function DensityToggle({ className }: { className?: string }) {
  const { density, choose } = useContext(DensityContext);
  return (
    <SegmentedControl
      name="journal-density"
      legend="Rows"
      size="sm"
      options={OPTIONS.map(option => ({ ...option }))}
      value={density}
      onValueChange={value => choose(value === "detailed" ? "detailed" : "compact")}
      className={className}
    />
  );
}
