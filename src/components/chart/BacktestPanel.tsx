"use client";

import { useEffect, useState } from "react";
import { useReplayStore } from "@/lib/replay/replay-store";
import { costModel, useBacktestStore, type BacktestSettings } from "@/lib/backtest/backtest-store";
import { openR } from "@/lib/backtest/engine";
import { BT_CONFLUENCES, BT_ERRORS, toJournalTrade } from "@/lib/backtest/journal-payload";
import { JournalError, hasJournalSession, journalPost } from "@/lib/journal/client";
import { cn } from "@/lib/utils";
import { NumberInput } from "@/components/ui/number-input";

const fmt = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const sg = (n: number, d = 2) => (n >= 0 ? "+" : "−") + fmt(Math.abs(n), d);

/**
 * Backtest trading on top of bar replay. Orders are simulated by
 * `src/lib/backtest/engine.ts`; the finished trade is posted to the journal
 * (`source: "backtest"`), which owns all statistics. Nothing here touches an
 * exchange or `/api/trade/*`.
 */
export function BacktestPanel({ symbol, timeframe, strip = false }: { symbol: string; timeframe: string; strip?: boolean }) {
  const picking = useReplayStore((s) => s.picking);
  const loading = useReplayStore((s) => s.loading);
  const cursor = useReplayStore((s) => s.cursorIndex);
  const { position, working, pending, draft, candles, settings, lastError } = useBacktestStore();
  const [more, setMore] = useState(false);

  // Feed each newly revealed candle to the working order / open position.
  useEffect(() => {
    useBacktestStore.getState().onCursor(cursor);
  }, [cursor]);

  // Leaving replay drops an unsettled position instead of inventing a result.
  useEffect(() => () => useBacktestStore.getState().reset(), []);

  if (picking || loading) return null;
  const last = candles[cursor];
  const bt = useBacktestStore.getState();

  let body: React.ReactNode;
  if (pending) {
    body = <Review />;
  } else if (position && last) {
    const r = openR(position, last.close, costModel(settings));
    body = (
      <div className="flex items-center gap-2">
        <b className={position.side === "long" ? "text-tv-green" : "text-tv-red"}>{position.side.toUpperCase()}</b>
        <b className={cn("tabular-nums", r >= 0 ? "text-tv-green" : "text-tv-red")}>{sg(r)} R</b>
        <span className="flex-1" />
        <button onClick={() => bt.closeNow(cursor)} className="rounded border border-tv-border px-2 py-1 font-semibold hover:bg-tv-panel-hover">
          Close
        </button>
      </div>
    );
  } else if (working) {
    body = (
      <div className="flex items-center gap-2">
        <b className={working.side === "long" ? "text-tv-green" : "text-tv-red"}>
          {working.side.toUpperCase()} {working.type}
        </b>
        <span className="tabular-nums text-tv-text-dim">@ {fmt(working.price)}</span>
        <span className="flex-1" />
        <button onClick={() => bt.cancelWorking()} className="rounded border border-tv-border px-2 py-1 hover:bg-tv-panel-hover">
          Cancel
        </button>
      </div>
    );
  } else if (draft) {
    body = (
      <>
        <div className="flex items-center gap-1.5">
          <b className={draft.side === "long" ? "text-tv-green" : "text-tv-red"}>{draft.side.toUpperCase()}</b>
          <span className="text-tv-text-dim">drag entry, SL and TP on the chart</span>
        </div>
        <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
          <button
            onClick={() => bt.placeDraft({ cursor, symbol, timeframe })}
            className="rounded bg-tv-blue/25 py-1.5 font-semibold text-tv-blue hover:bg-tv-blue/35"
          >
            Place
          </button>
          <button onClick={() => bt.cancelDraft()} className="rounded border border-tv-border py-1.5 hover:bg-tv-panel-hover">
            Cancel
          </button>
          <button onClick={() => setMore((v) => !v)} className="rounded border border-tv-border px-2 py-1.5 text-tv-text-dim hover:bg-tv-panel-hover">
            Notes {more ? "▾" : "▸"}
          </button>
        </div>
        {more && (
          <>
            <textarea
              value={draft.reasoning}
              onChange={(e) => bt.updateDraft({ reasoning: e.target.value })}
              placeholder="Why are you entering? (can also be written when saving)"
              rows={2}
              className="w-full resize-none rounded border border-tv-border bg-transparent p-1.5 text-[11px] outline-none focus:border-tv-blue"
            />
            <Pills
              items={BT_CONFLUENCES}
              picked={draft.confluences}
              onToggle={(k) =>
                bt.updateDraft({
                  confluences: draft.confluences.includes(k) ? draft.confluences.filter((x) => x !== k) : [...draft.confluences, k],
                })
              }
            />
          </>
        )}
      </>
    );
  } else {
    body = (
      <div className="grid grid-cols-2 gap-1.5">
        <button
          onClick={() => bt.startDraft("long", cursor)}
          className="rounded bg-tv-green/20 py-1.5 font-semibold text-tv-green hover:bg-tv-green/30"
        >
          Long
        </button>
        <button
          onClick={() => bt.startDraft("short", cursor)}
          className="rounded bg-tv-red/20 py-1.5 font-semibold text-tv-red hover:bg-tv-red/30"
        >
          Short
        </button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "pointer-events-auto space-y-1.5 overflow-y-auto p-1.5 text-[11px] text-tv-text",
        strip
          ? "max-h-[45vh] w-full border-t border-tv-border"
          : "max-h-[60vh] w-64 rounded border border-tv-border bg-tv-panel/95 shadow-lg backdrop-blur",
      )}
    >
      {body}
      {lastError && !pending && <div className="text-tv-red">{lastError}</div>}
      {!pending && !draft && <Settings s={settings} />}
    </div>
  );
}

