"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { focusComposer } from "@/components/trade/reveal";
import Link from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { ADOPT_LESSON_EVENT, type AdoptedText, type AdoptLessonDetail, offerPlanAdoption } from "./adopt";

/**
 * The two adopt actions of an AI card (R6). Each only opens an existing editor pre-filled; the owner edits and saves it
 * with that editor's own Save, so nothing here writes, and nothing is sent anywhere.
 */

const ADOPT = "inline-flex min-h-10 items-center gap-1.5 self-start text-[0.8125rem] font-semibold text-accent underline-offset-2 hover:underline";

/** Default id of the trade page's journal composer field (`JOURNAL_COMPOSER_ID`). */
const COMPOSER_ID = "journal-composer";

/** "Use as my lesson": the trade's journal composer on Lesson, with the key lesson below any draft. */
export function UseAsLessonButton({ text, source, composerId = COMPOSER_ID }: AdoptedText & { composerId?: string }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <Button
        type="button"
        variant="link"
        size="sm"
        className={ADOPT}
        icon={<Plus aria-hidden="true" />}
        onClick={() => {
          const detail: AdoptLessonDetail = { composerId, text, source };
          window.dispatchEvent(new CustomEvent(ADOPT_LESSON_EVENT, { detail }));
          setMessage(focusComposer("LESSON") ? null : "The journal isn't available on this trade, so the lesson can't be added here.");
        }}
      >
        Use as my lesson
      </Button>
      <span className="t-caption">Opens the lesson composer pre-filled · you edit and save</span>
      <p role="status" className={message ? "t-caption w-full text-warn" : "sr-only"}>
        {message}
      </p>
    </div>
  );
}

/** "Add to today's plan": Today's plan notes of the review's account, with Focus next below the notes already there. */
export function AddToPlanButton({ accountId, text, source }: AdoptedText & { accountId: string }) {
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <Link
        href={`/today?account=${encodeURIComponent(accountId)}`}
        prefetch={false}
        className={ADOPT}
        onClick={event => {
          if (offerPlanAdoption(accountId, { text, source })) return;
          event.preventDefault();
          setMessage("This browser couldn't carry the text over. Copy it from the review into Today's plan.");
        }}
      >
        <Plus aria-hidden="true" className="size-4" />
        Add to today's plan
      </Link>
      <span className="t-caption">Opens Today's plan pre-filled · you edit and save</span>
      <p role="status" className={message ? "t-caption w-full text-warn" : "sr-only"}>
        {message}
      </p>
    </div>
  );
}
