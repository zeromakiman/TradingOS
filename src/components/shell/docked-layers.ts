/**
 * Sticky and docked layers never hide the focused element (WCAG 2.2 SC 2.4.11; EXPERIENCE.md → Accessibility Floor ›
 * Pattern semantics). Every layer that is pinned to the top or bottom of the viewport carries `data-docked="top"` or
 * `data-docked="bottom"`; DockedLayers measures them and sets `--docked-top` and `--docked-bottom` on the document,
 * which `scroll-padding` uses, so a focused field is always scrolled clear of them. While the on-screen keyboard is
 * open (`data-keyboard="open"` on the document) every docked layer that does not hold the focus is hidden.
 */

export type DockedEdge = "top" | "bottom";

/** One docked layer: its edge, its offset from that edge when pinned, its height, and whether it is pinned now. */
export type DockedBox = { edge: DockedEdge; offset: number; height: number; pinned: boolean };

/** How far the pinned layers reach into the viewport from each edge, in pixels (stacked layers: the farthest one). */
export function dockedReach(layers: readonly DockedBox[]): Record<DockedEdge, number> {
  const reach = { top: 0, bottom: 0 };
  for (const layer of layers) {
    if (!layer.pinned || !(layer.height > 0)) continue;
    const extent = Math.max(0, layer.offset) + layer.height;
    if (extent > reach[layer.edge]) reach[layer.edge] = Math.ceil(extent);
  }
  return reach;
}

/** Input types that take text and so open the on-screen keyboard. */
const TEXT_INPUTS = new Set(["", "text", "search", "email", "number", "password", "tel", "url", "date", "datetime-local", "month", "time", "week"]);

/** An element that opens the on-screen keyboard when focused: text inputs, textareas, contenteditable regions. */
export function isTextEntry(element: { tagName?: string; type?: string; isContentEditable?: boolean; readOnly?: boolean } | null | undefined): boolean {
  if (!element) return false;
  if (element.isContentEditable) return true;
  const tag = (element.tagName ?? "").toLowerCase();
  if (tag === "textarea") return !element.readOnly;
  return tag === "input" && !element.readOnly && TEXT_INPUTS.has((element.type ?? "").toLowerCase());
}

/**
 * The on-screen keyboard is taken to be open while a text field has focus and the visual viewport is clearly
 * shorter than the layout viewport (at least 120 px and 15 %), which is what a phone keyboard does.
 */
export function keyboardOpen({ layoutHeight, visualHeight, textEntryFocused }: { layoutHeight: number; visualHeight: number; textEntryFocused: boolean }): boolean {
  if (!textEntryFocused || !(layoutHeight > 0)) return false;
  const covered = layoutHeight - visualHeight;
  return covered >= 120 && covered / layoutHeight >= 0.15;
}
