"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { evidenceDisplayName } from "@/components/evidence/labels";
import { uploadStagedEvidence } from "@/components/evidence/upload";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { recordingRetryLabel, recordingUploadFailed } from "./forms/copy";
import { dropRecordingUploads, failedUploads, peekRecordingUploads } from "./forms/recording-uploads";

/**
 * "1 screenshot didn't upload. Your trade is saved. Retry" (EXPERIENCE.md › Upload failure, PT6): on the trade page that
 * Record Live Trade opened, for the screenshots it staged that didn't upload. It never blocks the page. The failure is
 * announced politely once the page is open; Retry uploads the images only, with their evidence ids, so it can't record
 * the trade again or save an image twice. Nothing renders when there was no failure.
 */
export function RecordingUploadNotice({ tradeId, upload = uploadStagedEvidence }: { tradeId: string; upload?: typeof uploadStagedEvidence }) {
  const [items, setItems] = useState(() => peekRecordingUploads(tradeId));
  const [announcement, setAnnouncement] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const [retrying, startRetry] = useTransition();

  // Announced after the page opened (a live region only speaks changes), and let go when the page is left.
  useEffect(() => {
    const initial = peekRecordingUploads(tradeId);
    if (initial) setAnnouncement(recordingUploadFailed(initial.length));
    return () => dropRecordingUploads(tradeId);
  }, [tradeId]);

  const retry = (onSaved: () => void) => {
    if (!items) return;
    startRetry(async () => {
      const results = await upload(tradeId, items.map(item => ({ ...item, status: "staged" as const })));
      const left = failedUploads(items, results);
      if (left.length === 0) {
        dropRecordingUploads(tradeId);
        setItems(null);
        setSaved(items.length);
        setAnnouncement(items.length === 1 ? "1 screenshot saved." : `${items.length} screenshots saved.`);
        onSaved();
        return;
      }
      setItems(left);
      setAnnouncement(`${recordingUploadFailed(left.length)} ${left[0].error ?? ""}`.trim());
    });
  };

  const names = items?.map(item => evidenceDisplayName(item.label, item.timeframe)) ?? [];
  return (
    <>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {items && items.length > 0 && (
        <Callout
          tone="warning"
          title={recordingUploadFailed(items.length)}
          action={
            <RetryButton label={recordingRetryLabel(names)} retrying={retrying} onRetry={retry} />
          }
        >
          {items[0].error ?? "Retry uploads the screenshot only. You can also add it later in the journal composer."}
        </Callout>
      )}
      {saved !== null && items === null && (
        <Callout tone="positive" title={saved === 1 ? "Screenshot saved" : `${saved} screenshots saved`}>
          It's in the trade's evidence.
        </Callout>
      )}
    </>
  );
}

/** The named Retry; it refreshes the page's evidence once the images are saved (the router exists only here, on use). */
function RetryButton({ label, retrying, onRetry }: { label: string; retrying: boolean; onRetry: (onSaved: () => void) => void }) {
  const router = useRouter();
  return (
    <Button type="button" size="sm" icon={<RefreshCw aria-hidden="true" />} loading={retrying} loadingText="Uploading…" onClick={() => onRetry(() => router.refresh())}>
      {label}
    </Button>
  );
}
