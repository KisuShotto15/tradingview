/**
 * Runs the VWAP reversion backtest over the 1-minute history the bt-data
 * workflow downloads, and writes the report Charts shows (public/backtest/).
 *
 *   node --import ./test/register.mjs scripts/vwap-backtest.ts <bt-data dir> [out.json]
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DEFAULT_PARAMS, runBacktest, toBars5, type M1, type Params, type Trade } from "@/lib/strategy/vwap-reversion";
import { groupBy, summarize } from "@/lib/strategy/stats";

const dir = process.argv[2];
const outFile = process.argv[3] || "public/backtest/vwap-reversion.json";
if (!dir) throw new Error("Falta la carpeta de datos");

const files = fs.readdirSync(path.join(dir, "1m")).filter((f) => f.endsWith(".csv.gz")).sort();
const T: number[] = [];
const O: number[] = [];
const H: number[] = [];
const L: number[] = [];
const C: number[] = [];
const V: number[] = [];
let last = -1;
for (const f of files) {
  const txt = zlib.gunzipSync(fs.readFileSync(path.join(dir, "1m", f))).toString();
  for (const line of txt.split("\n")) {
    if (!line) continue;
    const p = line.split(",");
    const t = Math.floor(Number(p[0]) / 1000);
    if (t <= last) continue;
    last = t;
    T.push(t);
    O.push(+p[1]);
    H.push(+p[2]);
    L.push(+p[3]);
    C.push(+p[4]);
    V.push(+p[5]);
  }
}
const m: M1 = {
  t: Int32Array.from(T),
  o: Float64Array.from(O),
  h: Float64Array.from(H),
  l: Float64Array.from(L),
  c: Float64Array.from(C),
  v: Float64Array.from(V),
  length: T.length,
};
const readFunding = (name: string): [number, number][] =>
  fs.existsSync(path.join(dir, name))
    ? fs
        .readFileSync(path.join(dir, name), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(",").map(Number) as [number, number])
    : [];
// Bitget only serves about 90 days of funding; before that, Binance's rate
// for the same contract stands in for it.
const fundBitget = readFunding("funding.csv");
const fundBinance = readFunding("funding-binance.csv");
const bitgetFrom = fundBitget.length ? fundBitget[0][0] : Infinity;
const funding = [...fundBinance.filter((f) => f[0] < bitgetFrom), ...fundBitget];

const from = T[0];
const to = T[T.length - 1] + 60;
const expected = Math.round((to - from) / 60);
const bars = toBars5(m);
// 70 % of the time span to look at, the last 30 % kept for validation.
const cut = Math.floor((from + (to - from) * 0.7) / 86400) * 86400;
console.log(`1m: ${T.length} (${expected - T.length} faltan) ${new Date(from * 1000).toISOString()} → ${new Date(to * 1000).toISOString()}`);

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// The contract's price step and smallest order come from the data's meta.json; BTCUSDT's when it has none.
const meta = fs.existsSync(path.join(dir, "meta.json")) ? JSON.parse(fs.readFileSync(path.join(dir, "meta.json"), "utf8")) : {};
const SYMBOL: string = meta.symbol || "BTCUSDT";
const ct = meta.contract;
const TICK = ct && ct.priceEndStep > 0 ? ct.priceEndStep / 10 ** ct.pricePlace : 0.1;
const MIN_SIZE = ct && ct.minTradeNum > 0 ? ct.minTradeNum : 0.001;
const runSym = (p: Partial<Params>) => runBacktest(m, bars, funding, { tick: TICK, ...p });
console.log(`${SYMBOL}: tick ${TICK}, orden mínima ${MIN_SIZE}`);
function report(trades: Trade[]) {
  const start = trades.length ? trades[0].equityAfter - trades[0].pnl : DEFAULT_PARAMS.startEquity;
  return summarize(trades, Math.round(start * 100) / 100);
}

// The first two are the ones shown by default: "current" is the latest rule asked for and
// "previous" the one it replaced. Each new change moves current to previous (give the old
// key as an alias so saved links keep working). Every other variant sits under "More variants".
type VariantDef = { key: string; label: string; group: "main" | "more"; note?: string; aliases?: string[]; params: Partial<Params> };
const variants: VariantDef[] = [
  { key: "current", label: "Current version", group: "main", note: "Two entries. Reversion: RSI extreme with the leg reaching band 3 (band 2 alone no longer counts), RSI back, stochastic cross, first close back over the band. Momentum, where the VWAP outranks the indicators: a bar that moves the trade's way and jumps a whole band in any zone, toward the VWAP or away from it (opens and has its low under one band line and closes over the next, e.g. under -2 and closing over -1, or under +1 and closing over +2; a wick alone under the line does not count) or opens under the VWAP and closes over it with a body of at least 1.5 ATR. Both need stopping volume (a bar among the 3 largest of the last 48 h), and neither is taken if one of the 3 bars before had a body of 1.5 ATR or more against the trade. No band-gap filter. Trades open at 00:00 UTC carry on. Stop at the swing plus 0.1%; a momentum entry's stop goes past the highest high (short) or lowest low (long) of the last 8 bars (40 min), not just its own bar. Leverage up to 51x, break even at +1R with the stop 0.13% past the entry, so a trade closed there covers both fees (0.06% each) and the slippage. A trade needs at least 1.5R to its first target at entry; a closer target skips it. No fixed 2R: with no band ahead of the entry, the target is the nearest UTC-day high (long) or low (short) of today or the last 6 days that is at least 1.5R away; with none, the trade is skipped. A momentum trade closes when 2 bars in a row reach the next band ahead and close short of it.", params: { exitMode: "dynamic", minDepth: 3, minRR: 1.5, beOffsetPct: 0.0013, hlTarget: "days", hlDays: 6, hlPick: "valid", hlNone: "skip", bandJumpOpen: true, noAgainstBars: 3, rejectBand1: 2, rejectAction: "close" } },
  { key: "previous", label: "Previous version", group: "main", note: "A band jump also counted with only the wick under the line, entries right after a strong bar against the trade were taken, and a momentum trade had no exit for being rejected at the next band.", params: { exitMode: "dynamic", minDepth: 3, minRR: 1.5, beOffsetPct: 0.0013, hlTarget: "days", hlDays: 6, hlPick: "valid", hlNone: "skip" } },
  { key: "cur-imponly", label: "Current, momentum entries only", group: "more", params: { exitMode: "dynamic", impulse: "only" } },
  { key: "cur-revonly", label: "Current, reversion entries only", group: "more", params: { exitMode: "dynamic", impulse: "off" } },
  { key: "cur-volday", label: "Current, stopping volume of the day", group: "more", params: { exitMode: "dynamic", stopVolume: "day" } },
  { key: "cur-nostoch", label: "Current, stochastic not required", group: "more", params: { exitMode: "dynamic", requireCross: false } },
  { key: "band1", label: "Exit at band 1 only", group: "more", params: { exitMode: "band1" } },
  { key: "vwap", label: "Exit at VWAP only", group: "more", params: { exitMode: "vwap" } },
  { key: "dynamic-div", label: "Reversion, divergence only", group: "more", params: { exitMode: "dynamic", requireDivergence: true, impulse: "off" } },
  { key: "band1-div", label: "Band 1, divergence only", group: "more", params: { exitMode: "band1", requireDivergence: true, impulse: "off" } },
  { key: "vwap-div", label: "VWAP, divergence only", group: "more", params: { exitMode: "vwap", requireDivergence: true, impulse: "off" } },
  { key: "dynamic-max1", label: "Current, skip stops over 1%", group: "more", params: { exitMode: "dynamic", maxStopPct: 0.01 } },
  { key: "dynamic-atr2", label: "Current, skip stops over 2 ATR", group: "more", params: { exitMode: "dynamic", maxStopAtr: 2 } },
  { key: "dynamic-cut", label: "Older: stop cut to 0.5% at 51x", group: "more", params: { exitMode: "dynamic", closeAtDayEnd: true, maxEntryBandFrac: 0, stopVolume: "off", impulse: "off", maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 } },
  { key: "dynamic-v2", label: "Older: no break even, no stop margin", group: "more", params: { exitMode: "dynamic", closeAtDayEnd: true, maxEntryBandFrac: 0, stopVolume: "off", impulse: "off", stopBufferPct: 0, beAtR: 0, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 } },
  { key: "dynamic-prev", label: "Older: first rule (2 bars, no 0.3% stop)", group: "more", params: { exitMode: "dynamic", closeAtDayEnd: true, maxEntryBandFrac: 0, stopVolume: "off", impulse: "off", entryRule: "confirm2", minStopPct: 0, stopBufferPct: 0, beAtR: 0, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 } },
];
// Printed only: other ATR limits, to see whether any of them helps.
// Printed only. Each change alone against the previous version, then together.
// Printed only: the day-high/low target against the fixed 2R, by how many past days it looks at.
const BASE: Partial<Params> = { exitMode: "dynamic", minDepth: 3, minRR: 1.5, beOffsetPct: 0.0013 };
const CUR: Partial<Params> = { ...BASE, hlTarget: "days", hlDays: 6, hlPick: "valid", hlNone: "skip" };
const probes: { key: string; params: Partial<Params> }[] = (process.env.PROBES ? JSON.parse(process.env.PROBES) : [
  { key: "actual", params: {} },
  { key: "sal-2da", params: { exitBackBand: 2 } },
  { key: "sl-vwap", params: { stopAtVwap: true } },
  { key: "sal-vwap", params: { exitVwapBack: true } },
  { key: "cerca-0.15", params: { vwapBreakNear: 0.15 } },
  { key: "cerca-0.25", params: { vwapBreakNear: 0.25 } },
  { key: "exige-1ra", params: { vwapBreakNear: 1 } },
  { key: "salto-apert", params: { bandJumpOpen: true } },
  { key: "contra-3", params: { noAgainstBars: 3 } },
  { key: "contra-6", params: { noAgainstBars: 6 } },
  { key: "contra-12", params: { noAgainstBars: 12 } },
  { key: "rech2-be", params: { rejectBand1: 2, rejectAction: "be" } },
  { key: "rech3-be", params: { rejectBand1: 3, rejectAction: "be" } },
  { key: "rech3-cierra", params: { rejectBand1: 3, rejectAction: "close" } },
  { key: "rsi15", params: { impExitRsi: 15 } },
  { key: "rsi30", params: { impExitRsi: 30 } },
] as { key: string; params: Partial<Params> }[]).map((p: { key: string; params: Partial<Params> }) => ({ key: p.key, params: { ...CUR, ...p.params } }));

const out = {
  version: 2,
  strategy: "vwap-reversion-v2",
  generatedAt: new Date().toISOString(),
  data: {
    source: `Bitget USDT-M ${SYMBOL} perpetual, 1-minute candles (5-minute bars built from them)`,
    symbol: `BITGET:${SYMBOL}.P`,
    from,
    to,
    bars1m: T.length,
    missing1m: expected - T.length,
    funding: funding.length,
    fundingBitgetFrom: Number.isFinite(bitgetFrom) ? Math.floor(bitgetFrom / 1000) : null,
  },
  params: { ...DEFAULT_PARAMS, tick: TICK },
  cut,
  variants: [] as unknown[],
};

const REASON: Record<Trade["reason"], string> = {
  stop: "Stop",
  breakeven: "Break-even stop",
  target: "Target",
  reject: "Rejection at the target",
  lost_level: "Lost a broken band",
  above_vwap: "Past the VWAP",
  band_reject: "Rejected at the next band",
  time_limit: "Time limit",
  day_end: "End of the UTC day",
  data_end: "Data end",
};

/** When the compounding account lost half, 90 %, and could no longer place Bitget's smallest order. */
function accountLife(trades: Trade[], start: number) {
  const first = (f: (t: Trade) => boolean) => trades.find(f)?.exitTime ?? null;
  return {
    half: first((t) => t.equityAfter <= start * 0.5),
    tenth: first((t) => t.equityAfter <= start * 0.1),
    belowMinSize: trades.find((t) => t.size < MIN_SIZE)?.entryTime ?? null,
    minSize: MIN_SIZE,
  };
}

