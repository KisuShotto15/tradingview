"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AlertCondition = "crossing" | "crossing-up" | "crossing-down";
export type AlertTrigger = "once" | "every";
/** What the alert watches. Legacy alerts have no `source` → treated as "price". */
export type AlertSource = "price" | "rsi" | "macd";

export interface PriceAlert {
  id: string;
  symbol: string;
  /** Defaults to "price" when absent (back-compat with persisted alerts). */
  source?: AlertSource;
  condition: AlertCondition;
  /** Price level, or RSI level. Ignored for MACD (line-crosses-signal). */
  value: number;
  trigger: AlertTrigger;
  expiresAt: number | null;
  message: string;
  sound: boolean;
  toast: boolean;
  enabled: boolean;
  createdAt: number;
  lastTriggeredAt?: number;
  /** Last local or remote change; the newer copy wins when devices merge. */
  updatedAt?: number;
  /**
   * RSI / MACD alerts: the timeframe and periods the chart had when the alert
   * was made. The in-app monitor reads whatever chart is open; the server
   * watcher has no chart, so it needs these to compute the same study.
   */
  timeframe?: string;
  params?: { rsi?: number; macdFast?: number; macdSlow?: number; macdSignal?: number };
}

interface AlertsState {
  alerts: PriceAlert[];
  /**
   * id → deletion time. Kept so a delete reaches the cloud and other devices
   * instead of being brought back by a copy that still has the alert.
   */
  deletedAlertIds: Record<string, number>;
  /** Replace the whole set (cloud merge). Not a user edit: no timestamps. */
  replaceAlerts: (alerts: PriceAlert[], deleted: Record<string, number>) => void;
  addAlert: (alert: Omit<PriceAlert, "id" | "createdAt" | "enabled">) => string;
  removeAlert: (id: string) => void;
  updateAlert: (id: string, patch: Partial<PriceAlert>) => void;
  toggleAlert: (id: string) => void;
  disableAlert: (id: string) => void;
}

function genId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export const useAlertsStore = create<AlertsState>()(
  persist(
    (set) => ({
      alerts: [],
      deletedAlertIds: {},
      replaceAlerts: (alerts, deleted) => set({ alerts, deletedAlertIds: deleted }),
      addAlert: (alert) => {
        const id = genId();
        const now = Date.now();
        set((s) => ({
          alerts: [...s.alerts, { ...alert, id, createdAt: now, updatedAt: now, enabled: true }],
        }));
        return id;
      },
      removeAlert: (id) =>
        set((s) => ({
          alerts: s.alerts.filter((a) => a.id !== id),
          deletedAlertIds: { ...s.deletedAlertIds, [id]: Date.now() },
        })),
      updateAlert: (id, patch) =>
        set((s) => ({
          alerts: s.alerts.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: Date.now() } : a)),
        })),
      toggleAlert: (id) =>
        set((s) => ({
          alerts: s.alerts.map((a) =>
            a.id === id ? { ...a, enabled: !a.enabled, updatedAt: Date.now() } : a,
          ),
        })),
      disableAlert: (id) =>
        set((s) => ({
          alerts: s.alerts.map((a) =>
            a.id === id ? { ...a, enabled: false, updatedAt: Date.now() } : a,
          ),
        })),
    }),
    {
      name: "tv-gratis-alerts",
      version: 2,
      // v2 adds tombstones; v1 had none.
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<AlertsState>;
        return { ...p, alerts: p.alerts ?? [], deletedAlertIds: p.deletedAlertIds ?? {} } as AlertsState;
      },
    }
  )
);
