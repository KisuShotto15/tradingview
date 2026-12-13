"use client";

import { useState } from "react";
import { BookCheck, X } from "lucide-react";
import { useTradingStore } from "@/lib/store/trading-store";
import { useChartStore } from "@/lib/store/chart-store";
import { journalBase } from "@/lib/journal/client";
import { exchangeLabel } from "@/lib/exchanges/venue";
import { cn } from "@/lib/utils";
import type { Exchange } from "@/lib/binance/trading-types";

/**
 * Pasting the journal's token is the whole of "connecting": the exchange keys
 * live in the journal's vault, never on this device. Shared by the order
 * panel's dialog and the Journal tab.
 */
export function JournalTokenForm({ rejected }: { rejected?: boolean }) {
  const connect = useTradingStore((s) => s.connect);
  const symbol = useChartStore((s) => s.symbol);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!draft.trim()) return;
    setBusy(true);
    const r = await connect(draft, symbol);
    setBusy(false);
    if (r.ok) setDraft("");
    else setError(r.error ?? "Could not connect");
  }

  return (
    <div className="flex flex-col gap-3 text-xs">
      <p className="text-tv-text-muted">
        {rejected
          ? "The journal rejected the stored token."
          : "Orders go through your trade journal, which holds the exchange keys, sizes each trade from your risk budget and refuses any that breaks a rule."}
      </p>
      <p className="text-[10px] leading-relaxed text-tv-text-dim">
        Sign in at the journal, then copy <code>tj_jwt</code> from its
        localStorage. This is a different origin, so the session does not
        carry over on its own. Once accepted, the token is kept in a secure
        cookie that page scripts cannot read.
      </p>
      <input
        type="password"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void submit()}
        placeholder="Paste the journal token"
        aria-label="Journal token"
        className="rounded border border-tv-border bg-tv-bg px-2 py-1.5 text-xs text-tv-text outline-none focus:border-tv-blue"
      />
      {error && <p className="text-[11px] text-tv-red">{error}</p>}
      <button
        disabled={!draft.trim() || busy}
        onClick={() => void submit()}
        className="rounded bg-tv-blue py-1.5 text-xs font-semibold text-white hover:bg-tv-blue/90 disabled:opacity-50"
      >
        {busy ? "Connecting…" : "Connect journal"}
      </button>
      <p className="truncate text-[10px] text-tv-text-dim">{journalBase()}</p>
    </div>
  );
}

/** The accounts the journal trades, to pick which one the chart sends orders to. */
export function JournalAccountPicker() {
  const status = useTradingStore((s) => s.status);
  const exchange = useTradingStore((s) => s.exchange);
  const setExchange = useTradingStore((s) => s.setExchange);
  const accounts = (status?.accounts ?? []).filter((a) => a.exchange === "binance" || a.exchange === "bitget");
  if (!accounts.length) {
    return <p className="text-xs text-tv-text-muted">The journal has no Binance or Bitget account connected.</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      {accounts.map((a) => (
        <button
          key={a.exchange}
          onClick={() => setExchange(a.exchange as Exchange)}
          className={cn(
            "flex items-center justify-between rounded border px-2.5 py-2 text-left text-xs transition-colors",
            a.exchange === exchange ? "border-tv-text bg-tv-panel-hover" : "border-tv-border hover:bg-tv-panel-hover",
          )}
        >
          <span className="font-semibold text-tv-text">{exchangeLabel(a.exchange as Exchange)}</span>
          <span className="flex items-center gap-1.5 text-[10px] text-tv-text-muted">
            {a.profile === "swing" ? "Swing" : "VWAP"}
            {a.dry_run ? <span className="rounded bg-tv-yellow/20 px-1 text-tv-yellow">DRY RUN</span> : null}
            {a.env && a.env !== "live" ? <span className="rounded bg-tv-yellow/20 px-1 text-tv-yellow">{String(a.env).toUpperCase()}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

export function JournalConnectDialog({ onClose }: { onClose: () => void }) {
  const hasToken = useTradingStore((s) => s.hasToken);
  const isConnected = useTradingStore((s) => s.isConnected);
  const disconnect = useTradingStore((s) => s.disconnect);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-[400px] rounded-lg border border-tv-border bg-tv-panel shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Trade journal"
      >
        <div className="flex items-center justify-between border-b border-tv-border px-4 py-3">
          <div className="flex items-center gap-2">
            <BookCheck className="h-4 w-4 text-tv-text" />
            <span className="text-sm font-semibold text-tv-text">Trade journal</span>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-tv-text-muted hover:text-tv-text">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-4">
          {hasToken && isConnected ? (
            <>
              <div className="space-y-1.5">
                <span className="text-[10px] uppercase tracking-wider text-tv-text-muted">Send orders to</span>
                <JournalAccountPicker />
              </div>
              <div className="flex justify-between">
                <button
                  onClick={disconnect}
                  className="rounded border border-tv-border px-3 py-1.5 text-xs text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
                >
                  Disconnect
                </button>
                <button
                  onClick={onClose}
                  className="rounded bg-tv-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-tv-blue/90"
                >
                  Done
                </button>
              </div>
            </>
          ) : (
            <JournalTokenForm />
          )}
        </div>
      </div>
    </div>
  );
}
