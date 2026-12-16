import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { rsi } from "@/lib/indicators";
import { vwapBands } from "@/lib/indicators/vwap";
import { inWindow, nyClock, rsiArr, runBacktest, toBars5, vwapArr, type M1 } from "./vwap-reversion";

function m1From(rows: [number, number, number, number, number, number][]): M1 {
  return {
    t: rows.map((r) => r[0]),
    o: rows.map((r) => r[1]),
    h: rows.map((r) => r[2]),
    l: rows.map((r) => r[3]),
    c: rows.map((r) => r[4]),
    v: rows.map((r) => r[5]),
    length: rows.length,
  };
}

describe("vwap-reversion indicators", () => {
  it("RSI matches the chart's RSI", () => {
    const closes = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 3) * 5 + i * 0.1);
    const candles = closes.map((c, i) => ({ time: i * 300, open: c, high: c, low: c, close: c, volume: 1 }));
    const ref = rsi(candles, 6);
    const mine = rsiArr(closes, 6);
    for (const p of ref) {
      const i = p.time / 300;
      expect(Math.abs(mine[i] - p.value) < 1e-9).toBe(true);
    }
  });

  it("VWAP matches the chart's UTC-anchored VWAP", () => {
    const start = Date.UTC(2025, 0, 1, 22) / 1000;
    const rows = Array.from({ length: 60 }, (_, i) => {
      const c = 100 + Math.cos(i / 4) * 3;
      return { t: start + i * 300, o: c, h: c + 1, l: c - 1, c, v: 1 + (i % 5) } as const;
    });
    const bars = rows.map((r) => ({ ...r, m0: 0, m1: 0 }));
    const ref = vwapBands(rows.map((r) => ({ time: r.t, open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v })), "utc");
    const { vwap, sd } = vwapArr(bars);
    ref.forEach((p, i) => {
      expect(Math.abs(p.vwap - vwap[i]) < 1e-9).toBe(true);
      expect(Math.abs(p.sd - sd[i]) < 1e-9).toBe(true);
    });
  });
});

describe("vwap-reversion time rules", () => {
  it("opens an hour before the New York cash open, following DST", () => {
    // Wednesday 15 Jan 2025 (winter, NY = UTC-5): 08:30 NY = 13:30 UTC.
    expect(inWindow(Date.UTC(2025, 0, 15, 13, 25) / 1000)).toBe(false);
    expect(inWindow(Date.UTC(2025, 0, 15, 13, 30) / 1000)).toBe(true);
    expect(inWindow(Date.UTC(2025, 0, 15, 23, 55) / 1000)).toBe(true);
    expect(inWindow(Date.UTC(2025, 0, 16, 0, 0) / 1000)).toBe(false);
    // Wednesday 16 Jul 2025 (summer, NY = UTC-4): 08:30 NY = 12:30 UTC.
    expect(inWindow(Date.UTC(2025, 6, 16, 12, 30) / 1000)).toBe(true);
    expect(inWindow(Date.UTC(2025, 6, 16, 12, 25) / 1000)).toBe(false);
  });

  it("skips Saturday and Sunday before 18:00 New York", () => {
    expect(nyClock(Date.UTC(2025, 0, 18, 15) / 1000).weekday).toBe(6);
    expect(inWindow(Date.UTC(2025, 0, 18, 15) / 1000)).toBe(false); // Saturday
    expect(inWindow(Date.UTC(2025, 0, 19, 20) / 1000)).toBe(false); // Sunday 15:00 NY
    expect(inWindow(Date.UTC(2025, 0, 19, 23, 30) / 1000)).toBe(true); // Sunday 18:30 NY
  });
});

