/** Whether a location hash ("#definitions", percent-encoded or not) targets the section with this id. */
export function hashTargets(hash: string, id: string): boolean {
  if (!hash.startsWith("#") || hash.length < 2) return false;
  try {
    return decodeURIComponent(hash.slice(1)) === id;
  } catch {
    return hash.slice(1) === id;
  }
}

/** Scrolling that a hash jump uses: instant when the person prefers reduced motion (EXPERIENCE.md → Motion). */
export function scrollBehavior(prefersReducedMotion: boolean): ScrollBehavior {
  return prefersReducedMotion ? "auto" : "smooth";
}

/** `prefers-reduced-motion: reduce` in the browser; false where it cannot be read. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
