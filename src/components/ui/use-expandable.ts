"use client";

import { type RefObject, useEffect, useRef, useState } from "react";
import { hashTargets } from "./disclosure-hash";
import { EXPAND_EVENT } from "./expand";

/**
 * Open state of a collapsible panel (`data-collapsible`): starts at `defaultOpen`, opens when the location hash names
 * `hashId` (on load or later), and opens at once when `expandAncestors` asks, un-hiding the body in the same frame so
 * the caller can scroll to and focus what it holds.
 */
export function useExpandable<R extends HTMLElement, B extends HTMLElement>(defaultOpen: boolean, hashId?: string): {
  open: boolean;
  toggle: () => void;
  root: RefObject<R | null>;
  body: RefObject<B | null>;
} {
  const [open, setOpen] = useState(defaultOpen);
  const root = useRef<R>(null);
  const body = useRef<B>(null);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const expand = () => {
      if (body.current) body.current.hidden = false;
      element.dataset.open = "true";
      setOpen(true);
    };
    const fromHash = () => {
      if (hashId && hashTargets(window.location.hash, hashId)) expand();
    };
    fromHash();
    element.addEventListener(EXPAND_EVENT, expand);
    window.addEventListener("hashchange", fromHash);
    return () => {
      element.removeEventListener(EXPAND_EVENT, expand);
      window.removeEventListener("hashchange", fromHash);
    };
  }, [hashId]);

  return { open, toggle: () => setOpen(value => !value), root, body };
}
