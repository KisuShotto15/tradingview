"use client";

import { useEffect, useState } from "react";
import { BookCheck, RefreshCw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { useTradingStore } from "@/lib/store/trading-store";
import { useChartStore } from "@/lib/store/chart-store";
import { useBookTicker } from "@/lib/binance/use-book-ticker";
import { useSymbolInfo } from "@/lib/trading/symbol-info";
import { useMobileStore } from "@/lib/store/mobile-store";
import { useIsMobile } from "@/hooks/useIsMobile";
import { resolveSource } from "@/lib/symbols/source";
import { rrRatio, ticksBetween } from "@/lib/trading/sizing";
import { isPerp } from "@/lib/binance/rest";
import { exchangeLabel } from "@/lib/exchanges/venue";
import { checklistFor, gatesFor } from "@/lib/journal/exec";
import { cn } from "@/lib/utils";
import type { Position } from "@/lib/binance/trading-types";
import { JournalConnectDialog } from "../JournalConnect";

/** How long the form has to sit still before the gateway is asked for a dry run. */
const PREVIEW_DEBOUNCE_MS = 400;

const fmt = (n: number | null | undefined, d = 2) =>
  typeof n === "number" && isFinite(n) ? n.toFixed(d) : "—";

/**
 * The order ticket. It asks for what the trader decides — side, entry, stop,
 * target, the checklist — and leaves the rest to the trade journal's gateway:
 * the quantity comes from the account's risk budget, the leverage from its
 * rules, and the gateway refuses anything that breaks one. Its dry run
 * (`/exec/preview`) is shown live, so the verdict is visible before sending.
 */
export function OrderPanel() {
  const symbol = useChartStore((s) => s.symbol);
  const hasToken = useTradingStore((s) => s.hasToken);
  const isConnected = useTradingStore((s) => s.isConnected);
  const exchange = useTradingStore((s) => s.exchange);
  const account = useTradingStore((s) => s.account);
  const status = useTradingStore((s) => s.status);
  const form = useTradingStore((s) => s.form);
  const updateForm = useTradingStore((s) => s.updateForm);
  const placeOrder = useTradingStore((s) => s.placeOrder);
  const previewOrder = useTradingStore((s) => s.previewOrder);
  const preview = useTradingStore((s) => s.preview);
  const previewError = useTradingStore((s) => s.previewError);
  const isLoading = useTradingStore((s) => s.isLoading);
  const lastError = useTradingStore((s) => s.lastError);
  const syncAccount = useTradingStore((s) => s.syncAccount);
  const editingPosition = useTradingStore((s) => s.editingPosition);
  const dialogOpen = useTradingStore((s) => s.connectDialogOpen);
  const setDialogOpen = useTradingStore((s) => s.setConnectDialogOpen);
  const [sent, setSent] = useState<string | null>(null);

  // Mounted behind the sidebar's other tabs on desktop: ask for precision and
  // previews only for an exchange symbol, and only while on screen.
  const isMobile = useIsMobile();
  const sidebarTab = useChartStore((s) => s.rightSidebarTab);
  const mobileTab = useMobileStore((s) => s.tab);
  const onScreen = isMobile ? mobileTab === "trade" : sidebarTab === "trade";
  const srcKind = resolveSource(symbol).kind;
  const exchangeSymbol = srcKind === "binance" || srcKind === "bitget";
  const symInfo = useSymbolInfo(symbol, exchangeSymbol && onScreen);
  const { bid, ask } = useBookTicker(symbol);
  const perp = isPerp(symbol);
  const strategy = account?.profile === "swing" ? "swing" : "vwap";
  const checklist = checklistFor(status, strategy);
  const gates = gatesFor(status, strategy);
  const dp = symInfo.pricePrecision;

  // Spot takes market buys only; keep the form inside what the gateway accepts.
  useEffect(() => {
    if (!perp && (form.type !== "MARKET" || form.side !== "BUY")) updateForm({ type: "MARKET", side: "BUY" });
  }, [perp, form.type, form.side, updateForm]);

  // The gateway's dry run of the order as typed, after the form settles.
  const checklistKey = form.checklist.join("\n");
  useEffect(() => {
    if (!isConnected || !onScreen || !exchangeSymbol) return;
    const t = setTimeout(() => void previewOrder(symbol), PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [isConnected, onScreen, exchangeSymbol, symbol, exchange, form.side, form.type, form.price, form.sl, form.tp, checklistKey, previewOrder]);

  if (!hasToken) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
        <BookCheck className="h-8 w-8 text-tv-text-muted" />
        <p className="text-xs text-tv-text-muted">
          Connect your trade journal to place orders from the chart. It holds the exchange keys and checks every order against your rules.
        </p>
        <button
          onClick={() => setDialogOpen(true)}
          className="rounded bg-tv-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-tv-blue/90"
        >
          Connect journal
        </button>
        {dialogOpen && <JournalConnectDialog onClose={() => setDialogOpen(false)} />}
      </div>
    );
  }

  if (editingPosition) {
    return <PositionEditPanel symbol={editingPosition.symbol} position={editingPosition.position} />;
  }

  const reference = form.type === "MARKET" ? (form.side === "BUY" ? ask : bid) : parseFloat(form.price) || null;
  const sl = parseFloat(form.sl) || null;
  const tp = parseFloat(form.tp) || null;
  const rr = rrRatio(reference ?? 0, sl, tp);
  const plan = preview?.plan;
  const errors = preview && !preview.ok ? preview.errors ?? [] : [];
  const ready = !!sl && !!tp && (form.type === "MARKET" || !!parseFloat(form.price));
  const blocks = gates?.blocks ?? [];

  async function submit() {
    setSent(null);
    const r = await placeOrder(symbol);
    if (r.ok) {
      setSent(r.simulated ? "Simulated: the account is in dry run." : "Order sent.");
      updateForm({ checklist: [], notes: "" });
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden text-tv-text">
      <div className="flex items-center justify-between border-b border-tv-border bg-tv-panel px-3 py-2">
        <div className="flex items-center gap-2 text-[11px] font-semibold">
          <span>{symbol}</span>
          <span className="text-tv-text-muted">{exchangeLabel(exchange)} · {strategy === "swing" ? "Swing" : "VWAP"}</span>
          {account?.dry_run ? (
            <span className="rounded bg-tv-yellow/20 px-1 py-0.5 text-[9px] font-bold text-tv-yellow">DRY RUN</span>
          ) : null}
          <span className={cn("h-1.5 w-1.5 rounded-full", isConnected ? "bg-tv-green" : "bg-tv-red")} />
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => void syncAccount(symbol, true)}
            title="Refresh account"
            className="rounded p-1 text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setDialogOpen(true)}
            title="Trade journal"
            className="rounded p-1 text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
          >
            <BookCheck className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {gates && (
        <div
          className={cn(
            "flex items-start gap-2 border-b px-3 py-2 text-[11px]",
            gates.ok ? "border-tv-green/30 bg-tv-green/10" : "border-tv-red/40 bg-tv-red/10",
          )}
        >
          {gates.ok ? (
            <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-tv-green" />
          ) : (
            <ShieldAlert className="mt-px h-3.5 w-3.5 shrink-0 text-tv-red" />
          )}
          <div className="min-w-0">
            <p className={cn("font-semibold", gates.ok ? "text-tv-green" : "text-tv-red")}>
              {gates.ok ? "You can trade" : "Trading blocked"}
            </p>
            {gates.ok ? (
              <p className="text-tv-text-muted">
                Risk on the next trade: {fmt(gates.risk_pct)}% · {fmt(gates.risk_usd)} USDT
              </p>
            ) : (
              blocks.slice(0, 3).map((b, i) => (
                <p key={i} className="text-tv-text-muted">{b.msg ?? b.code}</p>
              ))
            )}
          </div>
        </div>
      )}

      {!isConnected && lastError && (
        <div className="border-b border-tv-border px-3 py-2 text-[11px] text-tv-red">{lastError}</div>
      )}

      <div className="grid grid-cols-2 gap-px border-b border-tv-border bg-tv-border">
        {(["SELL", "BUY"] as const).map((side) => (
          <button
            key={side}
            disabled={!perp && side === "SELL"}
            onClick={() => updateForm({ side })}
            className={cn(
              "flex flex-col gap-0.5 px-3 py-2 transition-colors disabled:opacity-40",
              side === "SELL" ? "items-start text-left" : "items-end text-right",
              form.side === side
                ? side === "BUY" ? "bg-tv-blue/20" : "bg-tv-red/20"
                : "bg-tv-panel hover:bg-tv-panel-hover",
            )}
          >
            <span className={cn("text-[9px] uppercase tracking-wider", side === "BUY" ? "text-tv-blue" : "text-tv-red")}>
              {side === "BUY" ? "Buy / Long" : "Sell / Short"}
            </span>
            <span className={cn("font-mono text-sm font-semibold tabular-nums", side === "BUY" ? "text-tv-blue" : "text-tv-red")}>
              {fmt(side === "BUY" ? ask : bid, dp)}
            </span>
          </button>
        ))}
      </div>

      <div className="flex border-b border-tv-border bg-tv-panel">
        {(["MARKET", "LIMIT"] as const).map((t) => (
          <button
            key={t}
            disabled={!perp && t === "LIMIT"}
            onClick={() => updateForm({ type: t })}
            className={cn(
              "flex-1 border-b-2 px-2 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-40",
              form.type === t ? "border-tv-text text-tv-text" : "border-transparent text-tv-text-muted hover:text-tv-text",
            )}
          >
            {t === "MARKET" ? "Market" : "Limit"}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-2.5">
        {!perp && (
          <p className="text-[10px] text-tv-text-muted">Spot takes market buys only; the stop is placed once it fills.</p>
        )}
        {form.type === "LIMIT" && (
          <PriceField
            label="Entry price"
            value={form.price}
            placeholder={fmt(form.side === "BUY" ? bid : ask, dp)}
            onChange={(v) => updateForm({ price: v })}
            onUseQuote={() => {
              const q = form.side === "BUY" ? bid : ask;
              if (q) updateForm({ price: q.toFixed(dp) });
            }}
          />
        )}
        <PriceField
          label="Stop loss"
          value={form.sl}
          placeholder="Required"
          hint={sl && reference ? `${Math.abs(ticksBetween(reference, sl, symInfo.tickSize))} ticks` : undefined}
          onChange={(v) => updateForm({ sl: v, slEnabled: true })}
        />
        <PriceField
          label="Take profit"
          value={form.tp}
          placeholder="Required"
          hint={tp && reference ? `${Math.abs(ticksBetween(reference, tp, symInfo.tickSize))} ticks` : undefined}
          onChange={(v) => updateForm({ tp: v, tpEnabled: true })}
        />
        {rr > 0 && (
          <div className="flex justify-between text-[11px]">
            <span className="text-tv-text-muted">Risk / reward</span>
            <span className="font-mono tabular-nums">1 : {rr.toFixed(2)}</span>
          </div>
        )}

        {checklist.length > 0 && (
          <div className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-tv-text-muted">Checklist</span>
            {checklist.map((item) => {
              const on = form.checklist.includes(item);
              return (
                <label key={item} className="flex cursor-pointer items-start gap-2 text-[11px]">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      updateForm({
                        checklist: on ? form.checklist.filter((c) => c !== item) : [...form.checklist, item],
                      })
                    }
                    className="mt-0.5 accent-current"
                  />
                  <span className={on ? "text-tv-text" : "text-tv-text-muted"}>{item}</span>
                </label>
              );
            })}
          </div>
        )}

        <div className="space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-tv-text-muted">Why this trade</span>
          <textarea
            value={form.notes}
            onChange={(e) => updateForm({ notes: e.target.value })}
            rows={2}
            placeholder="Saved with the trade in the journal"
            className="w-full resize-none rounded border border-tv-border bg-tv-bg px-2 py-1.5 text-xs text-tv-text outline-none focus:border-tv-blue"
          />
        </div>

        {plan && plan.qty ? (
          <div className="space-y-1 rounded border border-tv-border p-2 text-[11px]" data-testid="order-preview">
            <Row label="Quantity" value={`${plan.qty}`} />
            <Row label="Value" value={`${fmt(plan.notional)} USDT`} />
            {perp && <Row label="Leverage" value={plan.leverage ? `${plan.leverage}x` : "—"} />}
            <Row label="Risk" value={`${fmt(plan.risk_usd)} USDT · ${fmt(plan.risk_pct)}%`} />
            <Row label="If the stop is hit" value={`-${fmt(plan.loss_if_stop)} USDT`} tone="red" />
            <Row label="If the target is hit" value={`+${fmt(plan.gain_if_tp)} USDT`} tone="green" />
            {plan.capped_by_margin && <p className="text-tv-yellow">Size capped by the margin available.</p>}
          </div>
        ) : null}

        {errors.length > 0 && (
          <ul className="space-y-0.5 rounded border border-tv-red/40 bg-tv-red/10 px-2 py-1.5 text-[11px] text-tv-red" data-testid="order-errors">
            {errors.map((e, i) => <li key={i}>{e}</li>)}
          </ul>
        )}
        {previewError && <p className="text-[11px] text-tv-red">{previewError}</p>}
        {isConnected && lastError && !errors.length && (
          <p className="text-[11px] text-tv-red">{lastError}</p>
        )}
        {sent && <p className="text-[11px] text-tv-green">{sent}</p>}
      </div>

      <button
        onClick={() => void submit()}
        disabled={isLoading || !ready || !isConnected || errors.length > 0}
        className={cn(
          "flex flex-col items-center justify-center gap-0.5 border-t border-tv-border px-3 py-3 text-sm font-semibold text-white transition-colors disabled:opacity-50",
          form.side === "BUY" ? "bg-tv-blue hover:bg-tv-blue/90" : "bg-tv-red hover:bg-tv-red/90",
        )}
      >
        <span>{isLoading ? "Sending…" : form.side === "BUY" ? "Buy" : "Sell"}</span>
        <span className="text-[10px] font-normal opacity-90">
          {symbol.replace(/\.P$/, "")} {form.type === "LIMIT" ? `@ ${form.price || "—"} limit` : "market"} · via journal
        </span>
      </button>

      {dialogOpen && <JournalConnectDialog onClose={() => setDialogOpen(false)} />}
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "red" | "green" }) {
  return (
    <div className="flex justify-between">
      <span className="text-tv-text-muted">{label}</span>
      <span className={cn("font-mono tabular-nums", tone === "red" && "text-tv-red", tone === "green" && "text-tv-green")}>
        {value}
      </span>
    </div>
  );
}

function PriceField({
  label, value, placeholder, hint, onChange, onUseQuote,
}: {
  label: string;
  value: string;
  placeholder: string;
  hint?: string;
  onChange: (v: string) => void;
  onUseQuote?: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wider text-tv-text-muted">{label}</span>
        {hint && <span className="text-[10px] text-tv-text-muted">{hint}</span>}
      </div>
      <div className="flex items-center gap-1">
        <input
          type="number"
          step="any"
          value={value}
          aria-label={label}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded border border-tv-border bg-tv-bg px-2 py-1.5 font-mono text-xs text-tv-text tabular-nums outline-none focus:border-tv-blue"
        />
        {onUseQuote && (
          <button
            onClick={onUseQuote}
            title="Use bid/ask"
            className="rounded p-1.5 text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Typed stop/target editor for an open position, shown in place of the ticket
 * (right-click on its line → "Modify order…"). The gateway moves a stop only
 * toward less risk and never removes it; a target can move or go.
 */
function PositionEditPanel({ symbol, position }: { symbol: string; position: Position }) {
  const closePositionEdit = useTradingStore((s) => s.closePositionEdit);
  const setPositionTpSl = useTradingStore((s) => s.setPositionTpSl);
  const symInfo = useSymbolInfo(symbol);
  const isLong = position.positionAmt > 0;
  const qty = Math.abs(position.positionAmt);

  const [tp, setTp] = useState(position.takeProfit ? String(position.takeProfit) : "");
  const [sl, setSl] = useState(position.stopLoss ? String(position.stopLoss) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tpNum = parseFloat(tp);
  const slNum = parseFloat(sl);

  async function confirm() {
    setSaving(true);
    setError(null);
    const args: { tp?: number | null; sl?: number } = {};
    const tpVal = tp.trim() === "" ? null : tpNum;
    if (tpVal !== (position.takeProfit ?? null) && (tpVal === null || isFinite(tpVal))) args.tp = tpVal;
    if (isFinite(slNum) && slNum !== position.stopLoss) args.sl = slNum;
    const r = Object.keys(args).length ? await setPositionTpSl(symbol, position, args) : { ok: true };
    setSaving(false);
    if (r.ok) closePositionEdit();
    else setError(r.error ?? "Refused");
  }

  return (
    <div className="flex h-full flex-col overflow-hidden text-tv-text">
      <div className="flex items-center justify-between border-b border-tv-border bg-tv-panel px-3 py-2">
        <span className="text-[11px] font-semibold">{position.symbol}.P</span>
        <button
          onClick={closePositionEdit}
          className="rounded p-1 text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-3 py-2.5">
        <div className={cn("text-xs font-semibold", isLong ? "text-tv-blue" : "text-tv-red")}>
          {isLong ? "Long" : "Short"} {qty} @ {position.entryPrice.toFixed(symInfo.pricePrecision)}
        </div>
        <PriceField
          label="Take profit"
          value={tp}
          placeholder="None"
          hint={tp && isFinite(tpNum) ? `${Math.abs(ticksBetween(position.entryPrice, tpNum, symInfo.tickSize))} ticks` : undefined}
          onChange={setTp}
        />
        <PriceField
          label="Stop loss"
          value={sl}
          placeholder={position.entryPrice.toFixed(symInfo.pricePrecision)}
          hint={sl && isFinite(slNum) ? `${Math.abs(ticksBetween(position.entryPrice, slNum, symInfo.tickSize))} ticks` : undefined}
          onChange={setSl}
        />
        <p className="text-[10px] text-tv-text-muted">The stop moves only toward less risk and cannot be removed.</p>
        {error && <p className="text-[11px] text-tv-red">{error}</p>}
      </div>

      <div className="flex gap-2 border-t border-tv-border p-3">
        <button
          onClick={closePositionEdit}
          className="flex-1 rounded border border-tv-border py-2 text-xs font-semibold text-tv-text hover:bg-tv-panel-hover"
        >
          Discard
        </button>
        <button
          onClick={() => void confirm()}
          disabled={saving}
          className="flex-1 rounded bg-tv-blue py-2 text-xs font-semibold text-white hover:bg-tv-blue/90 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Confirm"}
        </button>
      </div>
    </div>
  );
}
