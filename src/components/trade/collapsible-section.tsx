"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { useExpandable } from "@/components/ui/use-expandable";

/**
 * A trade-workspace section that a live trade shows collapsed (T3): the locked plan and Plan vs reality fold to a
 * one-line summary with a native button ("Show locked plan", `aria-expanded`); the content stays in the server HTML
 * while hidden and is unchanged when opened. `#id` links open it, as do `expandAncestors` callers (`reveal`).
 */

export interface CollapsibleSectionProps {
  id: string;
  title: ReactNode;
  /** The line under the title while open (the section's usual meta). */
  meta?: ReactNode;
  /** The one-line summary shown while collapsed. */
  summary: ReactNode;
  /** What the button shows and hides, after "Show"/"Hide": "locked plan", "Plan vs reality". */
  name: string;
  actions?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function CollapsibleSection({ id, title, meta, summary, name, actions, defaultOpen = false, children, className, bodyClassName }: CollapsibleSectionProps) {
  const { open, toggle, root, body } = useExpandable<HTMLElement, HTMLDivElement>(defaultOpen, id);
  const headingId = `${id}-heading`;
  const panelId = `${id}-panel`;
  return (
    <section
      ref={root}
      id={id}
      aria-labelledby={headingId}
      tabIndex={-1}
      data-collapsible=""
      data-open={open ? "true" : "false"}
      className={cx("card min-w-0 scroll-mt-20 outline-none", className)}
    >
      <div className={cx("card-header flex-col flex-nowrap items-stretch gap-1", !open && "pb-3 sm:pb-4")}>
        <div className="flex items-start justify-between gap-3">
          <h2 id={headingId} className="card-title min-w-0">
            {title}
          </h2>
          <div className="-mt-1 flex flex-wrap items-center justify-end gap-2">
            {open && actions}
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={toggle}
              className="inline-flex min-h-9 items-center gap-1 rounded-control px-2 text-sm font-medium whitespace-nowrap text-accent hover:bg-surface-sunken pointer-coarse:min-h-11"
            >
              {open ? "Hide" : "Show"}
              <span className="max-sm:sr-only"> {name}</span>
              <ChevronDown aria-hidden="true" className={cx("size-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
            </button>
          </div>
        </div>
        <div className="t-meta">{open ? meta : summary}</div>
      </div>
      <div ref={body} id={panelId} hidden={!open} className={cx("@container card-body flex flex-col gap-5", bodyClassName)}>
        {children}
      </div>
    </section>
  );
}
