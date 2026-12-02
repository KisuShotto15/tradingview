/**
 * Finnhub: real-time US stock prices, straight from the browser.
 *
 * Yahoo's chart endpoint is the history source for stocks, but it is polled,
 * so a stock price moved every few seconds at best. Finnhub's free tier
 * streams every trade over a WebSocket and answers `/quote` with CORS open, so
 * both go browser → Finnhub with no Vercel Function in between (free of
 * invocations, like the journal gateway). Yahoo stays the source of bars.
 */
import { resolveSource } from "@/lib/symbols/source";
import { getFinnhubKey } from "./store";

export interface FinnhubTrade {
  price: number;
  /** Exchange timestamp, ms. */
  time: number;
}

/** Only plain US stocks: Finnhub has no index/future/macro tickers on the free tier. */
export function isFinnhubSymbol(symbol: string): boolean {
  const src = resolveSource(symbol);
  return src.kind === "yahoo" && src.entry.category === "Stock";
}

const prevCloseCache = new Map<string, number>();

/** Previous session's close, once a quote has been fetched for the symbol. */
export function finnhubPrevClose(symbol: string): number | undefined {
  return prevCloseCache.get(symbol.toUpperCase());
}

export function pctFromPrevClose(price: number, prevClose: number): number {
  return prevClose === 0 ? 0 : ((price - prevClose) / prevClose) * 100;
}

export interface FinnhubQuote {
  symbol: string;
  lastPrice: number;
  priceChangePercent: number;
}

/** Quotes for every stock that answers; a failing symbol drops only its own row. */
export async function fetchFinnhubQuotes(symbols: string[]): Promise<FinnhubQuote[]> {
  const key = getFinnhubKey();
  if (!key) return [];
  const results = await Promise.allSettled(
    symbols.map(async (symbol) => {
      const src = resolveSource(symbol);
      if (src.kind !== "yahoo") return null;
      const res = await fetch(
        `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(src.providerSymbol)}&token=${encodeURIComponent(key)}`,
      );
      if (!res.ok) return null;
      const q = (await res.json()) as { c?: number; pc?: number; dp?: number | null };
      // `c: 0` is Finnhub's answer for a symbol it does not know.
      if (!q.c || !Number.isFinite(q.c)) return null;
      if (q.pc) prevCloseCache.set(symbol.toUpperCase(), q.pc);
      return {
        symbol,
        lastPrice: q.c,
        priceChangePercent: q.pc ? pctFromPrevClose(q.c, q.pc) : (q.dp ?? 0),
      };
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
}

/** The free tier allows 50 symbols on one socket. */
const MAX_SUBS = 50;

class FinnhubWS {
  private ws: WebSocket | null = null;
  private key = "";
  private subs = new Map<string, Set<(t: FinnhubTrade) => void>>();
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** Subscribe to a symbol's trades; returns the unsubscribe function. */
  subscribe(symbol: string, cb: (t: FinnhubTrade) => void): () => void {
    const src = resolveSource(symbol);
    if (src.kind !== "yahoo") return () => {};
    const sym = src.providerSymbol;
    let set = this.subs.get(sym);
    if (!set) {
      if (this.subs.size >= MAX_SUBS) return () => {};
      set = new Set();
      this.subs.set(sym, set);
      this.send({ type: "subscribe", symbol: sym });
    }
    set.add(cb);
    this.ensure();
    return () => {
      const s = this.subs.get(sym);
      if (!s) return;
      s.delete(cb);
      if (s.size === 0) {
        this.subs.delete(sym);
        this.send({ type: "unsubscribe", symbol: sym });
        if (this.subs.size === 0) this.close();
      }
    };
  }

  private send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private ensure() {
    const key = getFinnhubKey();
    if (!key) return;
    if (this.ws && this.key !== key) this.close();
    if (this.ws || this.timer) return;
    this.key = key;
    const ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(key)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      for (const sym of this.subs.keys()) this.send({ type: "subscribe", symbol: sym });
    };
    ws.onmessage = (ev) => {
      let m: { type?: string; data?: { p: number; t: number; s: string }[] };
      try {
        m = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      if (m.type !== "trade" || !m.data) return;
      for (const d of m.data) {
        const set = this.subs.get(d.s);
        if (set) for (const cb of set) cb({ price: d.p, time: d.t });
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.subs.size === 0) return;
      const delay = Math.min(30_000, 1000 * 2 ** this.retry++);
      this.timer = setTimeout(() => {
        this.timer = null;
        this.ensure();
      }, delay);
    };
    ws.onerror = () => ws.close();
  }

  private close() {
    const ws = this.ws;
    this.ws = null;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    ws?.close();
  }
}

let instance: FinnhubWS | null = null;
export function getFinnhubWS(): FinnhubWS {
  return (instance ??= new FinnhubWS());
}

/** Convenience: trades for one symbol, a no-op without a key or for a non-stock. */
export function subscribeFinnhubTrades(
  symbol: string,
  cb: (t: FinnhubTrade) => void,
): () => void {
  if (!getFinnhubKey() || !isFinnhubSymbol(symbol)) return () => {};
  return getFinnhubWS().subscribe(symbol, cb);
}
