// biome-ignore-all lint/performance/noImgElement: owner-only evidence thumbnails are served privately (no-store) and must not enter the image optimizer cache.
"use client";

import { Check } from "lucide-react";
import { useId, useState } from "react";
import { useOptionalEvidenceSelection } from "@/components/evidence/selection";
import { cx } from "@/components/ui/cx";

/**
 * The AI screenshot picker (EXPERIENCE.md › AI screenshot picker, R7): the trade's own thumbnails in the AI section,
 * as labelled checkboxes ("Include M5 chart, 15:28"). It is the Evidence gallery's selection, so a choice made here
 * shows there and the other way round. At the limit a polite message says so. The thumbnails are the gallery's own
 * image addresses, so the browser reuses what it already loaded. Nothing renders outside the gallery's selection.
 */

export interface AiScreenshotOption {
  id: string;
  /** "M5 chart". */
  name: string;
  /** "15:28" (or a date and time when the screenshots span days). */
  time: string;
  /** The gallery's thumbnail address (`?variant=thumb`). */
  thumbUrl: string;
}

export function AiScreenshotPicker({ options }: { options: readonly AiScreenshotOption[] }) {
  const selection = useOptionalEvidenceSelection();
  const headingId = useId();
  const [message, setMessage] = useState("");
  if (!selection || options.length === 0) return null;
  const ids = new Set(options.map(option => option.id));
  const count = selection.selected.filter(id => ids.has(id)).length;

  const toggle = (option: AiScreenshotOption) => {
    if (selection.isSelected(option.id)) {
      selection.toggle(option.id);
      setMessage(`${option.name} is no longer included.`);
    } else if (selection.selected.length >= selection.max) {
      setMessage(`Up to ${selection.max} screenshots can be included. Deselect one first.`);
    } else {
      selection.toggle(option.id);
      setMessage(`${option.name} included, ${selection.selected.length + 1} of ${selection.max}.`);
    }
  };

  return (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-labelledby={headingId}>
      <legend id={headingId} className="text-[0.8125rem] font-semibold text-2">
        Screenshots to include ({count} of {selection.max})
      </legend>
      <ul className="flex flex-wrap gap-2">
        {options.map(option => {
          const checked = selection.isSelected(option.id);
          return (
            <li key={option.id}>
              <label
                className={cx(
                  "relative block h-14 w-24 cursor-pointer overflow-hidden rounded-control border bg-surface-sunken",
                  checked ? "border-accent outline-2 outline-offset-1 outline-accent" : "border-border",
                  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
                )}
              >
                <img src={option.thumbUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={checked}
                  onChange={() => toggle(option)}
                  aria-label={`Include ${option.name}, ${option.time}`}
                />
                <span
                  aria-hidden="true"
                  className={cx(
                    "absolute top-1 right-1 grid size-4 place-items-center rounded-[4px] border-[1.5px] bg-surface",
                    checked ? "border-accent text-accent" : "border-border-strong text-transparent",
                  )}
                >
                  <Check className="size-3" strokeWidth={3} />
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p role="status" aria-live="polite" className={message ? "t-caption" : "sr-only"}>
        {message}
      </p>
    </fieldset>
  );
}
