/**
 * Runs the VWAP reversion backtest over the 1-minute history the bt-data
 * workflow downloads, and writes the report Charts shows (public/backtest/).
 *
 *   node --import ./test/register.mjs scripts/vwap-backtest.ts <bt-data dir> [out.json]
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DEFAULT_PARAMS, alignBars, runBacktest, toBars5, type M1, type Params, type Trade } from "@/lib/strategy/vwap-reversion";
import { groupBy, summarize } from "@/lib/strategy/stats";

const dir = process.argv[2];
const outFile = process.argv[3] || "public/backtest/vwap-reversion.json";
if (!dir) throw new Error("Falta la carpeta de datos");

function loadM1(d: string) {
  const files = fs.readdirSync(path.join(d, "1m")).filter((f) => f.endsWith(".csv.gz")).sort();
  const T: number[] = [];
  const O: number[] = [];
  const H: number[] = [];
  const L: number[] = [];
  const C: number[] = [];
  const V: number[] = [];
  let last = -1;
  for (const f of files) {
    const txt = zlib.gunzipSync(fs.readFileSync(path.join(d, "1m", f))).toString();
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
  const m1: M1 = {
    t: Int32Array.from(T),
    o: Float64Array.from(O),
    h: Float64Array.from(H),
    l: Float64Array.from(L),
    c: Float64Array.from(C),
    v: Float64Array.from(V),
    length: T.length,
  };
  return { T, m: m1 };
}
const { T, m } = loadM1(dir);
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
const EXCHANGE: "bitget" | "binance" = meta.exchange === "binance" ? "binance" : "bitget";
// The chart the trades open on: Charts shows Binance perps with no prefix.
const CHART_SYMBOL = EXCHANGE === "binance" ? `${SYMBOL}.P` : `BITGET:${SYMBOL}.P`;
const ct = meta.contract;
const TICK = ct && ct.priceEndStep > 0 ? ct.priceEndStep / 10 ** ct.pricePlace : 0.1;
const MIN_SIZE = ct && ct.minTradeNum > 0 ? ct.minTradeNum : 0.001;
const runSym = (p: Partial<Params>) => runBacktest(m, bars, funding, { tick: TICK, ...p });
// SIGNAL_DIR: another exchange's data (Binance) to read the signals from, traded at this data's
// prices (Bitget). Variants marked signal "binance" need it; PROBE_CROSS=1 runs the probes that way.
const SIGNAL_DIR = process.env.SIGNAL_DIR;
const sig = SIGNAL_DIR ? (() => { const x = loadM1(SIGNAL_DIR); const b = toBars5(x.m); return { m: x.m, bars: b, exec: { m, bars: alignBars(b, bars) } }; })() : null;
const runCross = (p: Partial<Params>) => {
  if (!sig) throw new Error("Falta SIGNAL_DIR");
  return runBacktest(sig.m, sig.bars, funding, { tick: TICK, ...p }, sig.exec);
};
const runProbe = process.env.PROBE_CROSS ? runCross : runSym;
console.log(`${SYMBOL}: tick ${TICK}, orden mínima ${MIN_SIZE}`);
function report(trades: Trade[]) {
  const start = trades.length ? trades[0].equityAfter - trades[0].pnl : DEFAULT_PARAMS.startEquity;
  return summarize(trades, Math.round(start * 100) / 100);
}

// Grouped by setup. Each setup shows its current version and the one it replaced: a new change
// moves current to previous (give the old key as an alias so saved links keep working).
// "Combined" is the strategy as traded (reversion + momentum); AMD is measured on its own.
type VariantDef = { key: string; label: string; setup: "combined" | "reversion" | "momentum" | "amd" | "pd_reject" | "pd_sweep" | "pd_breakout"; version: "current" | "previous" | "binance_signal"; note?: string; aliases?: string[]; signal?: "binance"; params: Partial<Params> };
const CUR_RULES: Partial<Params> = { exitMode: "dynamic", minDepth: 3, minRR: 1.5, beOffsetPct: 0.0013, hlTarget: "days", hlDays: 6, hlPick: "valid", hlNone: "skip", bandJumpOpen: true, noAgainstBars: 3, rejectBand1: 2, rejectAction: "close" };
const PREV_RULES: Partial<Params> = { exitMode: "dynamic", minDepth: 3, minRR: 1.5, beOffsetPct: 0.0013, hlTarget: "days", hlDays: 6, hlPick: "valid", hlNone: "skip" };
const PREV_NOTE = "A band jump also counted with only the wick under the line, entries right after a strong bar against the trade were taken, and a momentum trade had no exit for being rejected at the next band.";
const variants: VariantDef[] = [
  { key: "current", label: "Current", setup: "combined", version: "current", note: "Two entries. Reversion: RSI extreme with the leg reaching band 3 (band 2 alone no longer counts), RSI back, stochastic cross, first close back over the band. Momentum, where the VWAP outranks the indicators: a bar that moves the trade's way and jumps a whole band in any zone, toward the VWAP or away from it (opens and has its low under one band line and closes over the next, e.g. under -2 and closing over -1, or under +1 and closing over +2; a wick alone under the line does not count) or opens under the VWAP and closes over it with a body of at least 1.5 ATR. Both need stopping volume (a bar among the 3 largest of the last 48 h), and neither is taken if one of the 3 bars before had a body of 1.5 ATR or more against the trade. No band-gap filter. Trades open at 00:00 UTC carry on. Stop at the swing plus 0.1%; a momentum entry's stop goes past the highest high (short) or lowest low (long) of the last 8 bars (40 min), not just its own bar. Leverage up to 51x, break even at +1R with the stop 0.13% past the entry, so a trade closed there covers both fees (0.06% each) and the slippage. A trade needs at least 1.5R to its first target at entry; a closer target skips it. No fixed 2R: with no band ahead of the entry, the target is the nearest UTC-day high (long) or low (short) of today or the last 6 days that is at least 1.5R away; with none, the trade is skipped. A momentum trade closes when 2 bars in a row reach the next band ahead and close short of it.", params: CUR_RULES },
  { key: "previous", label: "Previous", setup: "combined", version: "previous", note: PREV_NOTE, params: PREV_RULES },
  { key: "rev-current", label: "Current", setup: "reversion", version: "current", aliases: ["cur-revonly"], note: "Reversion entries alone: RSI extreme with the leg reaching band 2 or 3, RSI back, stochastic cross, then the first 5-minute close back over band 2 for longs (under band 2 for shorts), even when the leg reached band 3. Stopping volume, 1.5R minimum to the first target, the rest of the current rules.", params: { ...CUR_RULES, impulse: "off", minDepth: 2, confirmBand: 2 } },
  { key: "rev-previous", label: "Previous", setup: "reversion", version: "previous", note: "Only legs that reached band 3, confirmed by the first close back over band 3.", params: { ...CUR_RULES, impulse: "off" } },
  { key: "mom-current", label: "Current", setup: "momentum", version: "current", aliases: ["cur-imponly"], note: "Momentum entries alone, with the current rules: a bar that jumps a whole band (opening before the line) or breaks the VWAP with a 1.5 ATR body, with stopping volume and no strong bar against the trade in the 3 before.", params: { ...CUR_RULES, impulse: "only" } },
  { key: "mom-previous", label: "Previous", setup: "momentum", version: "previous", note: `Momentum entries alone, with the previous rules. ${PREV_NOTE}`, params: { ...PREV_RULES, impulse: "only" } },
  { key: "amd-current", label: "Current", setup: "amd", version: "current", note: "AMD (low sweep and reclaim), measured on its own and not part of the strategy. A structure low under the VWAP (the lowest bar of 12 bars on each side, 1 hour) is traded through and a 5-minute bar closes back over it within 6 bars; entry at that close, stop 0.1% past the sweep's low, stopping volume between the structure low and the reclaim. Targets, 1.5R minimum and break even as in the reversion. Shorts are the mirror with a structure high over the VWAP. The reclaim close has to sit at least 0.5 ATR(14) back past the structure level, so a close almost at the level (no clear rejection) does not count.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, amd: true, amdPivot: 12, amdNeedVol: true, reclaimAtr: 0.5 } },
  { key: "amd-previous", label: "Previous", setup: "amd", version: "previous", note: "Any close back over the structure low counted as the reclaim, however close to it.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, amd: true, amdPivot: 12, amdNeedVol: true } },
  { key: "pdrej-current", label: "Current", setup: "pd_reject", version: "current", note: "Range days only (the last 10 daily closes moved on net less than 30% of the path they travelled). Price comes within 1 ATR(14) of the previous UTC day's high without taking it (the high not broken earlier that day) and the 5-minute bar closes down; short at that close, stop 0.1% past the bar's high. Target band 1, then the VWAP if it breaks band 1; no minimum R:R, since band 1 is usually under 1R away. Once per side per day; longs are the mirror at the previous day's low. Measured on its own, not part of the strategy.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, pdr: true, pdrMode: "near", pdrNearAtr: 1, pdrMinRR: 0 } },
  { key: "pdsweep-current", label: "Current", setup: "pd_sweep", version: "current", note: "Range days only. Price takes the previous UTC day's high; bars that close over it are not entered, and the short is the first 5-minute close back under it. Stop 0.1% past the day's high since the break. Target band 1, then the VWAP if it breaks band 1; no minimum R:R. Once per side per day; longs are the mirror at the previous day's low. Measured on its own, not part of the strategy. Back to this version on 19 Dec: the clear-rejection rule did not improve BTC on Binance candles.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, pdr: true, pdrMode: "sweep", pdrMinRR: 0 } },
  { key: "pdsweep-previous", label: "Previous", setup: "pd_sweep", version: "previous", note: "Discarded: the close back had to sit at least 0.5 ATR(14) past the level (clear rejection). It improved BTC on Bitget candles but not on Binance's.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, pdr: true, pdrMode: "sweep", pdrMinRR: 0, reclaimAtr: 0.5 } },
  { key: "pdbreak-current", label: "Current", setup: "pd_breakout", version: "current", note: "Range days only. Long on the first 5-minute close over the previous UTC day's high, coming from a close under it (short on the first close under the previous day's low), whatever its body. Stop and exits as the momentum entries: stop past the lowest low of the last 8 bars, targets at the bands or day highs at least 1.5R away, break even at +1R, close after 2 rejections at the next band. Once per side per day. Measured on its own, not part of the strategy. Back to this version on 19 Dec: the acceleration rule did not improve BTC on Binance candles.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, pdr: true, pdrMode: "breakout" } },
  { key: "pdbreak-previous", label: "Previous", setup: "pd_breakout", version: "previous", note: "Discarded: the breaking bar needed a body the trade's way of at least 1.5 ATR(14) (acceleration). It improved BTC on Bitget candles but not on Binance's.", params: { ...CUR_RULES, impulse: "off", reversionOff: true, pdr: true, pdrMode: "breakout", pdbBodyAtr: 1.5 } },
];
// Signal on Binance, trade on Bitget: each main setup's current rules read on the Binance chart and
// traded at Bitget's prices, shown as a third version beside current and previous.
const BSIG_NOTE = "Signal on Binance, trade on Bitget: the current rules read on the Binance BTCUSDT.P chart (VWAP, bands, RSI, stochastic, stopping volume, structure, and the stop and target levels), with the trade filled and managed at Bitget BTCUSDT.P prices. Entry at Bitget's close of the signal bar; the stop and targets sit at the Binance chart's levels and fill when Bitget's price reaches them; exits on a close (lost band, rejection) are decided by the Binance close and filled at Bitget's close. Bitget fees and funding.";
for (const k of ["current", "rev-current", "mom-current", "amd-current"]) {
  const v = variants.find((x) => x.key === k)!;
  const at = variants.findIndex((x) => x.setup === v.setup && x.version === "previous");
  variants.splice(at + 1, 0, { ...v, key: k === "current" ? "current-bsig" : k.replace("-current", "-bsig"), label: "Binance signal", version: "binance_signal", signal: "binance", aliases: undefined, note: BSIG_NOTE });
}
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
    source: `${EXCHANGE === "binance" ? "Binance" : "Bitget"} USDT-M ${SYMBOL} perpetual, 1-minute candles (5-minute bars built from them)`,
    symbol: CHART_SYMBOL,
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

// ONLY_VARIANTS=a,b runs just those (e.g. the Binance run that merge-variant.mjs adds to the report).
const only = process.env.ONLY_VARIANTS?.split(",");
for (const v of process.env.PROBE_ONLY ? [] : variants.filter((x) => (!only || only.includes(x.key)) && (!x.signal || sig))) {
  const run = v.signal ? runCross : runSym;
  const res = run(v.params);
  const all = res.trades;
  const ins = all.filter((t) => t.entryTime < cut);
  const oos = all.filter((t) => t.entryTime >= cut);
  // The same signals with no risk gates, to see what the rules themselves change.
  const free = run({ ...v.params, riskGates: false });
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
    setup: v.setup,
    version: v.version,
    symbol: CHART_SYMBOL,
    ...(v.signal ? { signal: "BTCUSDT.P" } : {}),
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
      entry: groupBy(all, (t) => (t.entryKind === "band_jump" ? "Momentum: band jump" : t.entryKind === "vwap_break" ? "Momentum: VWAP break" : t.entryKind === "amd" ? "AMD" : t.entryKind === "pdn" ? "PDH/PDL Rejection" : t.entryKind === "pdr" ? "PDH/PDL Sweep" : t.entryKind === "pdb" ? "PDH/PDL Breakout" : "VWAP Reversion")),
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
  const all = runProbe(pr.params).trades;
  const inn = all.filter((t) => t.entryTime < cut);
  const s = report(inn);
  const yrs = [2022, 2023, 2024, 2025].map((y) => { const x = inn.filter((t) => new Date(t.entryTime * 1000).getUTCFullYear() === y); return `${y} ${x.length}/${x.reduce((a, t) => a + t.r, 0).toFixed(1)}R`; }).join(" ");
  console.log(pr.key.padEnd(14), `dentro n=${s.n} E=${s.expR}R bruto=${(s.expR + s.costR).toFixed(3)}R acierto=${(s.winRate * 100).toFixed(0)}% |`, yrs, "|",
    ["reversion", "band_jump", "vwap_break", "amd", "pdr", "pdn", "pdb"].map((k) => { const x = inn.filter((t) => (t.entryKind ?? "reversion") === k); return `${k} ${x.length} ${report(x).expR}R`; }).join(" · "),
    process.env.SHOW_OUT ? `|| FUERA n=${all.length - inn.length} E=${report(all.filter((t) => t.entryTime >= cut)).expR}R TOTAL E=${report(all).expR}R` : "");
  // Where AMD entries go wrong: exit reasons, gross result, stop size, best move reached.
  const amd = inn.filter((t) => t.entryKind === "amd" || t.entryKind === "pdr" || t.entryKind === "pdn" || t.entryKind === "pdb");
  if (amd.length) {
    const by: Record<string, number[]> = {};
    for (const t of amd) (by[t.reason] ??= []).push(t.r);
    const avg = (xs: number[]) => xs.reduce((q, v) => q + v, 0) / Math.max(1, xs.length);
    const med = (xs: number[]) => { const z = [...xs].sort((p, q) => p - q); return z.length ? z[Math.floor(z.length / 2)] : 0; };
    const side = (sd: string) => { const x = amd.filter((t) => t.side === sd); return `${sd} ${x.length} ${report(x).expR}R`; };
    console.log(`  AMD ${pr.key} | salidas`, Object.entries(by).map(([k, v]) => `${k} ${v.length} ${avg(v).toFixed(2)}R`).join(" · "),
      `| bruto ${avg(amd.map((t) => t.grossR)).toFixed(3)}R costo ${avg(amd.map((t) => t.grossR - t.r)).toFixed(3)}R | stop med ${med(amd.map((t) => t.stopPct)).toFixed(2)}%`,
      `| MFE med ${med(amd.map((t) => t.mfeR)).toFixed(2)}R, ≥1R ${(amd.filter((t) => t.mfeR >= 1).length / amd.length * 100).toFixed(0)}% | objetivo med ${med(amd.map((t) => Math.abs(t.target0 - t.entry) / Math.abs(t.entry - t.stop))).toFixed(2)}R |`, side("long"), "·", side("short"));
  }
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(out));
console.log("→", outFile, (fs.statSync(outFile).size / 1024).toFixed(0), "KB");
