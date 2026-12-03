"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx";
import { Disclosure } from "./disclosure";

const DeveloperModeContext = createContext(false);

/** Provides the developer-mode flag (cookie `tos_dev`, §13.9); AppShell mounts it. */
export function DeveloperModeProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <DeveloperModeContext.Provider value={value}>{children}</DeveloperModeContext.Provider>;
}

export function useDeveloperMode() {
  return useContext(DeveloperModeContext);
}

/** Id of the element that collects the Technical details of a subtree (`TechnicalDetailsTarget`), or null. */
const TargetContext = createContext<string | null>(null);

/**
 * Collects the Technical details of everything inside it (the trade page's AI cards and AI history, T7) into the
 * element with id `target`, which sits inside the page's one Technical details disclosure, instead of each rendering a
 * disclosure of its own. Sheets and dialogs opened from inside keep theirs in place (`inline`).
 */
export function TechnicalDetailsTarget({ target, children }: { target: string; children: ReactNode }) {
  return <TargetContext.Provider value={target}>{children}</TargetContext.Provider>;
}

export type TechnicalDetailsProps = {
  children: ReactNode;
  summary?: ReactNode;
  /** Overrides the developer-mode flag from context; `true` renders the disclosure open. */
  developerMode?: boolean;
  className?: string;
  /** What the details belong to, named where a page collects them into its one disclosure. */
  label?: string;
  /** Always a disclosure of its own, even inside `TechnicalDetailsTarget` (a sheet or a dialog). */
  inline?: boolean;
};

/**
 * Collapsed disclosure for ids, versions, hashes, raw reports and provider details (§13.9).
 * The content is always in the server HTML; developer mode only changes the initial state. Inside a
 * `TechnicalDetailsTarget` the content moves into that page's one disclosure once the page is interactive.
 */
export function TechnicalDetails({ children, summary = "Technical details", developerMode, className, label = "AI request", inline = false }: TechnicalDetailsProps) {
  const contextDeveloperMode = useDeveloperMode();
  const target = useContext(TargetContext);
  const collected = target !== null && !inline;
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (target !== null && !inline) setHost(document.getElementById(target));
  }, [inline, target]);
  if (collected) {
    return host
      ? createPortal(
        <div className="flex flex-col gap-1 border-t border-border pt-2 first:border-t-0 first:pt-0" data-technical-item="">
          <p className="font-sans text-xs text-text-3">{label}</p>
          {children}
        </div>,
        host,
      )
      : null;
  }
  return (
    <Disclosure summary={summary} open={developerMode ?? contextDeveloperMode} className={cx("technical-details", className)}>
      {children}
    </Disclosure>
  );
}
