"use client";

import { reportError } from "@/lib/monitoring/report";
import { Component, useState, type ReactNode } from "react";
import { Check, RefreshCw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { formatPrice } from "@/lib/format";
import type { JournalStatus } from "@/lib/journal/client";
import { useTradingStore } from "@/lib/store/trading-store";
import { useChartStore } from "@/lib/store/chart-store";
import { JournalTokenForm } from "@/components/trading/JournalConnect";
import { blockReasons, normalizeGates } from "@/lib/journal/gates";
import { execAccountMode, type ExecAccount } from "@/lib/journal/exec";
import { exchangeLabel } from "@/lib/exchanges/venue";
import type { Exchange } from "@/lib/binance/trading-types";

/**
 * The trade journal's guardian: the verdict its gateway reached, the day's
 * numbers and the positions it watches. Orders themselves are placed from the
 * order panel, through the same gateway — see CLAUDE.md, "Trade journal
 * integration".
 */
export function JournalPanel() {
  return (
    <PanelBoundary>
      <JournalPanelBody />
    </PanelBoundary>
  );
}

/**
 * The status payload comes from another repo's Worker and has changed shape
 * under this panel before (`equity` became an object and the whole app went to
 * the error page). Whatever it sends next, a render failure stays in here.
 */
class PanelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    reportError(error, "JournalPanel");
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex flex-col gap-2 p-4 text-xs text-tv-text-muted">
        <p>The journal sent data this panel could not read.</p>
        <button
          onClick={() => this.setState({ failed: false })}
          className="self-start text-tv-text underline"
        >
          Try again
        </button>
      </div>
    );
  }
}

