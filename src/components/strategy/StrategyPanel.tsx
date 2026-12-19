"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import { filteredTrades, sampleTrades, useStrategyStore, type KindFilter, type Sample, type TradeFilter, type TradeOrder } from "@/lib/strategy/strategy-store";
import { findVariant, setupLabel, setupOf, SETUPS, type GroupKey, type StrategyReport, type VariantReport } from "@/lib/strategy/report";
import type { Group, Summary } from "@/lib/strategy/stats";
import type { Trade } from "@/lib/strategy/vwap-reversion";
import { cn } from "@/lib/utils";
import { fmtDate, fmtDateTime, fmtPct, fmtR, fmtTime, REASON_SHORT, rTone } from "./strategy-format";
import { TradeDetail } from "./TradeDetail";

const SAMPLES: { key: Sample; label: string }[] = [
  { key: "all", label: "All" },
  { key: "in", label: "Analysis 70%" },
  { key: "out", label: "Validation 30%" },
];

const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "hour", label: "Hour (NY)" },
  { key: "weekday", label: "Weekday" },
  { key: "side", label: "Direction" },
  { key: "reason", label: "Exit" },
  { key: "depth", label: "Band" },
  { key: "divergence", label: "Divergence" },
  { key: "stopCut", label: "Stop" },
  { key: "year", label: "Year" },
];

const KINDS: { key: KindFilter; label: string }[] = [
  { key: "any", label: "All entries" },
  { key: "reversion", label: "VWAP Reversion" },
  { key: "band_jump", label: "Momentum: band jump" },
  { key: "vwap_break", label: "Momentum: VWAP break" },
  { key: "amd", label: "AMD" },
  { key: "pdn", label: "PDH/PDL Rejection" },
  { key: "pdr", label: "PDH/PDL Sweep" },
  { key: "pdb", label: "PDH/PDL Breakout" },
];
const PAGE = 150;

/**
 * The mechanical VWAP reversion backtest: summary, breakdowns and every
 * trade, each of which opens its day on the chart. Shared by the desktop
 * sidebar tab and the phone sheet; `onShowTrade` lets the sheet close itself
 * so the chart is in view.
 */
export function StrategyPanel({ onShowTrade }: { onShowTrade?: () => void }) {
  const report = useStrategyStore((s) => s.report);
  const loading = useStrategyStore((s) => s.loading);
  const error = useStrategyStore((s) => s.error);
  const load = useStrategyStore((s) => s.load);

  useEffect(() => {
    void load();
  }, [load]);

  if (!report) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-tv-text-muted">
        {loading || !error ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        <span>{error ?? "Loading the backtest…"}</span>
        {error && (
          <button
            onClick={() => {
              useStrategyStore.setState({ error: null });
              void load();
            }}
            className="rounded border border-tv-border px-2 py-1 text-tv-text active:bg-tv-panel-hover"
          >
            Try again
          </button>
        )}
      </div>
    );
  }
  return <ReportView report={report} onShowTrade={onShowTrade} />;
}