function Review() {
  const pending = useBacktestStore((s) => s.pending)!;
  const { trade: t, meta } = pending;
  const [errors, setErrors] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [reasoning, setReasoning] = useState(meta.reasoning);
  const [conf, setConf] = useState<string[]>(meta.confluences);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const save = async () => {
    // The journal requires the entry reasoning; on a phone it is far easier
    // to write once the trade is over than while setting it up.
    if (reasoning.trim().length < 10) { setMsg("Write why you entered (at least 10 characters)."); return; }
    if (!hasJournalSession()) { setMsg("Paste your journal token in the Journal tab first."); return; }
    setBusy(true); setMsg(null);
    try {
      await journalPost(
        "/trades",
        toJournalTrade(t, { ...meta, reasoning: reasoning.trim(), confluences: conf, errors, reviewNotes: notes.trim() }),
      );
      useBacktestStore.getState().clearPending();
    } catch (e) {
      setMsg(e instanceof JournalError && e.status === 401 ? "Journal session expired: paste a new token." : "Could not save. Try again; resending is safe.");
    } finally { setBusy(false); }
  };

  return (
    <>
      <div className="flex justify-between">
        <b>{t.side.toUpperCase()} closed by {t.reason.toUpperCase()}</b>
        <b className={t.r >= 0 ? "text-tv-green" : "text-tv-red"}>{sg(t.r)} R</b>
      </div>
      <div className="text-tv-text-dim">
        Net {sg(t.pnl)} USDT · fees {fmt(t.fees)} · gross {sg(t.gross)} · {t.barsHeld} bars
      </div>
      <textarea
        value={reasoning}
        onChange={(e) => setReasoning(e.target.value)}
        placeholder="Why did you enter? (required)"
        rows={2}
        className="w-full resize-none rounded border border-tv-border bg-transparent p-1.5 text-[11px] outline-none focus:border-tv-blue"
      />
      <div className="text-tv-text-dim">Confluences:</div>
      <Pills items={BT_CONFLUENCES} picked={conf} onToggle={(k) => setConf((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))} />
      <div className="text-tv-text-dim">Mistakes (leave empty if none):</div>
      <Pills items={BT_ERRORS} picked={errors} onToggle={(k) => setErrors((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))} />
      <textarea
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Review notes"
        rows={2}
        className="w-full resize-none rounded border border-tv-border bg-transparent p-1.5 text-[11px] outline-none focus:border-tv-blue"
      />
      {msg && <div className="text-tv-red">{msg}</div>}
      <div className="grid grid-cols-2 gap-1.5">
        <button disabled={busy} onClick={save} className="rounded bg-tv-blue/20 py-1 font-semibold text-tv-blue hover:bg-tv-blue/30 disabled:opacity-50">
          {busy ? "Saving…" : "Save to journal"}
        </button>
        <button disabled={busy} onClick={() => useBacktestStore.getState().clearPending()} className="rounded border border-tv-border py-1 hover:bg-tv-panel-hover">
          Discard
        </button>
      </div>
    </>
  );
}

function Settings({ s }: { s: BacktestSettings }) {
  const [open, setOpen] = useState(false);
  const set = useBacktestStore.getState().setSettings;
  const num = (k: keyof BacktestSettings, label: string) => (
    <label className="flex items-center justify-between gap-1">
      <span className="text-tv-text-dim">{label}</span>
      <NumberInput
        bare step="any" min={0} value={s[k]}
        onValueChange={(n) => set({ [k]: Math.max(0, n) })}
        className="w-16 rounded border border-tv-border bg-transparent px-1 py-0.5 text-right tabular-nums outline-none focus:border-tv-blue"
      />
    </label>
  );
  return (
    <div className="border-t border-tv-border pt-1.5">
      <button onClick={() => setOpen((v) => !v)} className="text-tv-text-dim hover:text-tv-text">
        Costs and risk {open ? "▾" : "▸"} · {s.takerPct}% / {s.makerPct}% · slip {s.slippagePct}% · {s.riskUsd} USDT
      </button>
      {open && (
        <div className="mt-1.5 space-y-1">
          {num("takerPct", "Taker fee %")}
          {num("makerPct", "Maker fee % (TP)")}
          {num("slippagePct", "Slippage %")}
          {num("riskUsd", "Risk per trade (USDT)")}
        </div>
      )}
    </div>
  );
}

function Pills({ items, picked, onToggle }: { items: [string, string][]; picked: string[]; onToggle: (k: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map(([k, label]) => (
        <button
          key={k} title={label} onClick={() => onToggle(k)}
          className={cn(
            "rounded border px-1.5 py-0.5 text-left text-[10px] leading-tight",
            picked.includes(k) ? "border-tv-text/60 bg-tv-text/15 text-tv-text" : "border-tv-border text-tv-text-dim hover:text-tv-text",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
