import type { Candle, Ticker24h, Timeframe } from "@/lib/binance/types";
import { stripExchangePrefix } from "@/lib/symbols/prefix";

/**
 * Bitget public market data (no credentials), for charting Bitget's USDT-M
 * perpetuals (`BITGET:SOLUSDT.P`). Mirrors the Bybit helpers' shapes so the
 * generic `fetchCandles` dispatcher and the watchlists treat it like any other
 * exchange. Bitget answers CORS with `*`, so this runs browser → Bitget.
 */

const BASE = "https://api.bitget.com";
const PRODUCT = "USDT-FUTURES";

/**
 * The app's Timeframe as a Bitget granularity. The 6h-and-longer bars use the
 * `utc` variants: Bitget's plain `1D`/`6H`/`1W` are aligned to UTC+8, while a
 * crypto daily bar here (and on TradingView) is the UTC day. Bitget has no 8h,
 * so it degrades to 4h, as on Bybit.
 */
const GRANULARITY: Record<Timeframe, string> = {
  "1m": "1m",
  "3m": "3m",
  "5m": "5m",
  "15m": "15m",
  "30m": "30m",
  "1h": "1H",
  "2h": "2H",
  "4h": "4H",
  "6h": "6Hutc",
  "8h": "4H",
  "12h": "12Hutc",
  "1d": "1Dutc",
  "3d": "3Dutc",
  "1w": "1Wutc",
  "1M": "1Mutc",
};

export function bitgetGranularity(tf: Timeframe): string {
  return GRANULARITY[tf] ?? "1H";
}

/** Raw Bitget symbol (e.g. BTCUSDT): drop any `BITGET:` prefix and `.P` suffix. */
export function bitgetSymbol(s: string): string {
  return stripExchangePrefix(s).replace(/\.P$/, "");
}

interface BitgetResp<T> {
  code: string;
  msg: string;
  data: T;
}

async function getJson<T>(path: string, params: Record<string, string>, cache: RequestCache = "no-store"): Promise<T> {
  const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, { cache });
  if (!res.ok) throw new Error(`bitget ${path} ${res.status}`);
  const body = (await res.json()) as BitgetResp<T>;
  if (body.code !== "00000") throw new Error(body.msg || `bitget ${path} error`);
  return body.data;
}

/** Bitget kline rows ([ts, open, high, low, close, baseVol, quoteVol…]) to candles, oldest first. */
export function parseBitgetCandles(rows: string[][]): Candle[] {
  const out = (rows ?? []).map((r) => ({
    time: Math.floor(parseInt(r[0], 10) / 1000),
    open: parseFloat(r[1]),
    high: parseFloat(r[2]),
    low: parseFloat(r[3]),
    close: parseFloat(r[4]),
    volume: parseFloat(r[5]),
  }));
  out.sort((a, b) => a.time - b.time);
  // De-duplicate a boundary bar two pages both returned.
  return out.filter((c, i) => i === 0 || c.time !== out[i - 1].time);
}

/** `history-candles` returns at most this many bars a request. */
const HISTORY_PAGE = 200;
/** History pages asked for at once after the first one. */
const MAX_PARALLEL_PAGES = 10;

/**
 * The shortest a bar of this timeframe can be, in seconds. Pages are laid
 * out back from the oldest bar held by this much per bar, so a month (28 to
 * 31 days) is taken at its shortest: pages may then overlap, which the merge
 * de-duplicates, but never leave a hole between them.
 */
const MIN_BAR_SEC: Record<Timeframe, number> = {
  "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
  "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 14400, "12h": 43200,
  "1d": 86400, "3d": 259200, "1w": 604800, "1M": 28 * 86400,
};

/**
 * Perp klines, oldest first, ending before `endMs` when given.
 *
 * Bitget splits its klines in two: `candles` answers up to 1000 bars but only
 * reaches back a fixed window per granularity (90 daily bars, 540 of 4h…),
 * and `history-candles` reaches the rest, a page at a time, and a page is
 * also bounded by time (90 daily bars, 13 weekly). Asked one after another,
 * 1000 daily bars would be eleven round trips before the chart drew. So the
 * first history page is asked alone, to learn how many bars a page holds,
 * and the rest are laid out back from it and asked together.
 */
