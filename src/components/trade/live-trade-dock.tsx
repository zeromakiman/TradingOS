"use client";

import { ChartPie, LogOut, NotebookPen, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LiveFor } from "./live-for";
import { focusComposer, reveal, TRADE_TARGETS } from "./reveal";

/**
 * The phone's docked bar on a live trade (T5; DESIGN.md → Docked bars): "GBPUSD · Short · 12h 35m" with Note, Stop,
 * Partial and Close, fixed above the tab bar. Note, Stop and Partial focus the existing journal composer with that kind
 * selected; Close focuses the existing close form. Nothing is recorded from the bar: each form saves, and the close
 * confirms, exactly as before. It hides while the on-screen keyboard is open (`data-docked`), and the page keeps
 * room for it so nothing important sits beneath it.
 */

export interface LiveTradeDockProps {
  title: string;
  /** When the position went live (the entry time); the duration is left out when unknown. */
  since: string | null;
  nowIso: string;
  /** The composer offers Stop and Partial (always while live, `journalKindsFor`). */
  management: boolean;
}

export function LiveTradeDock({ title, since, nowIso, management }: LiveTradeDockProps) {
  return (
    <section
      aria-label={`Quick actions for ${title}`}
      data-docked="bottom"
      data-live-dock=""
      className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-surface px-3 py-2 md:hidden"
    >
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.8125rem] font-semibold text-1">{title}</p>
          {since && (
            <p className="t-caption flex items-center gap-1.5">
              <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-live" />
              <span className="truncate">
                Live{" "}
                <span className="num">
                  <LiveFor since={since} nowIso={nowIso} />
                </span>
              </span>
            </p>
          )}
        </div>
        <Button type="button" variant="secondary" size="sm" icon={<NotebookPen aria-hidden="true" className="max-[429px]:hidden" />} aria-label="Note: add to the journal" onClick={() => focusComposer("NOTE")}>
          Note
        </Button>
        {management && (
          <>
            <Button type="button" variant="secondary" size="sm" icon={<Shield aria-hidden="true" className="max-[429px]:hidden" />} aria-label="Stop: journal a stop move" onClick={() => focusComposer("STOP_CHANGE")}>
              Stop
            </Button>
            <Button type="button" variant="secondary" size="sm" icon={<ChartPie aria-hidden="true" className="max-[429px]:hidden" />} aria-label="Partial: journal a partial close" onClick={() => focusComposer("PARTIAL_CLOSE")}>
              Partial
            </Button>
          </>
        )}
        {/* Says what it does: a bare "Close" beside the bar's buttons could read as closing the bar. */}
        <Button type="button" variant="secondary" size="sm" icon={<LogOut aria-hidden="true" className="max-[429px]:hidden" />} aria-label="Close trade" onClick={() => reveal(TRADE_TARGETS.closeTrade)}>
          Close
        </Button>
      </div>
    </section>
  );
}
