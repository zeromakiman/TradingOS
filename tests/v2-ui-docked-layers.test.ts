import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { dockedReach, isTextEntry, keyboardOpen } from "@/components/shell/docked-layers";

// Sticky and docked layers never hide focus (SC 2.4.11): scroll-padding equal to the layers' reach, safe-area insets,
// and layers stepping aside while the on-screen keyboard is open.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

describe("docked layers", () => {
  it("reach as far as the farthest pinned layer on each edge: a docked bar above the tab bar counts with its offset", () => {
    // Phone Plan Trade (393×852): the tab bar (56 px + 34 px safe area) and the docked bar 90 px up, 52 px tall.
    expect(
      dockedReach([
        { edge: "top", offset: 0, height: 56, pinned: true },
        { edge: "bottom", offset: 0, height: 90, pinned: true },
        { edge: "bottom", offset: 90, height: 52.4, pinned: true },
      ]),
    ).toEqual({ top: 56, bottom: 143 });
  });

  it("ignore layers that are not pinned now (static on desktop, hidden while the keyboard is open)", () => {
    expect(
      dockedReach([
        { edge: "bottom", offset: 0, height: 300, pinned: false },
        { edge: "bottom", offset: 90, height: 0, pinned: true },
        { edge: "top", offset: -10, height: 56, pinned: true },
      ]),
    ).toEqual({ top: 56, bottom: 0 });
  });

  it("treat the keyboard as open only while a text field has focus and the visual viewport shrank", () => {
    expect(keyboardOpen({ layoutHeight: 852, visualHeight: 520, textEntryFocused: true })).toBe(true);
    expect(keyboardOpen({ layoutHeight: 852, visualHeight: 520, textEntryFocused: false })).toBe(false);
    // Browser chrome collapsing (a small change) is not a keyboard.
    expect(keyboardOpen({ layoutHeight: 852, visualHeight: 790, textEntryFocused: true })).toBe(false);
    expect(keyboardOpen({ layoutHeight: 0, visualHeight: 0, textEntryFocused: true })).toBe(false);
  });

  it("count text inputs, textareas and contenteditable as text entry, not buttons, checkboxes, radios or selects", () => {
    expect(isTextEntry({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTextEntry({ tagName: "INPUT", type: "" })).toBe(true);
    expect(isTextEntry({ tagName: "INPUT", type: "number" })).toBe(true);
    expect(isTextEntry({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTextEntry({ tagName: "DIV", isContentEditable: true })).toBe(true);
    for (const type of ["checkbox", "radio", "button", "submit", "range", "file"]) expect(isTextEntry({ tagName: "INPUT", type }), type).toBe(false);
    expect(isTextEntry({ tagName: "SELECT" })).toBe(false);
    expect(isTextEntry({ tagName: "INPUT", type: "text", readOnly: true })).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });

  it("set scroll-padding from the measured reach and hide every docked layer without focus while the keyboard is open", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/html \{\s*scroll-padding-top: calc\(var\(--docked-top, 0px\) \+ 0\.5rem\);\s*scroll-padding-bottom: calc\(var\(--docked-bottom, 0px\) \+ 0\.5rem\);/);
    expect(css).toMatch(/:root\[data-keyboard="open"\] \[data-docked\]:not\(:focus-within\) \{\s*display: none !important;/);
  });

  it("mark every sticky and docked layer, each docked bar above the tab bar's safe-area inset", () => {
    const layers: [string, RegExp][] = [
      ["src/components/shell/top-bar.tsx", /className="app-topbar" data-docked="top"/],
      ["src/components/shell/mobile-tab-bar.tsx", /className="mobile-tabbar"[^>]*data-docked="bottom"/],
      ["src/components/today/live-panels.tsx", /data-docked="bottom"\s+className="fixed inset-x-0 bottom-\[calc\(3\.5rem\+env\(safe-area-inset-bottom\)\)\]/],
      ["src/components/trade/forms/plan-trade-form.tsx", /data-docked="bottom"[\s\S]{0,400}bottom-\[calc\(3\.5rem_\+_env\(safe-area-inset-bottom\)\)\]/],
      ["src/components/trade/forms/live-trade-form.tsx", /data-docked="bottom" className="sticky bottom-\[calc\(3\.5rem_\+_env\(safe-area-inset-bottom\)\)\]/],
      // A live trade's composer stays in view from tablet width up; on phones the live trade's docked bar sits above the tab bar.
      ["src/components/trade/journal/composer.tsx", /data-docked=\{sticky \? "bottom" : undefined\}[\s\S]{0,200}"md:sticky md:bottom-0/],
      ["src/components/trade/live-trade-dock.tsx", /data-docked="bottom"[\s\S]{0,200}className="fixed inset-x-0 bottom-\[calc\(3\.5rem\+env\(safe-area-inset-bottom\)\)\]/],
    ];
    for (const [file, pattern] of layers) expect(read(file), file).toMatch(pattern);
    expect(read("src/app/globals.css")).toMatch(/\.mobile-tabbar \{[^}]*padding-bottom: env\(safe-area-inset-bottom\);/);
    expect(read("src/components/shell/app-shell.tsx")).toContain("<DockedLayers />");
  });
});