function ReportView({ report, onShowTrade }: { report: StrategyReport; onShowTrade?: () => void }) {
  const variantKey = useStrategyStore((s) => s.variantKey);
  const sample = useStrategyStore((s) => s.sample);
  const selectedId = useStrategyStore((s) => s.selectedId);
  const { setVariant, setSample } = useStrategyStore.getState();
  const variant = findVariant(report, variantKey);
  const trades = useMemo(() => sampleTrades(variant.trades, report.cut, sample), [variant, report.cut, sample]);
  // Each setup has its current version and, once it changed, the previous one. Older reports
  // carry no setups: their main rules count as "Combined" and the rest are left out.
  const shown = report.variants.filter((v) => v.setup != null || (v.group ?? "main") === "main");
  const setup = setupOf(variant);
  const setups = SETUPS.filter((x) => shown.some((v) => setupOf(v) === x.key));
  const versions = shown.filter((v) => setupOf(v) === setup);
  const summary = variant.summary[sample];
  const selected = selectedId != null ? variant.trades.find((t) => t.id === selectedId) ?? null : null;

  // The trade's detail opens at the top of the panel; bring it into view.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selectedId != null) scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [selectedId]);

  const show = (t: Trade) => {
    useStrategyStore.getState().show(t);
    onShowTrade?.();
  };

  return (
    <div ref={scroller} className="flex h-full flex-col overflow-y-auto overscroll-contain text-xs">
      <div className="sticky top-0 z-10 space-y-2 border-b border-tv-border bg-tv-bg p-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Setup">
          {setups.map((x) => (
            <button
              key={x.key}
              onClick={() => {
                const v = shown.find((w) => setupOf(w) === x.key && w.version !== "previous") ?? shown.find((w) => setupOf(w) === x.key);
                if (v) setVariant(v.key);
              }}
              aria-pressed={x.key === setup}
              className={cn(
                "shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[11px]",
                x.key === setup ? "border-tv-blue bg-tv-blue/10 text-tv-text" : "border-tv-border text-tv-text-muted active:bg-tv-panel-hover",
              )}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Version">
          {versions.map((v) => {
            const e = v.summary[sample].expR;
            return (
              <button
                key={v.key}
                onClick={() => setVariant(v.key)}
                aria-pressed={v.key === variant.key}
                className={cn(
                  "flex flex-1 basis-auto flex-col items-start whitespace-nowrap rounded border px-2 py-0.5 text-left",
                  v.key === variant.key ? "border-tv-blue bg-tv-blue/10 text-tv-text" : "border-tv-border text-tv-text-muted active:bg-tv-panel-hover",
                )}
              >
                <span className="text-[11px]">{v.label}</span>
                <span className={cn("tabular-nums text-sm font-medium", rTone(e))}>{fmtR(e)}</span>
              </button>
            );
          })}
          {versions.length === 1 && <span className="self-center px-1 text-[10px] text-tv-text-muted">No previous version yet</span>}
        </div>
        {variant.note && <VersionNote note={variant.note} />}
        <Segmented options={SAMPLES} value={sample} onChange={setSample} />
      </div>

      {selected && (
        <Section title={`Trade #${selected.id}`}>
          <TradeDetail
            trade={selected}
            onShow={() => show(selected)}
            riskUsd={report.params.startEquity * report.params.riskPct}
            entryRule={variant.entryRule ?? "confirm2"}
          />
        </Section>
      )}

      <Section title={`Summary · ${sampleLabel(report, sample)}`}>
        <SummaryGrid s={summary} />
        {sample === "all" && <EquityLine variant={variant} cut={report.cut} />}
        {sample === "all" && <AccountLife variant={variant} />}
      </Section>

      <Section title="Rules compared (expectancy per trade)">
        <Compare variants={shown} current={variant.key} onPick={setVariant} />
      </Section>

      <Breakdown variant={variant} />

      <TradeList trades={trades} selectedId={selectedId} onShow={show} />

      <Section title="About this test">
        <About report={report} variant={variant} />
      </Section>
    </div>
  );
}

// The version's description folds to two lines so the trades keep the room; the choice is remembered.
const NOTE_KEY = "bt.noteOpen";
function VersionNote({ note }: { note: string }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(NOTE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(NOTE_KEY, open ? "0" : "1");
    } catch {
      /* no storage: the choice lasts until the page reloads */
    }
  };
  return (
    <div className="text-[10px] leading-snug text-tv-text-muted">
      <p className={cn(!open && "line-clamp-2")}>{note}</p>
      <button onClick={toggle} className="mt-0.5 text-tv-blue">
        {open ? "Show less" : "Show more"}
      </button>
    </div>
  );
}

function sampleLabel(report: StrategyReport, sample: Sample): string {
  const { from, to } = report.data;
  if (sample === "in") return `${fmtDate(from)} – ${fmtDate(report.cut - 86400)}`;
  if (sample === "out") return `${fmtDate(report.cut)} – ${fmtDate(to)}`;
  return `${fmtDate(from)} – ${fmtDate(to)}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-tv-border">
      <h3 className="bg-tv-panel/60 px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
        {title}
      </h3>
      <div className="p-2">{children}</div>
    </section>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "rounded px-2 py-1 text-[11px] [@media(pointer:coarse)]:py-1.5",
            value === o.key ? "bg-tv-blue text-white" : "bg-tv-panel text-tv-text-muted active:bg-tv-panel-hover",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="rounded bg-tv-panel px-2 py-1.5">
      <div className="text-[10px] text-tv-text-muted">{label}</div>
      <div className={cn("text-sm font-semibold tabular-nums", tone)}>{value}</div>
      {hint && <div className="text-[10px] tabular-nums text-tv-text-muted">{hint}</div>}
    </div>
  );
}

function SummaryGrid({ s }: { s: Summary }) {
  if (s.n === 0) return <p className="text-tv-text-muted">No trades in this part.</p>;
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <Stat label="Expectancy" value={fmtR(s.expR)} tone={rTone(s.expR)} hint={`95%: ${fmtR(s.ciLow)} to ${fmtR(s.ciHigh)}`} />
      <Stat label="Trades" value={String(s.n)} hint={`${fmtR(s.totalR, 1)} in total`} />
      <Stat label="Win rate" value={fmtPct(s.winRate)} hint={`avg win ${fmtR(s.avgWinR)} · loss ${fmtR(s.avgLossR)}`} />
      <Stat label="Profit factor" value={s.profitFactor == null ? "—" : s.profitFactor.toFixed(2)} />
      <Stat label="Max drawdown" value={fmtR(-s.maxDdR, 1)} tone="text-tv-red" hint={`${fmtPct(-s.maxDdPct / 100)} of the account`} />
      <Stat label="Worst losing streak" value={`${s.worstStreak} in a row`} />
      <Stat label="Costs per trade" value={fmtR(-s.costR)} hint="fees, slippage, funding" />
      <Stat
        label="Account (2% risk)"
        value={`${s.endEquity.toFixed(s.endEquity < 10 ? 2 : 0)} USDT`}
        tone={s.endEquity >= s.startEquity ? "text-tv-green" : "text-tv-red"}
        hint={`from ${s.startEquity.toFixed(0)} · avg hold ${Math.round(s.avgHoldMin)} min`}
      />
    </div>
  );
}

/** The account over time, with the validation part shaded. */
function EquityLine({ variant, cut }: { variant: VariantReport; cut: number }) {
  const pts = variant.equity;
  if (pts.length < 2) return null;
  const W = 300;
  const H = 70;
  const t0 = pts[0][0];
  const t1 = pts[pts.length - 1][0];
  const start = variant.summary.all.startEquity;
  const ys = [start, ...pts.map((p) => p[1])];
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => H - ((v - lo) / Math.max(1e-9, hi - lo)) * (H - 4) - 2;
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  const xc = Math.max(0, Math.min(W, x(cut)));
  return (
    <div className="mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[70px] w-full" preserveAspectRatio="none">
        <rect x={xc} y={0} width={W - xc} height={H} className="fill-tv-blue/10" />
        <line x1={0} x2={W} y1={y(start)} y2={y(start)} className="stroke-tv-border" strokeDasharray="3 3" />
        <path d={d} fill="none" className="stroke-tv-blue" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between text-[10px] text-tv-text-muted">
        <span>Account, analysis part</span>
        <span>validation part shaded</span>
      </div>
    </div>
  );
}

function AccountLife({ variant }: { variant: VariantReport }) {
  const a = variant.account;
  const start = variant.summary.all.startEquity;
  const rows: string[] = [];
  if (a.half) rows.push(`Down to half (${(start / 2).toFixed(0)} USDT) by ${fmtDate(a.half)}`);
  if (a.tenth) rows.push(`Down to a tenth by ${fmtDate(a.tenth)}`);
  if (a.belowMinSize) rows.push(`Too small for Bitget's ${a.minSize} BTC minimum order from ${fmtDate(a.belowMinSize)}`);
  if (!rows.length) return null;
  return (
    <ul className="mt-2 space-y-0.5 text-[11px] text-tv-text-muted">
      {rows.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}

function Compare({ variants, current, onPick }: { variants: VariantReport[]; current: string; onPick: (k: string) => void }) {
  return (
    <table className="w-full tabular-nums">
      <thead className="text-[10px] text-tv-text-muted">
        <tr>
          <th className="text-left font-normal">Rule</th>
          <th className="text-right font-normal">Trades</th>
          <th className="text-right font-normal">Analysis</th>
          <th className="text-right font-normal">Validation</th>
        </tr>
      </thead>
      <tbody>
        {variants.map((v) => (
          <tr
            key={v.key}
            onClick={() => onPick(v.key)}
            className={cn("cursor-pointer", v.key === current && "bg-tv-blue/10")}
          >
            <td className="py-1 pr-1">{v.setup ? `${setupLabel(setupOf(v))} · ${v.label}` : v.label}</td>
            <td className="py-1 text-right">{v.summary.all.n}</td>
            <td className={cn("py-1 text-right", rTone(v.summary.in.expR))}>{fmtR(v.summary.in.expR)}</td>
            <td className={cn("py-1 text-right", rTone(v.summary.out.expR))}>{fmtR(v.summary.out.expR)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Breakdown({ variant }: { variant: VariantReport }) {
  const [key, setKey] = useState<GroupKey>("hour");
  const rows: Group[] = (variant.groups[key] ?? []).filter((g) => g.n > 0);
  return (
    <Section title="Breakdown (all trades)">
      <Segmented options={GROUPS} value={key} onChange={setKey} />
      <table className="mt-2 w-full tabular-nums">
        <thead className="text-[10px] text-tv-text-muted">
          <tr>
            <th className="text-left font-normal" />
            <th className="text-right font-normal">Trades</th>
            <th className="text-right font-normal">Win</th>
            <th className="text-right font-normal">Avg</th>
            <th className="text-right font-normal">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => (
            <tr key={g.key} className="border-t border-tv-border/50">
              <td className="py-1">{key === "hour" ? `${String(g.key).padStart(2, "0")}:00` : g.key}</td>
              <td className="py-1 text-right">{g.n}</td>
              <td className="py-1 text-right">{fmtPct(g.winRate, 0)}</td>
              <td className={cn("py-1 text-right", rTone(g.expR))}>{fmtR(g.expR)}</td>
              <td className={cn("py-1 text-right", rTone(g.totalR))}>{fmtR(g.totalR, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function TradeList({
  trades,
  selectedId,
  onShow,
}: {
  trades: Trade[];
  selectedId: number | null;
  onShow: (t: Trade) => void;
}) {
  const filter = useStrategyStore((s) => s.filter);
  const kind = useStrategyStore((s) => s.kind);
  const order = useStrategyStore((s) => s.order);
  const { setFilter, setKind, setOrder } = useStrategyStore.getState();
  const [shown, setShown] = useState(PAGE);
  // `trades` is already the chosen sample, oldest first.
  const list = useMemo(() => filteredTrades(trades, 0, "all", kind, filter, order), [trades, filter, kind, order]);
  const avgR = list.length ? list.reduce((a, t) => a + t.r, 0) / list.length : 0;
  return (
    <Section title={`Trades (${list.length}${list.length ? ` · avg ${fmtR(avgR)}` : ""})`}>
      <Segmented
        options={KINDS}
        value={kind}
        onChange={(v) => {
          setKind(v);
          setShown(PAGE);
        }}
      />
      <div className="h-1" />
      <Segmented<TradeFilter>
        options={[
          { key: "all", label: "All" },
          { key: "win", label: "Wins" },
          { key: "loss", label: "Losses" },
          { key: "long", label: "Long" },
          { key: "short", label: "Short" },
        ]}
        value={filter}
        onChange={(v) => {
          setFilter(v);
          setShown(PAGE);
        }}
      />
      <div className="h-1" />
      <Segmented<TradeOrder>
        options={[
          { key: "newest", label: "Newest first" },
          { key: "oldest", label: "Oldest first" },
        ]}
        value={order}
        onChange={(v) => {
          setOrder(v);
          setShown(PAGE);
        }}
      />
      <ul className="@container mt-2 max-h-[65dvh] divide-y divide-tv-border/50 overflow-y-auto overscroll-contain">
        {list.slice(0, shown).map((t) => (
          <li key={t.id}>
            <button
              onClick={() => onShow(t)}
              className={cn(
                "flex w-full items-center gap-2 py-1.5 text-left active:bg-tv-panel-hover [@media(pointer:coarse)]:py-2.5",
                t.id === selectedId && "bg-tv-blue/10",
              )}
            >
              <span className={cn("w-10 shrink-0 text-[10px] font-semibold uppercase", t.side === "long" ? "text-tv-green" : "text-tv-red")}>
                {t.side}
              </span>
              {/* In a narrow panel the year drops out so the time and the result still fit. */}
              <span className="shrink-0 whitespace-nowrap tabular-nums">
                {fmtDate(t.entryTime).replace(/, \d{4}$/, "")}
                <span className="hidden @[19rem]:inline">{fmtDate(t.entryTime).match(/, \d{4}$/)?.[0]}</span>{" "}
                <span className="text-tv-text-muted">{fmtTime(t.entryTime)}</span>
              </span>
              <span className="min-w-0 flex-1 truncate text-right text-[10px] text-tv-text-muted">{REASON_SHORT[t.reason]}</span>
              <span className={cn("w-14 shrink-0 text-right font-semibold tabular-nums", rTone(t.r))}>{fmtR(t.r)}</span>
              <ChevronRight className="h-3 w-3 shrink-0 text-tv-text-muted" />
            </button>
          </li>
        ))}
      </ul>
      {list.length > shown && (
        <button
          onClick={() => setShown((n) => n + PAGE)}
          className="mt-2 w-full rounded border border-tv-border py-1.5 text-tv-text-muted active:bg-tv-panel-hover"
        >
          Show more ({list.length - shown} left)
        </button>
      )}
    </Section>
  );
}

function About({ report, variant }: { report: StrategyReport; variant: VariantReport }) {
  const p = variant.params ?? report.params;
  const skipped = Object.entries(variant.skipped).sort((a, b) => b[1] - a[1]);
  return (
    <ul className="list-disc space-y-1 pl-4 text-[11px] text-tv-text-muted">
      <li>
        {report.data.source}. {report.data.bars1m.toLocaleString("en-US")} one-minute candles from {fmtDate(report.data.from)} to{" "}
        {fmtDate(report.data.to)}
        {report.data.missing1m > 0 ? `, ${report.data.missing1m.toLocaleString("en-US")} missing` : ""}.
        {report.data.fundingBitgetFrom
          ? ` Funding is Bitget's from ${fmtDate(report.data.fundingBitgetFrom)} and Binance's before that (Bitget keeps about 90 days).`
          : ""}
      </li>
      <li>
        Signal: RSI({p.rsiLen}) below {p.rsiExtreme} (above {100 - p.rsiExtreme} for shorts), price at band 2 or 3 of the UTC-day VWAP,
        RSI back past {p.rsiReentry} ({100 - p.rsiReentry} for shorts) and a Stoch RSI ({p.stochRsiLen},{p.stochLen},{p.stochK},{p.stochD}) cross within {p.crossWindow} bars, then the first close back past the deepest band reached (dropped after {p.maxWaitBars} bars without one). Entry at that close{p.stopVolume && p.stopVolume !== "off" ? `, with stopping volume (a bar among the ${p.stopVolumeTop} largest volumes of ${p.stopVolume === "day" ? "the UTC day so far" : "the last 48 hours"}, from the leg's start to the entry)` : ""}{p.maxEntryBandFrac ? `, only if it sits in the first ${Math.round(p.maxEntryBandFrac * 100)}% of the gap past the band behind it (not halfway to the next band)` : ""}.{p.impulse && p.impulse !== "off" ? ` Momentum entry${p.impulse === "only" ? " (alone)" : " (besides the reversion)"}: a 5-minute bar that jumps a whole band, or crosses the VWAP with a body of at least ${p.impulseBodyAtr} ATR(14), entered at its close with the stop past its extreme and stopping volume within the ${p.impulseVolBars} bars before.${p.bandJumpOpen ? " A band jump needs the bar to open before the first band line it passes, not just a wick past it." : ""}${p.noAgainstBars ? ` No entry if one of the ${p.noAgainstBars} bars before had a body of ${p.impulseBodyAtr} ATR or more against the trade.` : ""}` : ""} Each setup (VWAP Reversion, Momentum, AMD) is also run on its own; Combined is the strategy as traded, reversion and momentum together.
      </li>
      <li>
        Entries from one hour before the New York cash open until 00:00 UTC. No Saturdays; Sundays only from 18:00 New York.{" "}
        {p.closeAtDayEnd
          ? "Open trades close at the end of the UTC day."
          : "A trade still open at 00:00 UTC carries on to its normal exit, against that day's last VWAP and bands."} Coinglass liquidations and news days are not part of this test.
      </li>
      <li>
        Stop {(p.stopBufferPct * 100).toFixed(2)}% past the swing, at least {(p.minStopPct * 100).toFixed(1)}%
        {p.maxStopPct > 0 ? ` and at most ${(p.maxStopPct * 100).toFixed(1)}%` : ", never cut however wide"}
        {p.maxStopAtr > 0 ? `, skipped past ${p.maxStopAtr} ATR(14)` : ""}; at +{p.beAtR}R it moves {(p.beOffsetPct * 100).toFixed(2)}% past the entry to cover {p.beOffsetPct >= 2 * p.takerFee ? "both fees and the slippage" : "the entry fee"}. {p.hlTarget && p.hlTarget !== "off"
          ? ` With no band ahead of the entry the target is the nearest UTC-day high (long) or low (short) of today or the last ${p.hlDays} days at least ${p.minRR}R away${p.hlNone === "skip" ? "; with none, the trade is skipped" : p.hlNone === "none" ? "; with none, no target" : `; with none, a fixed ${p.clippedTargetR}R`}.`
          : ` With no band ahead of the entry the target is a fixed ${p.clippedTargetR}R.`}{p.rejectBand1 ? ` A momentum trade ${p.rejectAction === "close" ? "closes" : "moves its stop to break even"} when ${p.rejectBand1} bars in a row reach the next band ahead and close short of it.` : ""} The minute
        candles decide stop or target; both in one minute counts as the stop.
      </li>
      <li>
        Costs: taker {(p.takerFee * 100).toFixed(2)}% each side, maker {(p.makerFee * 100).toFixed(2)}% on limit exits, slippage{" "}
        {(p.slippage * 100).toFixed(2)}% on market fills, and Bitget&apos;s funding.
      </li>
      <li>
        Risk: {(p.riskPct * 100).toFixed(0)}% of the balance per trade from {p.startEquity} USDT, isolated at up to {p.leverage}x
        {p.autoLeverage ? " (less when the stop is wide, so liquidation is at least twice the stop's distance away)" : ""}, daily −{(p.dailyLossPct * 100).toFixed(0)}%, weekly −{(p.weeklyLossPct * 100).toFixed(0)}% (New York day and week), {p.maxTradesPerDay} trades a day, {p.pauseAfterLossSec / 60} min pause after a loss, {p.maxConsecLosses} losses in a row end the day.
      </li>
      <li>
        {variant.signals} signals; {skipped.length ? skipped.map(([k, n]) => `${n} skipped (${k.replace(/_/g, " ")})`).join(", ") : "none skipped"}.
      </li>
      <li>Report built {fmtDateTime(Date.parse(report.generatedAt) / 1000)}. Trade times are in your local time, like the chart.</li>
    </ul>
  );
}
