"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useId } from "react";
import { cx } from "@/components/ui/cx";
import { useExpandable } from "@/components/ui/use-expandable";

/**
 * The Before entry band of a live trade's journal (T4): collapsed to one summary line ("5 records · 02:05 → 02:28 · 1
 * screenshot") with a native button named for what it shows ("Show 5 Before entry records", `aria-expanded`). The
 * records stay in the server HTML while hidden; a link to one of them opens the band first (`expandAncestors`).
 */
export function CollapsibleBand({ heading, summary, name, children }: { heading: ReactNode; summary: string; name: string; children: ReactNode }) {
  const { open, toggle, root, body } = useExpandable<HTMLElement, HTMLDivElement>(false);
  const panelId = useId();
  return (
    <section ref={root} data-collapsible="" data-open={open ? "true" : "false"} className="flex flex-col gap-1">
      {heading}
      <div className={cx("flex items-center justify-between gap-3 rounded-control border border-border bg-surface-sunken py-1 pr-1 pl-3", open && "mb-1")}>
        <p className="t-meta num min-w-0">{summary}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
          className="inline-flex min-h-9 flex-none items-center gap-1 rounded-control px-2 text-sm font-medium text-accent hover:bg-surface pointer-coarse:min-h-11"
        >
          {open ? "Hide" : "Show"}
          <span className="sr-only"> {name}</span>
          <ChevronDown aria-hidden="true" className={cx("size-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </div>
      <div ref={body} id={panelId} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
