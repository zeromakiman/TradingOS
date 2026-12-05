"use client";

import { ChevronRight } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { cx } from "../ui/cx";
import { sectionFromHash } from "./section-tracker";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "./settings-model";

/**
 * Phone Settings, one section at a time (EXPERIENCE.md › S1). Under 768px each section is a row (its name and a
 * one-line summary) that opens the section in place and closes the others. The row is a native button with
 * `aria-expanded` inside the section's heading. `/settings#ai` and the like open their section and move focus to its
 * heading, on every screen size. From 768px every section stays open, as before. Client-side only: no request.
 */

const SECTION_IDS: readonly SettingsSectionId[] = Object.freeze(SETTINGS_SECTIONS.map(section => section.id));

interface OpenSection {
  open: SettingsSectionId | null;
  toggle: (id: SettingsSectionId) => void;
}

const OpenSectionContext = createContext<OpenSection>({ open: null, toggle: () => {} });

function focusHeading(id: SettingsSectionId) {
  // After the section has rendered open.
  requestAnimationFrame(() => document.getElementById(`${id}-title`)?.focus({ preventScroll: true }));
}

export function SettingsSections({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<SettingsSectionId | null>(null);

  useEffect(() => {
    const follow = () => {
      const id = sectionFromHash(SECTION_IDS, window.location.hash);
      if (!id) return;
      setOpen(id);
      focusHeading(id);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  const toggle = useCallback((id: SettingsSectionId) => setOpen(current => (current === id ? null : id)), []);
  const value = useMemo(() => ({ open, toggle }), [open, toggle]);
  return <OpenSectionContext.Provider value={value}>{children}</OpenSectionContext.Provider>;
}

/** The section's name: plain text from 768px, the phone row's button below it. */
export function SettingsSectionToggle({ id, title, summary, danger = false }: { id: SettingsSectionId; title: string; summary: string; danger?: boolean }) {
  const { open, toggle } = useContext(OpenSectionContext);
  const expanded = open === id;
  return (
    <>
      <span className="max-md:hidden">{title}</span>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={`${id}-panel`}
        onClick={() => toggle(id)}
        className={cx("settings-row md:hidden", danger && "settings-row-danger")}
      >
        <span className="flex min-w-0 flex-col items-start text-left">
          <span className={cx("text-base font-semibold leading-6", danger ? "text-neg" : "text-text")}>{title}</span>
          <span className="t-meta max-w-full truncate font-normal">{summary}</span>
        </span>
        <ChevronRight aria-hidden="true" className={cx("size-4 flex-none text-3 transition-transform", expanded && "rotate-90")} />
      </button>
    </>
  );
}

/** The section's description and content: always shown from 768px; on phones only while its row is open. */
export function SettingsSectionPanel({ id, children }: { id: SettingsSectionId; children: ReactNode }) {
  const { open } = useContext(OpenSectionContext);
  return (
    <div id={`${id}-panel`} className={cx("flex flex-col gap-4", open !== id && "max-md:hidden")}>
      {children}
    </div>
  );
}
