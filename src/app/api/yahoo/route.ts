import { cleanYahooIntraday, nySession } from "@/lib/providers/yahoo-clean";
import { resampleEpoch, resampleSession } from "@/lib/providers/resample";
import { NextResponse } from "next/server";

/**
 * Yahoo Finance chart proxy.
 *
 * Yahoo's v8 chart endpoint is the same one the public Yahoo Finance website
 * uses. Free, unauthenticated, near-real-time for US listed stocks/futures.
 *
 * Query: ?symbol=AAPL&interval=1m&range=1d
 * Returns: { candles: Candle[] }
 */

interface YahooChart {
  chart: {
    result: Array<{
      meta?: {
        chartPreviousClose?: number;
        previousClose?: number;
      };
      timestamp: number[];
      indicators: {
        quote: Array<{
          open: (number | null)[];
          high: (number | null)[];
          low: (number | null)[];
          close: (number | null)[];
          volume: (number | null)[];
        }>;
      };
    }>;
    error: unknown;
  };
}

/** Map our timeframe codes to Yahoo's accepted intervals. */
const TF_MAP: Record<string, string> = {
  "1m": "1m",
  "3m": "1m",   // Yahoo has no 3m: built from 1m (see RESAMPLE)
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "1h": "60m",
  "2h": "60m",  // built from 60m, anchored to the session (see RESAMPLE)
  "4h": "60m",
  "6h": "60m",
  "8h": "60m",
  "12h": "60m",
  "1d": "1d",
  "3d": "1d",   // built from 1d, anchored to the epoch
  "1w": "1wk",
  "1M": "1mo",
};

/** Intervals Yahoo lacks, built here from the source interval in TF_MAP. */
const RESAMPLE: Record<string, { base: number; target: number; epoch?: boolean }> = {
  "3m": { base: 60, target: 180 },
  "2h": { base: 3600, target: 7200 },
  "4h": { base: 3600, target: 14400 },
  "6h": { base: 3600, target: 21600 },
  "8h": { base: 3600, target: 28800 },
  "12h": { base: 3600, target: 43200 },
  "3d": { base: 86400, target: 259200, epoch: true },
};

const SHORT_RANGES = new Set(["1d", "5d", "1mo"]);

/** Pick a Yahoo "range" suitable for the timeframe. */
function pickRange(interval: string): string {
  if (interval === "1m") return "7d";
  if (interval === "5m" || interval === "15m" || interval === "30m") return "60d";
  if (interval === "60m") return "730d";
  if (interval === "1d") return "10y";
  if (interval === "1wk" || interval === "1mo") return "max";
  return "1y";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const symbol = url.searchParams.get("symbol")?.trim();
  const interval = url.searchParams.get("interval") ?? "1d";
  if (!symbol) {
    return NextResponse.json({ error: "Missing symbol" }, { status: 400 });
  }

  // Only the intervals we map: a raw value went into Yahoo's query string
  // unescaped and let anyone fan the CDN cache out across arbitrary keys.
  const yfInterval = TF_MAP[interval];
  if (!yfInterval) {
    return NextResponse.json({ error: "Unsupported interval" }, { status: 400 });
  }
  // A short explicit range for callers that only need the latest bars — the
  // watchlist's quote of a stock is the last two daily closes, and the
  // default daily range is ten years. Whitelisted so the CDN cache can't be
  // fanned out across arbitrary values.
  const requested = url.searchParams.get("range");
  const range = requested && SHORT_RANGES.has(requested) ? requested : pickRange(yfInterval);
  // `prepost=1` adds the pre- and post-market bars. Only the watchlist quote
  // and the chart's extended-hours line ask for it; the chart's own bars stay
  // on the regular session, as TradingView draws them by default.
  const prepost = url.searchParams.get("prepost") === "1";
  const yfUrl =
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?interval=${yfInterval}&range=${range}&includePrePost=${prepost}`;

  try {
    const res = await fetch(yfUrl, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; chart-proxy/1.0)" },
      // Yahoo allows public access but rejects no-UA. Cache 15s server-side so
      // rapid client polling does not hammer the upstream.
      next: { revalidate: 15 },
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: `Yahoo ${res.status}` },
        { status: res.status },
      );
    }
    const data = (await res.json()) as YahooChart;
    if (data.chart.error) {
      return NextResponse.json({ error: "Yahoo error" }, { status: 502 });
    }
    const r = data.chart.result?.[0];
    if (!r) return NextResponse.json({ candles: [] });

    const ts = r.timestamp ?? [];
    const q = r.indicators.quote?.[0];
    if (!q) return NextResponse.json({ candles: [] });

    const candles: Array<{
      time: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      isFinal: boolean;
    }> = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      const v = q.volume?.[i] ?? 0;
      if (o == null || h == null || l == null || c == null) continue;
      candles.push({
        time: ts[i],
        open: o,
        high: h,
        low: l,
        close: c,
        volume: v ?? 0,
        isFinal: true,
      });
    }
    // Yahoo's intraday stock bars carry a running volume total after the odd
    // zero-volume bar, which threw the VWAP off; see `cleanYahooIntraday`.
    const intraday = yfInterval.endsWith("m") && yfInterval !== "1mo";
    const cleaned = intraday ? cleanYahooIntraday(candles) : candles;
    const rs = RESAMPLE[interval];
    const out = !rs ? cleaned : rs.epoch
      ? resampleEpoch(cleaned, rs.target)
      : resampleSession(cleaned, rs.base, rs.target);
    // With extended hours, the previous regular close (what a stock's daily
    // change is measured against) and which session the last bar is in.
    let extra: { prevClose?: number; session?: "pre" | "regular" | "post" } = {};
    if (prepost) {
      const prevClose = r.meta?.chartPreviousClose ?? r.meta?.previousClose;
      const lastT = out[out.length - 1]?.time;
      extra = { prevClose, session: lastT == null ? undefined : nySession(lastT) };
    }
    // Public market data, identical for every viewer — let the CDN answer
    // repeat polls (the client re-polls this every 5s) instead of invoking
    // the function each time. Matches the 15s upstream revalidate above.
    return NextResponse.json(
      { candles: out, ...extra },
      {
        headers: {
          "Cache-Control": "public, max-age=5, s-maxage=15, stale-while-revalidate=60",
        },
      },
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "fetch failed" },
      { status: 500 },
    );
  }
}
