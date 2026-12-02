"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cx } from "@/components/ui/cx";

/**
 * The phone performance summary's button (EXPERIENCE.md → Phone performance summary): a native 44 px button with the
 * period, Total R and net P&L per currency, `aria-expanded` and `aria-controls`; the panel is a labelled region. It is
 * closed on every visit: the state is never stored.
 */
export function SummaryToggle({ period, figures, accessibleFigures, children }: { period: string; figures: string; accessibleFigures: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const panelId = `today-summary-${id}`;
  return (
    // Phones: the button sits beside the title and the panel spans the header below them (the header is a grid there).
    <div className="md:hidden max-md:contents">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(value => !value)}
        className={cx(
          "flex min-h-11 max-w-56 flex-col items-end justify-self-end rounded-control border bg-surface px-3 py-1 text-right",
          open ? "border-accent" : "border-border",
        )}
      >
        <span className="flex items-center gap-1 text-xs text-2">
          {period}
          <ChevronDown aria-hidden="true" className={cx("size-3.5 transition-transform", open && "rotate-180")} />
        </span>
        <span className="truncate text-sm font-semibold text-1 num" aria-hidden="true">
          {figures}
        </span>
        <span className="sr-only">
          Performance summary, {period}: {accessibleFigures}
        </span>
      </button>
      <section id={panelId} aria-label={`Performance summary · ${period}`} hidden={!open} className="card col-span-2 mt-1 p-4">
        {children}
      </section>
    </div>
  );
}
