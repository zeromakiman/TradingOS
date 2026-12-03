"use client";

import type { StagedEvidence } from "@/components/evidence/types";
import type { UploadResult } from "@/components/evidence/upload";

/**
 * Screenshots staged on Record Live Trade that didn't upload after the trade was recorded (PT6). They are handed to the
 * trade page in this tab only (kept in memory, never stored or sent anywhere else), where "Retry" uploads the images
 * alone, with the same evidence ids, so a retry is a replay and the trade is never recorded again. Leaving the trade
 * page lets them go; the trade is already saved, and screenshots can still be added in the composer.
 */

const pending = new Map<string, StagedEvidence[]>();

/** The staged items whose upload failed, with each one's human error. */
export function failedUploads(items: readonly StagedEvidence[], results: readonly UploadResult[]): StagedEvidence[] {
  const failed = new Map(results.filter(result => !result.ok).map(result => [result.localId, result.error]));
  return items.filter(item => failed.has(item.localId)).map(item => ({ ...item, status: "failed", error: failed.get(item.localId) ?? item.error }));
}

export function leaveRecordingUploads(tradeId: string, items: readonly StagedEvidence[]) {
  if (items.length) pending.set(tradeId, [...items]);
  else pending.delete(tradeId);
}

export function peekRecordingUploads(tradeId: string): StagedEvidence[] | null {
  return pending.get(tradeId) ?? null;
}

export function dropRecordingUploads(tradeId: string) {
  pending.delete(tradeId);
}
