"use client";

import { createClient } from "@/lib/supabase/client";
import { fingerprint, ReportLimiter, shouldIgnore, toReport } from "./errors";

const RELEASE = process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null;
const limiter = new ReportLimiter();

/**
 * Record an error in Supabase's `client_errors` (the user's own rows, see
 * supabase/migrations/07_client_errors.sql). Fire and forget: reporting must
 * never throw or cost the user anything visible. Outside production it only
 * logs, so development errors do not fill the table.
 */
export function reportError(err: unknown, source: string, context?: Record<string, unknown>): void {
  try {
    if (typeof window === "undefined") return;
    const r = toReport(err, source, window.location.href, RELEASE, context);
    if (shouldIgnore(r.message, r.stack)) return;
    if (!limiter.allow(fingerprint(r.message, r.stack), Date.now())) return;
    if (process.env.NODE_ENV !== "production") return;
    void createClient()
      .from("client_errors")
      .insert({
        message: r.message,
        stack: r.stack,
        source: r.source,
        url: r.url,
        release: r.release,
        user_agent: navigator.userAgent.slice(0, 300),
        context: r.context ?? null,
      })
      .then(
        () => {},
        () => {},
      );
  } catch {
    // never let the reporter itself break the page
  }
}
