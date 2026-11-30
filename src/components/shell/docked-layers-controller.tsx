"use client";

import { useEffect } from "react";
import { type DockedBox, dockedReach, isTextEntry, keyboardOpen } from "./docked-layers";

const PINNED = new Set(["fixed", "sticky"]);

function measure(element: HTMLElement): DockedBox {
  const edge = element.dataset.docked === "top" ? "top" : "bottom";
  const style = getComputedStyle(element);
  const offset = Number.parseFloat(edge === "top" ? style.top : style.bottom);
  return {
    edge,
    offset: Number.isFinite(offset) ? offset : 0,
    height: element.getBoundingClientRect().height,
    // A layer counts only while it is pinned (phones) and shown; the same element may be static on desktop.
    pinned: PINNED.has(style.position) && style.display !== "none" && style.visibility !== "hidden",
  };
}

/**
 * Mounted once by the shell: keeps `--docked-top` / `--docked-bottom` (read by `scroll-padding`) equal to the reach of
 * the docked layers on screen, and `data-keyboard="open"` on the document while the on-screen keyboard is open (see
 * docked-layers.ts). Measures only; no request, no stored state.
 */
export function DockedLayers() {
  useEffect(() => {
    const root = document.documentElement;
    const resize = new ResizeObserver(() => schedule());
    let frame = 0;
    let observed: HTMLElement[] = [];

    const update = () => {
      frame = 0;
      const layers = Array.from(document.querySelectorAll<HTMLElement>("[data-docked]"));
      if (layers.length !== observed.length || layers.some((layer, index) => layer !== observed[index])) {
        resize.disconnect();
        for (const layer of layers) resize.observe(layer);
        observed = layers;
      }
      const viewport = window.visualViewport;
      const open = keyboardOpen({ layoutHeight: window.innerHeight, visualHeight: viewport?.height ?? window.innerHeight, textEntryFocused: isTextEntry(document.activeElement as HTMLInputElement | null) });
      if (open) root.dataset.keyboard = "open";
      else delete root.dataset.keyboard;
      const reach = dockedReach(layers.map(measure));
      root.style.setProperty("--docked-top", `${reach.top}px`);
      root.style.setProperty("--docked-bottom", `${reach.bottom}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    // Docked layers come and go with client navigations (the Plan Trade bar, the live strip).
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      delete root.dataset.keyboard;
    };
  }, []);
  return null;
}
