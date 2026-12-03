import { type ComponentProps, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EXPAND_EVENT, expandAncestors } from "@/components/ui/expand";
import { TechnicalDetails, TechnicalDetailsTarget } from "@/components/ui/technical-details";

// Live trade management (epic 3): opening collapsed panels before a link or an action shows what they hold (T3, T4),
// and the trade page's one Technical details (T7).

/** A minimal element: `closest` over a parent chain, recording the events dispatched to it. */
interface FakeElement {
  collapsed: boolean;
  parentElement: FakeElement | null;
  events: string[];
  closest(selector: string): FakeElement | null;
  dispatchEvent(event: Event): boolean;
}

function element(collapsed: boolean, parent: FakeElement | null = null): FakeElement {
  const self: FakeElement = {
    collapsed,
    parentElement: parent,
    events: [],
    closest(selector) {
      expect(selector).toBe('[data-collapsible][data-open="false"]');
      for (let node: FakeElement | null = self; node; node = node.parentElement) if (node.collapsed) return node;
      return null;
    },
    dispatchEvent(event) {
      self.events.push(event.type);
      return true;
    },
  };
  return self;
}

describe("expandAncestors (T3, T4)", () => {
  it("asks every collapsed panel around an element to open, innermost first, and leaves open ones alone", () => {
    const outer = element(true);
    const open = element(false, outer);
    const inner = element(true, open);
    const target = element(false, inner);
    expandAncestors(target as unknown as Element);
    expect(inner.events).toEqual([EXPAND_EVENT]);
    expect(open.events).toEqual([]);
    expect(outer.events).toEqual([EXPAND_EVENT]);
    expect(target.events).toEqual([]);
  });

  it("opens the element itself when it is the collapsed panel (a link to #plan), and does nothing without one", () => {
    const plan = element(true);
    expandAncestors(plan as unknown as Element);
    expect(plan.events).toEqual([EXPAND_EVENT]);
    expect(() => expandAncestors(null)).not.toThrow();
  });
});

/** A disclosure with its content as a child, as JSX would pass it. */
const details = (props: Omit<ComponentProps<typeof TechnicalDetails>, "children">, child: ReactNode) =>
  createElement(TechnicalDetails, props as ComponentProps<typeof TechnicalDetails>, child);
const target = (child: ReactNode) => createElement(TechnicalDetailsTarget, { target: "technical-ai" } as ComponentProps<typeof TechnicalDetailsTarget>, child);

describe("Technical details collected into the trade page's one disclosure (T7)", () => {
  it("renders no disclosure of its own inside a target; sheets and dialogs keep theirs (inline)", () => {
    const collected = renderToStaticMarkup(
      target(details({ label: "AI review" }, "request id")),
    );
    expect(collected).toBe("");
    const inline = renderToStaticMarkup(
      target(details({ inline: true }, "request id")),
    );
    expect(inline).toContain("technical-details");
    expect(inline).toContain("request id");
    // Everywhere else it is the usual collapsed disclosure, opened by developer mode.
    expect(renderToStaticMarkup(details({ developerMode: true }, "ids"))).toMatch(/<details[^>]*open=""/);
  });
});
