import type { Trade } from "./vwap-reversion";

export interface Summary {
  n: number;
  winRate: number;
  expR: number;
  /** 95 % interval of the expectancy (normal approximation). */
  ciLow: number;
  ciHigh: number;
  medianR: number;
  totalR: number;
  profitFactor: number | null;
  avgWinR: number;
  avgLossR: number;
  maxDdR: number;
  maxDdPct: number;
  worstStreak: number;
  costR: number;
  avgHoldMin: number;
  startEquity: number;
  endEquity: number;
}

export interface Group {
  key: string;
  n: number;
  winRate: number;
  expR: number;
  totalR: number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function summarize(trades: Trade[], startEquity: number): Summary {
  const n = trades.length;
  const rs = trades.map((t) => t.r);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r <= 0);
  const total = rs.reduce((a, b) => a + b, 0);
  const mean = n ? total / n : 0;
  const varr = n > 1 ? rs.reduce((a, r) => a + (r - mean) ** 2, 0) / (n - 1) : 0;
  const half = n > 1 ? 1.96 * Math.sqrt(varr / n) : 0;
  const sorted = [...rs].sort((a, b) => a - b);
  const median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
  const gw = wins.reduce((a, b) => a + b, 0);
  const gl = -losses.reduce((a, b) => a + b, 0);
  let cum = 0;
  let peak = 0;
  let dd = 0;
  let streak = 0;
  let worst = 0;
  // Equity drawdown is measured on the trades' own equity path (sizing compounds).
  let eqPeak = startEquity;
  let ddPct = 0;
  for (const t of trades) {
    cum += t.r;
    peak = Math.max(peak, cum);
    dd = Math.max(dd, peak - cum);
    streak = t.r <= 0 ? streak + 1 : 0;
    worst = Math.max(worst, streak);
    eqPeak = Math.max(eqPeak, t.equityAfter);
    ddPct = Math.max(ddPct, (eqPeak - t.equityAfter) / eqPeak);
  }
  const cost = trades.reduce((a, t) => a + (t.grossR - t.r), 0);
  const hold = trades.reduce((a, t) => a + (t.exitTime - t.entryTime) / 60, 0);
  return {
    n,
    winRate: n ? r3(wins.length / n) : 0,
    expR: r3(mean),
    ciLow: r3(mean - half),
    ciHigh: r3(mean + half),
    medianR: r3(median),
    totalR: r3(total),
    profitFactor: gl > 0 ? r3(gw / gl) : null,
    avgWinR: wins.length ? r3(gw / wins.length) : 0,
    avgLossR: losses.length ? r3(-gl / losses.length) : 0,
    maxDdR: r3(dd),
    maxDdPct: r3(ddPct * 100),
    worstStreak: worst,
    costR: n ? r3(cost / n) : 0,
    avgHoldMin: n ? Math.round(hold / n) : 0,
    startEquity,
    endEquity: n ? trades[n - 1].equityAfter : startEquity,
  };
}

export function groupBy(trades: Trade[], key: (t: Trade) => string | number, order?: (string | number)[]): Group[] {
  const m = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = String(key(t));
    const arr = m.get(k);
    if (arr) arr.push(t);
    else m.set(k, [t]);
  }
  const keys = order ? order.map(String).filter((k) => m.has(k)) : [...m.keys()].sort();
  return keys.map((k) => {
    const g = m.get(k)!;
    const tot = g.reduce((a, t) => a + t.r, 0);
    return {
      key: k,
      n: g.length,
      winRate: r3(g.filter((t) => t.r > 0).length / g.length),
      expR: r3(tot / g.length),
      totalR: r3(tot),
    };
  });
}
