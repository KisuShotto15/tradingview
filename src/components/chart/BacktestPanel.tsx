"use client";

import { useEffect, useState } from "react";
import { useReplayStore } from "@/lib/replay/replay-store";
import { costModel, useBacktestStore, type BacktestSettings } from "@/lib/backtest/backtest-store";
import { openR } from "@/lib/backtest/engine";
import { BT_CONFLUENCES, BT_ERRORS, toJournalTrade } from "@/lib/backtest/journal-payload";
import { ENTRY_FIELDS, REVIEW_FIELDS, buildNotes, type NoteField } from "@/lib/backtest/notes-template";
import { JournalError, journalPost, journalToken } from "@/lib/journal/client";
import { cn } from "@/lib/utils";

const fmt = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const sg = (n: number, d = 2) => (n >= 0 ? "+" : "−") + fmt(Math.abs(n), d);

/**
 * Backtest trading on top of bar replay. Orders are simulated by
 * `src/lib/backtest/engine.ts`; the finished trade is posted to the journal
 * (`source: "backtest"`), which owns all statistics. Nothing here touches an
 * exchange or `/api/trade/*`.
 */
export function BacktestPanel({ symbol, timeframe }: { symbol: string; timeframe: string }) {
  const picking = useReplayStore((s) => s.picking);
  const cursor = useReplayStore((s) => s.cursorIndex);
  const { position, pending, candles, settings } = useBacktestStore();
  const [collapsed, setCollapsed] = useState(false);

  // Feed each newly revealed candle to the open position.
  useEffect(() => {
    useBacktestStore.getState().onCursor(cursor);
  }, [cursor]);

  // Leaving replay drops an unsettled position instead of inventing a result.
  useEffect(() => () => useBacktestStore.getState().reset(), []);

  if (picking) return null;
  const last = candles[cursor];

  return (
    <div className="pointer-events-auto w-72 rounded border border-tv-border bg-tv-panel/95 text-[11px] text-tv-text shadow-lg backdrop-blur">
      <button
        className="flex w-full items-center justify-between px-2 py-1.5 font-semibold"
        onClick={() => setCollapsed((v) => !v)}
      >
        <span>Backtest</span>
        <span className="text-tv-text-dim">{collapsed ? "▸" : "▾"}</span>
      </button>
      {!collapsed && (
        <div className="space-y-2 border-t border-tv-border p-2">
          {pending ? (
            <Review />
          ) : position && last ? (
            <OpenPosition cursor={cursor} price={last.close} />
          ) : (
            <Entry cursor={cursor} symbol={symbol} timeframe={timeframe} price={last?.close} />
          )}
          <Settings s={settings} />
        </div>
      )}
    </div>
  );
}

function Entry({ cursor, symbol, timeframe, price }: { cursor: number; symbol: string; timeframe: string; price?: number }) {
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [reasoning, setReasoning] = useState<string[]>(["", "", ""]);
  const [conf, setConf] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const go = (side: "long" | "short") => {
    const e = useBacktestStore.getState().open({
      side,
      sl: parseFloat(sl),
      tp: tp ? parseFloat(tp) : null,
      reasoning: buildNotes(ENTRY_FIELDS, reasoning),
      confluences: conf,
      cursor,
      symbol,
      timeframe,
    });
    setErr(e);
    if (!e) { setSl(""); setTp(""); setReasoning(["", "", ""]); setConf([]); }
  };

  return (
    <>
      <div className="text-tv-text-dim">Entry at the close of the last candle{price ? `: ${fmt(price)}` : ""}</div>
      <div className="grid grid-cols-2 gap-1.5">
        <Field label="Stop-loss" value={sl} onChange={setSl} />
        <Field label="Take-profit (optional)" value={tp} onChange={setTp} />
      </div>
      <div className="text-tv-text-dim">Why are you entering? (required)</div>
      <NoteFields fields={ENTRY_FIELDS} values={reasoning} onChange={setReasoning} />
      <Pills items={BT_CONFLUENCES} picked={conf} onToggle={(k) => setConf((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))} />
      {err && <div className="text-tv-red">{err}</div>}
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => go("long")} className="rounded bg-tv-green/20 py-1 font-semibold text-tv-green hover:bg-tv-green/30">Long</button>
        <button onClick={() => go("short")} className="rounded bg-tv-red/20 py-1 font-semibold text-tv-red hover:bg-tv-red/30">Short</button>
      </div>
    </>
  );
}