export async function fetchBitgetKlines(
  symbol: string,
  interval: Timeframe,
  limit = 1000,
  endMs?: number,
): Promise<Candle[]> {
  const base = {
    symbol: bitgetSymbol(symbol),
    productType: PRODUCT,
    granularity: bitgetGranularity(interval),
  };
  const want = Math.max(1, Math.min(limit, 1000));
  const history = (endTime: number | undefined, n: number) =>
    getJson<string[][]>("/api/v2/mix/market/history-candles", {
      ...base,
      limit: String(Math.min(HISTORY_PAGE, n)),
      ...(endTime ? { endTime: String(endTime) } : {}),
    }).then(parseBitgetCandles);

  let bars: Candle[] = [];
  try {
    bars = parseBitgetCandles(
      await getJson<string[][]>("/api/v2/mix/market/candles", {
        ...base,
        limit: String(want),
        ...(endMs ? { endTime: String(endMs) } : {}),
      }),
    );
  } catch (e) {
    // An `endTime` older than the recent window may be refused here; the
    // history endpoint below answers it. Anything else is a real failure.
    if (!endMs) throw e;
  }
  if (endMs) bars = bars.filter((c) => c.time * 1000 <= endMs);
  if (bars.length >= want) return bars.slice(bars.length - want);

  // `history-candles` takes a bar when it has *closed* by `endTime`, so the
  // bar just before the oldest one held is asked for with the oldest's own
  // open time (one millisecond less skipped it: a one-bar hole per page).
  // With only `endMs`, ask past it by the longest a bar can be and filter.
  const firstEnd =
    bars.length > 0
      ? bars[0].time * 1000
      : endMs
        ? endMs + (interval === "1M" ? 31 * 86400 : MIN_BAR_SEC[interval]) * 1000
        : undefined;
  const first = await history(firstEnd, want - bars.length);
  const older = first.filter(
    (c) => (bars.length === 0 || c.time < bars[0].time) && (!endMs || c.time * 1000 <= endMs),
  );
  if (older.length === 0) return bars;
  bars = [...older, ...bars];

  const perPage = older.length;
  const missing = want - bars.length;
  if (missing > 0 && perPage > 0) {
    const pages = Math.min(MAX_PARALLEL_PAGES, Math.ceil(missing / perPage));
    const step = perPage * MIN_BAR_SEC[interval] * 1000;
    const oldestMs = bars[0].time * 1000;
    const results = await Promise.all(
      Array.from({ length: pages }, (_, k) =>
        history(oldestMs - k * step, perPage).catch(() => [] as Candle[]),
      ),
    );
    bars = parseBitgetCandlesMerge([...results.flat(), ...bars]);
  }
  return bars.length > want ? bars.slice(bars.length - want) : bars;
}

/** Candles from several pages, sorted and de-duplicated by time. */
function parseBitgetCandlesMerge(all: Candle[]): Candle[] {
  const sorted = [...all].sort((a, b) => a.time - b.time);
  return sorted.filter((c, i) => i === 0 || c.time !== sorted[i - 1].time);
}

export interface BitgetPerpSymbol {
  /** Ticker with the ".P" perp suffix (e.g. BTCUSDT.P). */
  ticker: string;
  /** Raw Bitget symbol (e.g. BTCUSDT). */
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
}

interface ContractRow {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  symbolType: string;
  symbolStatus: string;
}

let cachedPerps: BitgetPerpSymbol[] | null = null;

/** Every listed Bitget USDT-M perpetual. Cached for the session. */
export async function fetchBitgetPerpSymbols(): Promise<BitgetPerpSymbol[]> {
  if (cachedPerps) return cachedPerps;
  const rows = await getJson<ContractRow[]>(
    "/api/v2/mix/market/contracts",
    { productType: PRODUCT },
    "force-cache",
  );
  cachedPerps = (rows ?? [])
    .filter((r) => r.symbolStatus === "normal" && r.quoteCoin === "USDT" && (!r.symbolType || r.symbolType === "perpetual"))
    .map((r) => ({ ticker: `${r.symbol}.P`, symbol: r.symbol, baseCoin: r.baseCoin, quoteCoin: r.quoteCoin }));
  return cachedPerps;
}

interface TickerRow {
  symbol: string;
  lastPr: string;
  open24h: string;
  change24h: string;
  high24h: string;
  low24h: string;
  baseVolume: string;
  quoteVolume: string;
}

export interface BitgetTicker24h {
  /** The caller's exact ticker (prefix and `.P` kept), so rows keyed by it match. */
  symbol: string;
  lastPrice: number;
  priceChangePercent: number;
}

/**
 * 24h snapshot for a set of Bitget perps, from one request for the whole
 * USDT-M list (any watchlist size costs one round trip).
 */
export async function fetchBitgetTickers24h(symbols: string[]): Promise<BitgetTicker24h[]> {
  if (symbols.length === 0) return [];
  const bareToInput = new Map(symbols.map((s) => [bitgetSymbol(s), s]));
  const rows = await getJson<TickerRow[]>("/api/v2/mix/market/tickers", { productType: PRODUCT });
  return (rows ?? [])
    .filter((t) => bareToInput.has(t.symbol))
    .map((t) => ({
      symbol: bareToInput.get(t.symbol) as string,
      lastPrice: parseFloat(t.lastPr),
      priceChangePercent: parseFloat(t.change24h) * 100,
    }));
}

/** Full 24h snapshot of one Bitget perp, in the shared `Ticker24h` shape. */
export async function fetchBitgetTicker24h(symbol: string): Promise<Ticker24h> {
  const bare = bitgetSymbol(symbol);
  const rows = await getJson<TickerRow[]>("/api/v2/mix/market/ticker", { symbol: bare, productType: PRODUCT });
  const t = rows?.[0];
  if (!t) throw new Error(`bitget ticker ${bare} not found`);
  const last = parseFloat(t.lastPr);
  const open = parseFloat(t.open24h);
  return {
    symbol,
    lastPrice: last,
    priceChange: last - open,
    priceChangePercent: parseFloat(t.change24h) * 100,
    highPrice: parseFloat(t.high24h),
    lowPrice: parseFloat(t.low24h),
    volume: parseFloat(t.baseVolume),
    quoteVolume: parseFloat(t.quoteVolume),
  };
}