for (const v of process.env.PROBE_ONLY ? [] : variants) {
  const res = runSym(v.params);
  const all = res.trades;
  const ins = all.filter((t) => t.entryTime < cut);
  const oos = all.filter((t) => t.entryTime >= cut);
  // The same signals with no risk gates, to see what the rules themselves change.
  const free = runSym({ ...v.params, riskGates: false });
  const skips: Record<string, number> = {};
  for (const s of res.skipped) skips[s.why] = (skips[s.why] || 0) + 1;
  const s = report(all);
  console.log(
    v.key.padEnd(12),
    `n=${s.n} acierto=${(s.winRate * 100).toFixed(1)}% E=${s.expR}R [${s.ciLow}, ${s.ciHigh}] PF=${s.profitFactor} DD=${s.maxDdR}R ${s.maxDdPct}% racha=${s.worstStreak} costo=${s.costR}R equity=${s.endEquity}`,
    `| dentro ${report(ins).expR}R (${ins.length}) fuera ${report(oos).expR}R (${oos.length})`,
    `| sin reglas ${summarize(free.trades, DEFAULT_PARAMS.startEquity).expR}R (${free.trades.length})`,
  );
  out.variants.push({
    key: v.key,
    label: v.label,
    group: v.group,
    ...(v.note ? { note: v.note } : {}),
    ...(v.aliases ? { aliases: v.aliases } : {}),
    exitMode: v.params.exitMode,
    requireDivergence: !!v.params.requireDivergence,
    entryRule: v.params.entryRule ?? DEFAULT_PARAMS.entryRule,
    minStopPct: v.params.minStopPct ?? DEFAULT_PARAMS.minStopPct,
    params: { ...DEFAULT_PARAMS, ...v.params },
    signals: res.signals,
    skipped: skips,
    summary: { all: s, in: report(ins), out: report(oos), noGates: summarize(free.trades, DEFAULT_PARAMS.startEquity) },
    groups: {
      side: groupBy(all, (t) => (t.side === "long" ? "Long" : "Short"), ["Long", "Short"]),
      hour: groupBy(all, (t) => t.nyHour, Array.from({ length: 24 }, (_, i) => i)),
      weekday: groupBy(all, (t) => WD[t.nyWeekday], WD),
      reason: groupBy(all, (t) => REASON[t.reason]),
      entry: groupBy(all, (t) => (t.entryKind === "band_jump" ? "Momentum: band jump" : t.entryKind === "vwap_break" ? "Momentum: VWAP break" : "Reversion from a band")),
      depth: groupBy(all, (t) => `Reached band ${t.depth}`),
      divergence: groupBy(all, (t) => (t.divergence ? "With divergence" : "No divergence")),
      stopCut: groupBy(all, (t) => (t.stopCut ? "Stop cut to 0.5% (2R target)" : t.stopFloor ? "Stop widened to 0.3%" : t.stopPct < 0.5 ? "Swing stop under 0.5%" : t.stopPct < 1 ? "Swing stop 0.5% to 1%" : "Swing stop 1% or more")),
      year: groupBy(all, (t) => new Date(t.entryTime * 1000).getUTCFullYear()),
    },
    equity: all.map((t) => [t.exitTime, t.equityAfter]),
    account: accountLife(all, s.startEquity),
    trades: all,
  });
}

for (const pr of probes) {
  const all = runSym(pr.params).trades;
  const inn = all.filter((t) => t.entryTime < cut);
  const s = report(inn);
  const yrs = [2022, 2023, 2024, 2025].map((y) => { const x = inn.filter((t) => new Date(t.entryTime * 1000).getUTCFullYear() === y); return `${y} ${x.length}/${x.reduce((a, t) => a + t.r, 0).toFixed(1)}R`; }).join(" ");
  console.log(pr.key.padEnd(14), `dentro n=${s.n} E=${s.expR}R bruto=${(s.expR + s.costR).toFixed(3)}R acierto=${(s.winRate * 100).toFixed(0)}% |`, yrs, "|",
    ["band_jump", "vwap_break"].map((k) => { const x = inn.filter((t) => (t.entryKind ?? "reversion") === k); return `${k} ${x.length} ${report(x).expR}R`; }).join(" · "),
    process.env.SHOW_OUT ? `|| FUERA n=${all.length - inn.length} E=${report(all.filter((t) => t.entryTime >= cut)).expR}R TOTAL E=${report(all).expR}R` : "");
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out));
console.log("→", outFile, (fs.statSync(outFile).size / 1024).toFixed(0), "KB");