// Fixed label on the left, the answer on the right: the journal's notes template.
function NoteFields({ fields, values, onChange }: { fields: NoteField[]; values: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid grid-cols-[auto_1fr] items-start gap-x-2 gap-y-1">
      {fields.map((f, i) => (
        <label key={f.key} className="contents">
          <span className="pt-1.5 text-tv-text-dim">{f.label}</span>
          <textarea
            value={values[i] ?? ""}
            onChange={(e) => onChange(values.map((v, j) => (j === i ? e.target.value : v)))}
            rows={1}
            className="w-full resize-y rounded border border-tv-border bg-transparent p-1.5 text-[11px] outline-none focus:border-tv-blue [field-sizing:content]"
          />
        </label>
      ))}
    </div>
  );
}

function OpenPosition({ cursor, price }: { cursor: number; price: number }) {
  const position = useBacktestStore((s) => s.position)!;
  const settings = useBacktestStore((s) => s.settings);
  const r = openR(position, price, costModel(settings));
  return (
    <>
      <div className="flex justify-between">
        <b className={position.side === "long" ? "text-tv-green" : "text-tv-red"}>{position.side.toUpperCase()}</b>
        <b className={r >= 0 ? "text-tv-green" : "text-tv-red"}>{sg(r)} R</b>
      </div>
      <div className="grid grid-cols-3 gap-1 text-tv-text-dim">
        <span>Entry {fmt(position.entry)}</span>
        <span>SL {fmt(position.sl)}</span>
        <span>TP {position.tp ? fmt(position.tp) : "—"}</span>
      </div>
      <div className="text-tv-text-dim">Risk {fmt(position.riskUsd)} USDT · size {fmt(position.size, 4)}</div>
      <button
        onClick={() => useBacktestStore.getState().closeNow(cursor)}
        className="w-full rounded border border-tv-border py-1 font-semibold hover:bg-tv-panel-hover"
      >
        Close at market
      </button>
    </>
  );
}

function Review() {
  const pending = useBacktestStore((s) => s.pending)!;
  const { trade: t, meta } = pending;
  const [errors, setErrors] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>(["", "", ""]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const save = async () => {
    if (!journalToken()) { setMsg("Paste your journal token in the Journal tab first."); return; }
    setBusy(true); setMsg(null);
    try {
      await journalPost("/trades", toJournalTrade(t, { ...meta, errors, reviewNotes: buildNotes(REVIEW_FIELDS, notes) }));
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
      <div className="text-tv-text-dim">Mark the mistakes you made (leave empty if none):</div>
      <Pills items={BT_ERRORS} picked={errors} onToggle={(k) => setErrors((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))} />
      <NoteFields fields={REVIEW_FIELDS} values={notes} onChange={setNotes} />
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
      <input
        type="number" step="any" min="0" value={s[k]}
        onChange={(e) => set({ [k]: Math.max(0, parseFloat(e.target.value) || 0) })}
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

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="text-tv-text-dim">{label}</span>
      <input
        inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 w-full rounded border border-tv-border bg-transparent px-1.5 py-1 tabular-nums outline-none focus:border-tv-blue"
      />
    </label>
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
            picked.includes(k) ? "border-tv-blue bg-tv-blue/20 text-tv-blue" : "border-tv-border text-tv-text-dim hover:text-tv-text",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