function JournalPanelBody() {
  // One poll for the whole app: the trading sync reads `/exec/status` for the
  // chart's orders and positions, and this panel renders the same snapshot.
  const hasToken = useTradingStore((s) => s.hasToken);
  const status = useTradingStore((s) => s.status) as JournalStatus | null;
  const error = useTradingStore((s) => (s.isConnected ? null : s.lastError));
  const syncAccount = useTradingStore((s) => s.syncAccount);
  const disconnect = useTradingStore((s) => s.disconnect);
  const symbol = useChartStore((s) => s.symbol);
  const [loading, setLoading] = useState(false);
  function refresh() {
    setLoading(true);
    void syncAccount(symbol, true).finally(() => setLoading(false));
  }

  if (!hasToken) {
    return (
      <div className="flex h-full flex-col p-4">
        <JournalTokenForm />
      </div>
    );
  }

  const gates = normalizeGates(status);
  const reasons = blockReasons(status);
  const blocked = reasons.length > 0;
  const positions = Array.isArray(status?.positions) ? status.positions : [];
  const equity =
    typeof status?.equity === "object" && status.equity !== null
      ? (status.equity.total ?? status.equity.now)
      : status?.equity;

  return (
    <ScrollArea className="h-full min-w-0">
      <div className="flex flex-col gap-3 p-3 text-xs">
        {/* Verdict */}
        {status && (
          <div
            className={cn(
              "flex items-start gap-2 rounded border p-2.5",
              blocked
                ? "border-tv-red/40 bg-tv-red/10"
                : "border-tv-green/30 bg-tv-green/10",
            )}
          >
            {blocked ? (
              <ShieldAlert className="mt-px h-4 w-4 shrink-0 text-tv-red" />
            ) : (
              <ShieldCheck className="mt-px h-4 w-4 shrink-0 text-tv-green" />
            )}
            <div className="min-w-0">
              <p
                className={cn(
                  "font-semibold",
                  blocked ? "text-tv-red" : "text-tv-green",
                )}
              >
                {blocked ? "Trading blocked" : "Trading allowed"}
              </p>
              {reasons.map((r) => (
                <p key={r} className="mt-0.5 text-[11px] text-tv-text-muted">
                  {r}
                </p>
              ))}
            </div>
          </div>
        )}

        {error && (
          <p className="rounded border border-tv-border bg-tv-panel px-2 py-1.5 text-[11px] text-tv-text-muted">
            {error}
          </p>
        )}

        {/* Today */}
        {status?.today && (
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Equity" value={num(equity)} />
            <Stat
              label="P&L today"
              value={num(status.today.pnl)}
              tone={
                typeof status.today.pnl !== "number"
                  ? undefined
                  : status.today.pnl >= 0
                    ? "up"
                    : "down"
              }
            />
            <Stat label="Trades today" value={int(status.today.trades)} />
            <Stat label="Consec. losses" value={int(status.today.consec_losses)} />
          </div>
        )}

        <GuardianMode
          accounts={status?.accounts}
          onChanged={() => syncAccount(symbol, true)}
        />

        {/* Rule verdicts */}
        {gates.length > 0 && (
          <Section title="Rules">
            {gates.map((g) => (
              <div key={g.key} className="flex items-start gap-2 py-1">
                {g.ok ? (
                  <Check className="mt-px h-3 w-3 shrink-0 text-tv-green" />
                ) : (
                  <X className="mt-px h-3 w-3 shrink-0 text-tv-red" />
                )}
                <div className="min-w-0">
                  <span className={g.ok ? "text-tv-text-muted" : "text-tv-text"}>
                    {g.label}
                  </span>
                  {g.reason && (
                    <span className="block text-[10px] text-tv-text-dim">
                      {g.reason}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </Section>
        )}

        {/* Positions as the journal sees them */}
        <Section title={`Positions (${positions.length})`}>
          {positions.length === 0 ? (
            <p className="py-1 text-[11px] text-tv-text-dim">No open positions.</p>
          ) : (
            positions.map((p, i) => (
              <div
                key={`${p.exchange}-${p.symbol}-${p.side}-${i}`}
                className="flex items-center justify-between gap-2 py-1"
              >
                <span className="min-w-0 truncate">
                  <span
                    className={cn(
                      "font-semibold",
                      p.side === "long" ? "text-tv-blue" : "text-tv-red",
                    )}
                  >
                    {p.side === "long" ? "L" : "S"}
                  </span>{" "}
                  <span className="text-tv-text">{p.symbol}</span>{" "}
                  {typeof p.entry === "number" && (
                    <span className="text-tv-text-dim">@ {formatPrice(p.entry)}</span>
                  )}
                </span>
                {typeof p.pnl === "number" && (
                  <span
                    className={cn(
                      "shrink-0 tabular-nums",
                      p.pnl >= 0 ? "text-tv-green" : "text-tv-red",
                    )}
                  >
                    {p.pnl >= 0 ? "+" : "−"}
                    {Math.abs(p.pnl).toFixed(2)}
                  </span>
                )}
              </div>
            ))
          )}
        </Section>

        {/* Guardian heartbeat — a stale one means the cron stopped running. */}
        <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-tv-text-dim">
          <span className="truncate">
            {status?.guardian_error
              ? `Guardian error: ${String(status.guardian_error)}`
              : typeof status?.guardian_at === "number"
                ? `Guardian ran ${ago(status.guardian_at)}`
                : "Guardian has not reported"}
          </span>
          <button
            onClick={refresh}
            title="Refresh now"
            className="shrink-0 rounded p-1 text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text"
          >
            <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
          </button>
        </div>

        <button
          onClick={disconnect}
          className="self-start text-[10px] text-tv-text-dim underline hover:text-tv-text"
        >
          Disconnect journal
        </button>
      </div>
    </ScrollArea>
  );
}

/**
 * Real / simulation switch for each account the strategy trades (profile
 * "vwap"), the same one the journal's terminal has. In simulation the gateway
 * logs orders without sending them and the guardian only warns; in real it
 * sends orders and may close or trim positions that break the rules.
 */
function GuardianMode({
  accounts,
  onChanged,
}: {
  accounts: unknown;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = (Array.isArray(accounts) ? (accounts as ExecAccount[]) : []).filter(
    (a) => a && typeof a.exchange === "string" && a.profile === "vwap",
  );
  if (list.length === 0) return null;

  async function toggle(a: ExecAccount) {
    const goLive = !!a.dry_run;
    if (
      goLive &&
      !window.confirm(
        `Switch ${label(a.exchange)} to REAL? The journal will send real orders, and the guardian may close or trim positions that break the rules.`,
      )
    )
      return;
    setBusy(a.exchange);
    setError(null);
    try {
      await execAccountMode({ exchange: a.exchange, dry_run: !goLive });
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the mode");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Section title="Guardian mode">
      {list.map((a) => {
        const sim = !!a.dry_run;
        return (
          <div key={a.exchange} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0 truncate">
              <span className="text-tv-text">{label(a.exchange)}</span>{" "}
              <span
                className={cn(
                  "ml-1 rounded px-1.5 py-px text-[10px] font-semibold",
                  sim ? "bg-tv-panel-hover text-tv-text-muted" : "bg-tv-red/15 text-tv-red",
                )}
              >
                {sim ? "SIMULATION" : "REAL"}
              </span>
            </span>
            <button
              onClick={() => void toggle(a)}
              disabled={busy !== null}
              className={cn(
                "shrink-0 rounded border px-2 py-1 text-[11px] transition-colors disabled:opacity-50",
                sim
                  ? "border-tv-red/50 text-tv-red hover:bg-tv-red/10"
                  : "border-tv-border text-tv-text-muted hover:bg-tv-panel-hover hover:text-tv-text",
              )}
            >
              {busy === a.exchange ? "…" : sim ? "Go real" : "Back to simulation"}
            </button>
          </div>
        );
      })}
      {error && <p className="py-1 text-[10px] text-tv-red">{error}</p>}
    </Section>
  );
}

function label(exchange: string): string {
  return exchange === "binance" || exchange === "bybit" || exchange === "bitget"
    ? exchangeLabel(exchange as Exchange)
    : exchange;
}

// Typed loosely on purpose: the gateway's payload is another repo's, and a
// field that changes shape must render as "—", not take the page down.
function num(v: unknown): string {
  return typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "—";
}

function int(v: unknown): string {
  return typeof v === "number" && Number.isFinite(v) ? String(v) : "—";
}

/** Epoch seconds → "3 min ago". */
function ago(epochSec: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - epochSec));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)}h ago`;
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "up" | "down";
}) {
  return (
    <div className="rounded border border-tv-border bg-tv-panel px-2 py-1.5">
      <div className="text-[10px] uppercase tracking-wider text-tv-text-dim">
        {label}
      </div>
      <div
        className={cn(
          "tabular-nums",
          tone === "up" && "text-tv-green",
          tone === "down" && "text-tv-red",
          !tone && "text-tv-text",
        )}
      >
        {value}
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <span className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
        {title}
      </span>
      <div className="divide-y divide-tv-border/60">{children}</div>
    </div>
  );
}
