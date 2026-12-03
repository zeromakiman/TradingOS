import { formatDay, STRATEGY_TIME, type TimeDisplay } from "@/domain/time-display";

/**
 * Adopting AI text (EXPERIENCE.md › Adopt AI text, R6): "Use as my lesson" and "Add to today's plan" pre-fill the
 * existing lesson composer or Today's plan notes, below whatever is already written, with a removable "From AI review ·
 * Nov 18" source line. Nothing is saved here: the text is the owner's to edit, and only their own Save (the existing
 * journal and notes actions) writes it. The AI never writes. Pure helpers, plus the browser hand-off they share.
 */

export interface AdoptedText {
  /** The AI's text, in full (the card shows its first sentence). */
  text: string;
  /** `From AI review · Nov 18`: the line the owner can keep or delete. */
  source: string;
}

/** The trade page's lesson composer listens for this (same page, no navigation). */
export const ADOPT_LESSON_EVENT = "tos:adopt-lesson";

export interface AdoptLessonDetail extends AdoptedText {
  /** Id of the composer's text field that takes it. */
  composerId: string;
}

/** Today's plan notes read this once, on the account's Today (a tab-scoped hand-off, never sent anywhere). */
export const ADOPT_PLAN_KEY = "tos:adopt-plan";
/** A hand-off older than this is dropped rather than surprising the owner on a later visit. */
export const ADOPT_PLAN_TTL_MS = 15 * 60_000;

interface PlanAdoption extends AdoptedText {
  accountId: string;
  at: number;
}

/** `From AI review · Nov 18`, the day the review was saved. */
export function adoptSourceLine(at: string, display: TimeDisplay = STRATEGY_TIME): string {
  try {
    return `From AI review · ${formatDay(at, display)}`;
  } catch {
    return "From AI review";
  }
}

/** The existing text, a blank line, then the adopted text and its source line; existing text is never replaced. */
export function appendAdopted(existing: string, adopted: AdoptedText): string {
  const block = `${adopted.text.trim()}\n${adopted.source}`;
  const kept = existing.replace(/\s+$/, "");
  return kept === "" ? block : `${kept}\n\n${block}`;
}

/** The full text of the first of `ids` among a result's full sections, one item per line; null when there is none. */
export function adoptableText(full: readonly { id: string; items: readonly { text: string }[] }[] | null | undefined, ids: readonly string[]): string | null {
  for (const id of ids) {
    const section = full?.find(candidate => candidate.id === id);
    const text = section?.items.map(item => item.text.trim()).filter(Boolean).join("\n");
    if (text) return text;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** A stored hand-off for `accountId` that is still fresh, or null (wrong account, stale, unreadable). */
export function parsePlanAdoption(raw: string | null, accountId: string, now: number): AdoptedText | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { text, source, at } = value;
  if (value.accountId !== accountId || typeof text !== "string" || typeof source !== "string" || typeof at !== "number") return null;
  if (text.trim() === "" || now - at < 0 || now - at > ADOPT_PLAN_TTL_MS) return null;
  return { text, source };
}

/** Leaves the text for the account's Today plan notes; false when this browser keeps nothing (private modes). */
export function offerPlanAdoption(accountId: string, adopted: AdoptedText, now: number = Date.now()): boolean {
  const value: PlanAdoption = { accountId, text: adopted.text, source: adopted.source, at: now };
  try {
    window.sessionStorage.setItem(ADOPT_PLAN_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Takes the hand-off for `accountId` once: it is removed whether or not it applies, so it never comes back. */
export function takePlanAdoption(accountId: string, now: number = Date.now()): AdoptedText | null {
  try {
    const raw = window.sessionStorage.getItem(ADOPT_PLAN_KEY);
    if (raw === null) return null;
    const adopted = parsePlanAdoption(raw, accountId, now);
    // Another account's fresh hand-off stays for that account's Today; anything else is used up or stale.
    if (adopted || !otherAccountFresh(raw, accountId, now)) window.sessionStorage.removeItem(ADOPT_PLAN_KEY);
    return adopted;
  } catch {
    return null;
  }
}

function otherAccountFresh(raw: string, accountId: string, now: number): boolean {
  try {
    const value: unknown = JSON.parse(raw);
    return isRecord(value) && typeof value.accountId === "string" && value.accountId !== accountId && parsePlanAdoption(raw, value.accountId, now) !== null;
  } catch {
    return false;
  }
}
