/**
 * Binance's TradFi perpetuals: USDT-settled perps on stocks, ETFs, metals and
 * FX that stream over the same futures socket as any crypto perp, so they are
 * the real-time way to chart the US indices here (Yahoo's index futures are
 * ~10 minutes late). Binance tags them `contractType: "TRADIFI_PERPETUAL"` in
 * exchangeInfo; a filter that only accepted `"PERPETUAL"` hid every one.
 *
 * The indices themselves are tracked through their ETFs (SPY, QQQ, DIA, IWM),
 * so the names carry the CFD tickers traders search for — "US500" finds
 * SPYUSDT.P. Note SPY trades at roughly a tenth of the S&P 500's level.
 *
 * Dependency-free: the symbol search, the row subtitles and the icon all read it.
 */

export const TRADFI_CONTRACT_TYPE = "TRADIFI_PERPETUAL";

type Kind = "Index" | "Stock" | "Futures";

const ENTRIES: Record<string, { name: string; kind: Kind }> = {
  SPY: { name: "S&P 500 ETF · US500 · SPX", kind: "Index" },
  QQQ: { name: "Nasdaq-100 ETF · US100 · NDX", kind: "Index" },
  DIA: { name: "Dow Jones ETF · US30 · DJI", kind: "Index" },
  IWM: { name: "Russell 2000 ETF · US2000 · RUT", kind: "Index" },
  SOXL: { name: "Semiconductor Bull 3x ETF", kind: "Index" },
  XAU: { name: "Gold", kind: "Futures" },
  XAG: { name: "Silver", kind: "Futures" },
  XPT: { name: "Platinum", kind: "Futures" },
  XPD: { name: "Palladium", kind: "Futures" },
  WTI: { name: "Crude Oil WTI", kind: "Futures" },
  BRENT: { name: "Brent Crude Oil", kind: "Futures" },
  NATGAS: { name: "Natural Gas", kind: "Futures" },
  COPPER: { name: "Copper", kind: "Futures" },
  AAPL: { name: "Apple", kind: "Stock" },
  MSFT: { name: "Microsoft", kind: "Stock" },
  NVDA: { name: "NVIDIA", kind: "Stock" },
  TSLA: { name: "Tesla", kind: "Stock" },
  AMZN: { name: "Amazon", kind: "Stock" },
  GOOGL: { name: "Alphabet", kind: "Stock" },
  META: { name: "Meta Platforms", kind: "Stock" },
  COIN: { name: "Coinbase", kind: "Stock" },
  MSTR: { name: "Strategy (MicroStrategy)", kind: "Stock" },
  HOOD: { name: "Robinhood", kind: "Stock" },
  PLTR: { name: "Palantir", kind: "Stock" },
  AMD: { name: "AMD", kind: "Stock" },
  MU: { name: "Micron", kind: "Stock" },
  INTC: { name: "Intel", kind: "Stock" },
  NFLX: { name: "Netflix", kind: "Stock" },
};

/** Bases Binance has listed as TradFi perps, learned from exchangeInfo at runtime. */
const known = new Set<string>();

export function registerTradfiBases(bases: Iterable<string>): void {
  for (const b of bases) known.add(b);
}

/** Whether a Binance base asset is a TradFi underlying (listed, or one we name). */
export function isTradfiBase(base: string): boolean {
  return known.has(base);
}

/** Search/watchlist subtitle name for a TradFi base, if we have one. */
export function tradfiName(base: string): string | undefined {
  return ENTRIES[base]?.name;
}

/** Display category: what the underlying is, defaulting to a stock. */
export function tradfiCategory(base: string): Kind {
  return ENTRIES[base]?.kind ?? "Stock";
}
