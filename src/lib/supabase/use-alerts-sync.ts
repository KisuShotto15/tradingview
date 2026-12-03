"use client";

import { useEffect } from "react";
import { useAlertsStore } from "@/lib/store/alerts-store";
import { diffAlerts, mergeAlerts } from "@/lib/alerts/sync";
import { useAuth } from "./auth-context";
import { loadAlertRows, upsertAlertRows } from "./alerts-data";

const DEBOUNCE_MS = 1000;
/** How often to pick up changes made elsewhere (another device, the watcher). */
const PULL_MS = 60_000;

/**
 * Keeps the standalone alerts (price / RSI / MACD) in `user_alerts`.
 *
 * On sign-in, and again on focus and every minute, the cloud set is merged
 * with this device's (`mergeAlerts`: newer change wins per alert, deletions
 * travel as tombstones) — the pull is what shows an alert the background
 * watcher fired and switched off. Local edits are pushed a second after they
 * settle, as the rows that changed since the last sync.
 */
export function useAlertsSync() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    let ready = false;
    let applying = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let synced = snapshot();

    function snapshot() {
      const s = useAlertsStore.getState();
      return { alerts: s.alerts, deleted: s.deletedAlertIds };
    }

    async function pull() {
      const rows = await loadAlertRows();
      if (cancelled || rows === null) return;
      const s = useAlertsStore.getState();
      const merged = mergeAlerts(s.alerts, s.deletedAlertIds, rows);
      applying = true;
      s.replaceAlerts(merged.alerts, merged.deleted);
      applying = false;
      synced = snapshot();
      ready = true;
      if (merged.push.length) void upsertAlertRows(merged.push);
    }

    async function push() {
      timer = null;
      if (!ready || cancelled) return;
      const next = snapshot();
      const rows = diffAlerts(synced, next);
      if (rows.length === 0) return;
      if (await upsertAlertRows(rows)) synced = next;
    }

    const unsub = useAlertsStore.subscribe(() => {
      if (applying) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(push, DEBOUNCE_MS);
    });

    const onWake = () => {
      if (document.visibilityState === "visible") void pull();
    };
    void pull();
    const poll = setInterval(onWake, PULL_MS);
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);

    return () => {
      cancelled = true;
      unsub();
      if (timer) {
        clearTimeout(timer);
        void push();
      }
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [user]);
}
