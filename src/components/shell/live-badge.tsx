"use client";

import { cx } from "../ui/cx";
import { useLiveTradeCount } from "./palette-store";

/** `2 live trades`: the badge's accessible name (EXPERIENCE.md › Live badge, S5). */
export function liveTradesName(count: number): string {
  return `${count} live ${count === 1 ? "trade" : "trades"}`;
}

/**
 * The live count beside Today (S5): "2 live" in the sidebar (just "2" on the icon rail) and "2" on the phone's Today
 * tab, from the live trades the layout already loaded for the palette; no request of its own. Hidden at 0. It names
 * itself "2 live trades" inside the link and is not a live region. There is deliberately no review badge.
 */
export function LiveBadge({ place }: { place: "sidebar" | "tab" }) {
  const count = useLiveTradeCount();
  if (count <= 0) return null;
  return (
    <span className={cx("live-badge", place === "tab" ? "live-badge-tab" : "live-badge-sidebar")} data-live-count={count}>
      <span aria-hidden="true">
        {count}
        {place === "sidebar" && <span className="live-badge-word"> live</span>}
      </span>
      <span className="sr-only">, {liveTradesName(count)}</span>
    </span>
  );
}
