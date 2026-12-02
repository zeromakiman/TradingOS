/** Space kept between the pinned rail and the top bar, and below it. */
export const RAIL_GAP = 4;

/**
 * Whether Today's rail may be pinned: only while all of it fits between the docked top layers and the bottom of the
 * window (pure; RailPin measures).
 */
export function railPinned({ railHeight, viewportHeight, topOffset }: { railHeight: number; viewportHeight: number; topOffset: number }): boolean {
  return railHeight > 0 && railHeight + topOffset + RAIL_GAP * 2 <= viewportHeight;
}
