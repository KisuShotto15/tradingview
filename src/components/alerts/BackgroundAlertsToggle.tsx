"use client";

import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import { disablePush, enablePush, pushState, type PushState } from "@/lib/push/subscribe";
import { cn } from "@/lib/utils";

const HINT: Record<PushState, string> = {
  unsupported:
    "This browser cannot receive notifications. On iPhone, add the app to the home screen first (iOS 16.4+).",
  unconfigured: "Background alerts are not set up on this deployment.",
  denied: "Notifications are blocked for this site. Allow them in the browser's site settings.",
  off: "Get a notification when an alert fires while the app is closed. Checked once a minute.",
  on: "On for this device. Alerts are checked once a minute while the app is closed.",
};

/**
 * Turns background alerts (Web Push from the alerts watcher) on or off for
 * this browser. Every device subscribes on its own.
 */
export function BackgroundAlertsToggle({ className }: { className?: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void pushState().then((s) => !cancelled && setState(s));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state === null || state === "unconfigured") return null;
  const canToggle = state === "on" || state === "off";

  async function toggle() {
    if (!canToggle || busy) return;
    setBusy(true);
    try {
      setState(state === "on" ? await disablePush() : await enablePush());
    } catch {
      setState(await pushState());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("flex items-start gap-2 border-b border-tv-border px-3 py-2", className)}>
      <BellRing className="mt-0.5 h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-tv-text">Background alerts</div>
        <div className="text-[11px] leading-snug text-tv-text-dim">{HINT[state]}</div>
      </div>
      {canToggle && (
        <button
          role="switch"
          aria-checked={state === "on"}
          aria-label="Background alerts"
          disabled={busy}
          onClick={toggle}
          className={cn(
            "relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50",
            state === "on" ? "bg-tv-text/90" : "bg-tv-border",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 h-4 w-4 rounded-full bg-tv-bg transition-all",
              state === "on" ? "left-[18px]" : "left-0.5",
            )}
          />
        </button>
      )}
    </div>
  );
}
