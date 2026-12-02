"use client";

import { useEffect, useRef, useState } from "react";

/** How long a new verdict must hold before it is announced (several changes in a row are announced once). */
export const VERDICT_ANNOUNCE_DELAY_MS = 1_000;

/**
 * Announces a change of verdict once, through a polite live region (SC 4.1.3): nothing on the first render, nothing
 * while the session ribbon ticks (its time is not part of the verdict), and only the latest of quick changes.
 */
export function VerdictAnnouncer({ message }: { message: string }) {
  const previous = useRef(message);
  const [announced, setAnnounced] = useState("");
  useEffect(() => {
    if (previous.current === message) return;
    previous.current = message;
    const timer = window.setTimeout(() => setAnnounced(message), VERDICT_ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [message]);
  return (
    <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      {announced}
    </p>
  );
}
