/**
 * A local copy of an exchange order book, kept from a REST snapshot plus the
 * diff stream, following Binance's documented procedure for spot
 * (`<symbol>@depth`): buffer the stream, fetch the snapshot, drop every event
 * the snapshot already contains, and from then on each event must start
 * exactly where the previous one ended (`U === lastUpdateId + 1`), or the copy
 * has a hole in it and has to be rebuilt from a new snapshot.
 *
 * Pure: no sockets, no timers, so it is tested on its own.
 */

export type Level = [string, string];

export interface DepthSnapshot {
  lastUpdateId: number;
  bids: Level[];
  asks: Level[];
}

export interface DepthDiff {
  /** First update id in the event. */
  U: number;
  /** Final update id in the event. */
  u: number;
  b: Level[];
  a: Level[];
}

/** What applying an event did: used, already in the snapshot, or a hole. */
export type ApplyResult = "applied" | "stale" | "gap";

export class LocalBook {
  readonly bids = new Map<number, number>();
  readonly asks = new Map<number, number>();
  lastUpdateId = -1;
  /** False until the first event after the snapshot has been bridged. */
  private bridged = false;

  get ready(): boolean {
    return this.lastUpdateId >= 0;
  }

  loadSnapshot(s: DepthSnapshot): void {
    this.bids.clear();
    this.asks.clear();
    setLevels(this.bids, s.bids);
    setLevels(this.asks, s.asks);
    this.lastUpdateId = s.lastUpdateId;
    this.bridged = false;
  }

  apply(d: DepthDiff): ApplyResult {
    if (!this.ready) return "gap";
    if (d.u <= this.lastUpdateId) return "stale";
    if (!this.bridged) {
      // The first event used must straddle the snapshot.
      if (d.U > this.lastUpdateId + 1) return "gap";
      this.bridged = true;
    } else if (d.U !== this.lastUpdateId + 1) {
      return "gap";
    }
    setLevels(this.bids, d.b);
    setLevels(this.asks, d.a);
    this.lastUpdateId = d.u;
    return "applied";
  }

  reset(): void {
    this.bids.clear();
    this.asks.clear();
    this.lastUpdateId = -1;
    this.bridged = false;
  }

  bestBid(): number | null {
    let best: number | null = null;
    for (const p of this.bids.keys()) if (best === null || p > best) best = p;
    return best;
  }

  bestAsk(): number | null {
    let best: number | null = null;
    for (const p of this.asks.keys()) if (best === null || p < best) best = p;
    return best;
  }
}

/** A quantity of 0 removes the level; removing one we never had is normal. */
function setLevels(side: Map<number, number>, levels: Level[]): void {
  for (const [p, q] of levels) {
    const price = Number(p);
    const qty = Number(q);
    if (!Number.isFinite(price) || !Number.isFinite(qty)) continue;
    if (qty <= 0) side.delete(price);
    else side.set(price, qty);
  }
}
