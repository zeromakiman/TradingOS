/**
 * Collapsed panels that a link or an action may need to open (the live trade's locked plan, Plan vs reality and Before
 * entry band). Each carries `data-collapsible` and `data-open`; `expandAncestors` asks every collapsed one around an
 * element to open before it is scrolled to or focused, and the panel opens synchronously, so the element can be shown
 * in the same frame. Pure DOM helpers, no React.
 */

export const EXPAND_EVENT = "tos:expand";

const COLLAPSED = '[data-collapsible][data-open="false"]';

/** Opens every collapsed panel that contains `element` (innermost first). */
export function expandAncestors(element: Element | null): void {
  if (typeof element?.closest !== "function") return;
  for (let panel = element.closest(COLLAPSED); panel; panel = panel.parentElement?.closest(COLLAPSED) ?? null) {
    panel.dispatchEvent(new Event(EXPAND_EVENT));
  }
}
