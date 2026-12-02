"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { railPinned } from "./rail-rule";

/**
 * Today's rail (EXPERIENCE.md → Sticky rail; Pattern semantics): pinned under the top bar on wide screens only while it
 * fits in the window, so a rail taller than the viewport (a short window, 200% text) scrolls with the page and every part
 * of it stays reachable. Below 1280 px the CSS stacks it under the work column (and on phones spreads its parts through
 * the cockpit), whatever this says.
 */
export function RailPin({ children }: { children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    const measure = () => {
      const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--docked-top")) || 0;
      setPinned(railPinned({ railHeight: element.scrollHeight, viewportHeight: window.innerHeight, topOffset: top }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return (
    <div ref={rail} className="today-rail" data-pinned={pinned ? "true" : undefined}>
      {children}
    </div>
  );
}