describe("vwap-reversion simulation", () => {
  // A day that drops hard into the lower bands with RSI(6) under 15, then
  // turns: enough to produce one long and check its bookkeeping.
  function scenario(afterEntry: (p: number, i: number) => [number, number, number, number]) {
    const day = Date.UTC(2025, 0, 15) / 1000; // Wednesday
    const rows: [number, number, number, number, number, number][] = [];
    let p = 100_000;
    let t = day;
    const push = (o: number, h: number, l: number, c: number, v = 10) => {
      rows.push([t, o, h, l, c, v]);
      t += 60;
    };
    // 13:00 UTC of flat-ish noise
    for (let i = 0; i < 13 * 60 + 40; i++) {
      const c = p + Math.sin(i / 7) * 40;
      push(p, Math.max(p, c) + 10, Math.min(p, c) - 10, c);
      p = c;
    }
    // sell-off: 40 minutes down ~2.5 %
    for (let i = 0; i < 40; i++) {
      const c = p * 0.99935;
      push(p, p + 5, c - 5, c, 40);
      p = c;
    }
    // base and bounce, minute by minute, scripted
    let i = 0;
    while (t < day + 86400) {
      const [o, h, l, c] = afterEntry(p, i++);
      push(o, h, l, c, 15);
      p = c;
    }
    return rows;
  }

  it("finds the long, sizes it at 2 % and books stop-first inside a minute", () => {
    const rows = scenario((p, i) => {
      const c = i < 30 ? p * (1 + (i % 2 ? 0.0012 : -0.0009)) : p * 1.0004;
      return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
    });
    const m = m1From(rows);
    const bars = toBars5(m);
    const res = runBacktest(m, bars, [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, riskGates: true, entryRule: "confirm2", minStopPct: 0, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 });
    expect(res.trades.length > 0).toBe(true);
    const tr = res.trades[0];
    expect(tr.side).toBe("long");
    expect(tr.entryTime > tr.signalTime).toBe(true);
    expect(tr.stop < tr.entry).toBe(true);
    expect(tr.stopPct <= 0.5).toBe(true);
    expect(Math.abs(tr.riskUsd - 8) < 1e-6).toBe(true);
    expect(tr.liq < tr.stop).toBe(true);
    // Entry is at the close of a bar two bars after the signal.
    expect(tr.entryTime - tr.signalTime).toBe(900);
  });

  it("enters on the first close back over the band and keeps the stop at 0.3 % or more", () => {
    const rows = scenario((p, i) => {
      const c = i < 30 ? p * (1 + (i % 2 ? 0.0012 : -0.0009)) : p * 1.0004;
      return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
    });
    const m = m1From(rows);
    const bars = toBars5(m);
    const before = runBacktest(m, bars, [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, entryRule: "confirm2", minStopPct: 0, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 }).trades[0];
    const tr = runBacktest(m, bars, [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 }).trades[0];
    expect(tr.side).toBe("long");
    // The signal bar's own close can be the entry, and it is never later than two bars.
    expect(tr.entryTime >= tr.signalTime + 300).toBe(true);
    expect(tr.entryTime <= before.entryTime).toBe(true);
    expect(tr.stopPct >= 0.3 - 1e-9).toBe(true);
    expect(tr.stopPct <= 0.5 + 1e-9).toBe(true);
    if (tr.stopFloor) expect(Math.abs(tr.stopPct - 0.3) < 0.002).toBe(true);
  });

  it("enters on momentum when one bar jumps a whole band, whatever RSI and the stochastic say", () => {
    // After the sell-off, one strong 5-minute rally from the lows.
    const rows = scenario((p, i) => {
      const c = i >= 20 && i < 25 ? p * 1.004 : p * (1 + (i % 2 ? 0.0002 : -0.0002));
      return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
    });
    const m = m1From(rows);
    const bars = toBars5(m);
    const { vwap, sd } = vwapArr(bars);
    const opts = { stopVolume: "off", closeAtDayEnd: true } as const;
    const off = runBacktest(m, bars, [], { ...opts, impulse: "off" }).trades;
    const only = runBacktest(m, bars, [], { ...opts, impulse: "only" }).trades;
    expect(off.every((t) => (t.entryKind ?? "reversion") === "reversion")).toBe(true);
    expect(only.length > 0).toBe(true);
    for (const tr of only) {
      expect(tr.entryKind === "band_jump" || tr.entryKind === "vwap_break").toBe(true);
      const i = bars.findIndex((b) => b.t + 300 === tr.entryTime);
      const b = bars[i];
      const d = tr.side === "long" ? 1 : -1;
      const xc = ((b.c - vwap[i]) / sd[i]) * d;
      const xFar = (((tr.side === "long" ? b.l : b.h) - vwap[i]) / sd[i]) * d;
      if (tr.entryKind === "band_jump") {
        const j = Math.floor(xFar) + 1;
        expect(j <= -1 && xc > j + 1).toBe(true);
      } else {
        expect(((b.o - vwap[i]) / sd[i]) * d < 0 && xc > 0).toBe(true);
      }
      // Stop past the bar's own extreme.
      expect((tr.entry - tr.stop) * d > 0).toBe(true);
      expect(tr.side === "long" ? tr.stop < b.l : tr.stop > b.h).toBe(true);
    }
  });

  it("keeps the swing stop whole and lowers the leverage so liquidation stays past it", () => {
    const rows = scenario((p, i) => {
      const c = i < 30 ? p * (1 + (i % 2 ? 0.0012 : -0.0009)) : p * 1.0004;
      return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
    });
    const m = m1From(rows);
    const bars = toBars5(m);
    const tr = runBacktest(m, bars, [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true }).trades[0];
    expect(tr.stopCut).toBe(false);
    expect(tr.stopPct > 0.5).toBe(true); // the sell-off's low is far below
    expect(Math.abs(tr.riskUsd - 8) < 1e-6).toBe(true); // still 2 % of 400
    expect(tr.leverageSet <= 51).toBe(true);
    // Liquidation at least twice as far as the stop.
    expect(tr.entry - tr.liq >= 2 * (tr.entry - tr.stop) - 1e-6).toBe(true);
    // A limit under that stop skips the trade instead of cutting its stop.
    const res = runBacktest(m, bars, [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, maxStopPct: 0.004 });
    expect(res.trades.some((t) => t.entryTime === tr.entryTime)).toBe(false);
    expect(res.skipped.some((k) => k.why === "stop_too_wide")).toBe(true);
  });

  it("skips an entry that closes past the first part of the gap between bands", () => {
    const rows = scenario((p, i) => {
      const c = i < 30 ? p * (1 + (i % 2 ? 0.0012 : -0.0009)) : p * 1.0004;
      return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
    });
    const m = m1From(rows);
    const bars = toBars5(m);
    const tr = runBacktest(m, bars, [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true }).trades[0];
    const i = bars.findIndex((b) => b.t + 300 === tr.entryTime);
    const { vwap, sd } = vwapArr(bars);
    const x = (bars[i].c - vwap[i]) / sd[i];
    const frac = x - Math.floor(x);
    const out = runBacktest(m, bars, [], { stopVolume: "off", maxEntryBandFrac: frac - 0.01, closeAtDayEnd: true });
    expect(out.trades.some((t) => t.entryTime === tr.entryTime)).toBe(false);
    expect(out.skipped.some((k) => k.why === "mid_band" && k.time === tr.entryTime)).toBe(true);
    const inn = runBacktest(m, bars, [], { stopVolume: "off", maxEntryBandFrac: Math.min(1, frac + 0.01), closeAtDayEnd: true });
    expect(inn.trades.some((t) => t.entryTime === tr.entryTime)).toBe(true);
  });

  it("moves the stop just past the entry once the trade reaches +1R", () => {
    const base = (p: number, i: number): [number, number, number, number] => {
      const c = i < 30 ? p * (1 + (i % 2 ? 0.0012 : -0.0009)) : p;
      return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
    };
    const flat = m1From(scenario(base));
    const first = runBacktest(flat, toBars5(flat), [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 }).trades[0];
    const dist = first.entry - first.stop;
    // One wick to +1.2R (short of the first target), then a slide well under the entry.
    expect(first.entry + 1.2 * dist < first.target0).toBe(true);
    const start = Date.UTC(2025, 0, 15, 14, 20) / 1000;
    const wickAt = Math.max(30, (first.entryTime - start) / 60 + 1);
    const rows = scenario((p, i) => {
      if (i < wickAt) return base(p, i);
      if (i === wickAt) return [p, first.entry + 1.2 * dist, p - 1, first.entry + 0.5 * dist];
      const c = Math.max(first.entry * 0.99, p * 0.999);
      return [p, p + 1, c - 1, c];
    });
    const m = m1From(rows);
    const tr = runBacktest(m, toBars5(m), [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51 }).trades[0];
    expect(tr.entryTime).toBe(first.entryTime);
    expect(tr.reason).toBe("breakeven");
    expect(tr.beTime).toBe(start + (wickAt + 1) * 60);
    expect(tr.exit > tr.entry).toBe(true); // 0.06 % past the entry, less slippage
    expect(tr.r > -0.5 && tr.r < 0).toBe(true); // only the fees are lost
    // With the move to break even turned off the same path is a full loss.
    const off = runBacktest(m, toBars5(m), [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, maxStopPct: 0.005, maxStopAtr: 0, wideStop: "cut", autoLeverage: false, leverage: 51, beAtR: 0 }).trades[0];
    expect(off.reason).toBe("stop");
    expect(off.beTime).toBe(0);
  });

  it("a minute that touches stop and target counts as a stop", () => {
    const rows = scenario((p, i) => {
      if (i < 30) {
        const c = p * (1 + (i % 2 ? 0.0012 : -0.0009));
        return [p, Math.max(p, c) + 3, Math.min(p, c) - 3, c];
      }
      // A huge minute that spans everything.
      if (i === 40) return [p, p * 1.05, p * 0.95, p];
      return [p, p + 1, p - 1, p];
    });
    const m = m1From(rows);
    const res = runBacktest(m, toBars5(m), [], { impulse: "off", stopVolume: "off", maxEntryBandFrac: 0, closeAtDayEnd: true, exitMode: "vwap", entryRule: "confirm2", minStopPct: 0 });
    const tr = res.trades[0];
    expect(tr.entryTime).toBe(Date.UTC(2025, 0, 15, 14, 50) / 1000);
    expect(tr.exitTime).toBe(Date.UTC(2025, 0, 15, 15, 1) / 1000);
    expect(tr.reason).toBe("stop");
    expect(tr.r < -1).toBe(true); // a full loss plus fees and slippage
  });
});
