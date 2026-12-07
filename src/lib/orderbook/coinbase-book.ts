/**
 * A local copy of Coinbase's order book from its public `level2_batch`
 * channel (`wss://ws-feed.exchange.coinbase.com`, no key needed): the first
 * message is the whole book (`snapshot`), every later one a batch of changes
 * (`l2update`) where a size of 0 removes the level. Unlike Binance there are
 * no sequence ids to check; a dropped socket is answered by a new snapshot on
 * the next subscribe.
 *
 * Pure: no sockets, no timers, so it is tested on its own.
 */

export interface CoinbaseSnapshot {
  type: "snapshot";
  product_id: string;
  bids: Array<[string, string]>;
  asks: Array<[string, string]>;
}

export interface CoinbaseUpdate {
  type: "l2update";
  product_id: string;
  /** [side, price, new size]; side is "buy" (bid) or "sell" (ask). */
  changes: Array<[string, string, string]>;
}

export class CoinbaseBook {
  readonly bids = new Map<number, number>();
  readonly asks = new Map<number, number>();
  ready = false;

  /** Applies one message; anything that is not book data is ignored. */
  handle(msg: unknown): void {
    const m = msg as { type?: string };
    if (m?.type === "snapshot") this.loadSnapshot(m as CoinbaseSnapshot);
    else if (m?.type === "l2update" && this.ready) this.applyUpdate(m as CoinbaseUpdate);
  }

  loadSnapshot(s: CoinbaseSnapshot): void {
    this.bids.clear();
    this.asks.clear();
    for (const [p, q] of s.bids ?? []) set(this.bids, p, q);
    for (const [p, q] of s.asks ?? []) set(this.asks, p, q);
    this.ready = true;
  }

  applyUpdate(u: CoinbaseUpdate): void {
    for (const [side, p, q] of u.changes ?? []) {
      if (side === "buy") set(this.bids, p, q);
      else if (side === "sell") set(this.asks, p, q);
    }
  }

  reset(): void {
    this.bids.clear();
    this.asks.clear();
    this.ready = false;
  }
}

function set(side: Map<number, number>, p: string, q: string): void {
  const price = Number(p);
  const qty = Number(q);
  if (!Number.isFinite(price) || !Number.isFinite(qty)) return;
  if (qty <= 0) side.delete(price);
  else side.set(price, qty);
}

/** The Coinbase product a Binance spot symbol is combined with, if any. */
export function coinbaseProductFor(symbol: string): string | null {
  // BTC only for now, like the indicator. USDT and USD are summed as one
  // currency, the way aggregated books treat a stablecoin.
  return symbol === "BTCUSDT" ? "BTC-USD" : null;
}
