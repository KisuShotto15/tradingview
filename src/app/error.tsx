"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/monitoring/report";

/**
 * The app's error page. Without it a render crash showed Next's default page;
 * this one reports the error and offers a retry in the app's own colours.
 */
export default function Error({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    reportError(error, "boundary", error.digest ? { digest: error.digest } : undefined);
  }, [error]);

  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-tv-bg px-6 text-center text-tv-text">
      <div className="text-sm font-semibold">Something went wrong</div>
      <div className="max-w-sm text-xs text-tv-text-dim">
        The error has been recorded. Your charts, drawings and settings are safe.
      </div>
      <div className="flex gap-2">
        <button
          onClick={() => unstable_retry()}
          className="rounded border border-tv-border px-3 py-1.5 text-xs text-tv-text hover:bg-tv-panel-hover"
        >
          Try again
        </button>
        <button
          onClick={() => window.location.reload()}
          className="rounded px-3 py-1.5 text-xs text-tv-text-dim hover:text-tv-text"
        >
          Reload
        </button>
      </div>
    </div>
  );
}
