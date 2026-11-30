"use client";

import { ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cx } from "./cx";
import { hashTargets, prefersReducedMotion, scrollBehavior } from "./disclosure-hash";

export type SectionDisclosureProps = {
  /** Section id: `#id` deep links open the section and move focus to its heading. */
  id: string;
  /** The button's specific name ("Calculation definitions", "Show 5 Before entry records"), never a generic "Show". */
  title: ReactNode;
  headingLevel?: 2 | 3 | 4;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
};

/**
 * A collapsible section (EXPERIENCE.md → Accessibility Floor › Pattern semantics): its heading holds a native button
 * with `aria-expanded`; the content stays in the server HTML while collapsed (`hidden`). A link to `#id`, on load or
 * later, opens it and moves focus to its heading, scrolling instantly when the person prefers reduced motion.
 */
export function SectionDisclosure({ id, title, headingLevel = 2, defaultOpen = false, children, className, bodyClassName }: SectionDisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  const heading = useRef<HTMLHeadingElement>(null);
  const Heading = `h${headingLevel}` as const;

  useEffect(() => {
    const reveal = () => {
      if (!hashTargets(window.location.hash, id)) return;
      setOpen(true);
      requestAnimationFrame(() => {
        heading.current?.scrollIntoView({ behavior: scrollBehavior(prefersReducedMotion()), block: "start" });
        heading.current?.focus({ preventScroll: true });
      });
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, [id]);

  return (
    <section id={id} aria-labelledby={`${id}-heading`} className={cx("disclosure section-disclosure scroll-mt-20", className)} data-open={open ? "true" : "false"}>
      <Heading id={`${id}-heading`} ref={heading} tabIndex={-1} className="section-disclosure-heading">
        <button type="button" className="disclosure-summary" aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen(value => !value)}>
          <ChevronRight aria-hidden="true" className="disclosure-chevron" />
          <span>{title}</span>
        </button>
      </Heading>
      <div id={`${id}-panel`} className={cx("disclosure-body", bodyClassName)} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
