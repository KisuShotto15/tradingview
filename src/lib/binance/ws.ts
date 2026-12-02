import { WebsocketClient, DefaultLogger } from "binance";
import type { Candle, Timeframe } from "./types";
import { isPerp, cleanSym } from "./rest";
import { FeedStatusEmitter } from "@/lib/feed-status";

/**
 * Connection groups in the `binance` package. "main" is Spot. "usdm" is
 * USD-M futures: the package sends each futures stream to the route Binance
 * serves it on (kline, miniTicker and aggTrade on /market, bookTicker on
 * /public), so we only pass stream names.
 */
type ConnGroup = "main" | "usdm";

/** Keep the package quiet in the browser console; errors still surface. */
const quietLogger = { ...DefaultLogger, trace: () => {}, info: () => {} };

interface KlineMsg {
  stream: string;
  data: {
    e: string;
    E: number;
    s: string;
    k: {
      t: number;
      T: number;
      s: string;
      i: string;
      o: string;
      c: string;
      h: string;
      l: string;
      v: string;
      x: boolean;
    };
  };
}

interface MiniTickerMsg {
  stream: string;
  data: {
    e: string;
    E: number;
    s: string;
    c: string;
    o: string;
    h: string;
    l: string;
    v: string;
    q: string;
  };
}

interface BookTickerMsg {
  stream: string;
  data: {
    u: number;
    s: string;
    b: string;
    B: string;
    a: string;
    A: string;
  };
}

/**
 * A single executed trade. This is the fastest price Binance publishes: the
 * kline stream is sent on a fixed interval (250ms on futures, 1s on spot)
 * however busy the market is, so a chart driven by klines alone can never
 * move more often than that. TradingView's own last price comes from the
 * trade feed, which is why its number changes several times a second.
 */
interface AggTradeMsg {
  stream: string;
  data: {
    e: string;
    E: number;
    s: string;
    p: string;
    q: string;
    T: number;
    m: boolean;
  };
}

export interface Trade {
  /** Trade price. */
  price: number;
  /** Trade size, in the base asset. */
  qty: number;
  /** Trade time, in seconds. */
  time: number;
}

type WSMsg = KlineMsg | MiniTickerMsg | BookTickerMsg | AggTradeMsg;

export interface KlineSubscription {
  symbol: string;
  interval: Timeframe;
  onCandle: (c: Candle) => void;
}

/**
 * One Binance WS connection (either spot or futures). Multiplexed, with
 * reconnects, heartbeats and resubscribes handled by the `binance` package.
 */
class BinanceWSConn {
  private client: WebsocketClient | null = null;
  private klineSubs = new Map<string, KlineSubscription>();
  private tickerSubs = new Map<string, (m: MiniTickerMsg["data"]) => void>();
  private bookTickerSubs = new Map<string, (m: { bid: number; ask: number }) => void>();
  private tradeSubs = new Map<string, (t: Trade) => void>();
  readonly status = new FeedStatusEmitter();

  constructor(private group: ConnGroup, private symbolDecorator: (s: string) => string) {}

  /** Lazy: the socket opens with the first subscription. */
  private getClient(): WebsocketClient {
    if (this.client) return this.client;
    this.status.set("connecting");
    const client = new WebsocketClient({ beautify: false }, quietLogger);
    client.on("open", () => this.status.set("live"));
    client.on("reconnecting", () => this.status.set("connecting"));
    client.on("reconnected", () => this.status.set("live"));
    client.on("message", (msg) => {
      // The package unwraps combined-stream frames and tags each event with
      // the stream it came from, which is the key our handler maps use.
      const stream = (msg as { streamName?: string }).streamName;
      if (stream) this.dispatch({ stream, data: msg } as WSMsg);
    });
    this.client = client;
    return client;
  }

  private subscribe(streams: string[]) {
    this.getClient().subscribe(streams, this.group);
  }

  private unsubscribe(streams: string[]) {
    this.client?.unsubscribe(streams, this.group);
  }

  private dispatch(msg: WSMsg) {
    if (msg.stream.includes("@kline_")) {
      const sub = this.klineSubs.get(msg.stream);
      if (!sub) return;
      const k = (msg as KlineMsg).data.k;
      sub.onCandle({
        time: Math.floor(k.t / 1000),
        open: parseFloat(k.o),
        high: parseFloat(k.h),
        low: parseFloat(k.l),
        close: parseFloat(k.c),
        volume: parseFloat(k.v),
        isFinal: k.x,
      });
    } else if (msg.stream.includes("@miniTicker")) {
      const handler = this.tickerSubs.get(msg.stream);
      if (handler) handler((msg as MiniTickerMsg).data);
    } else if (msg.stream.includes("@aggTrade")) {
      const handler = this.tradeSubs.get(msg.stream);
      if (handler) {
        const d = (msg as AggTradeMsg).data;
        handler({
          price: parseFloat(d.p),
          qty: parseFloat(d.q),
          time: Math.floor(d.T / 1000),
        });
      }
    } else if (msg.stream.includes("@bookTicker")) {
      const handler = this.bookTickerSubs.get(msg.stream);
      if (handler) {
        const d = (msg as BookTickerMsg).data;
        handler({ bid: parseFloat(d.b), ask: parseFloat(d.a) });
      }
    }
  }

  subscribeKline(sub: KlineSubscription): () => void {
    const stream = `${cleanSym(sub.symbol).toLowerCase()}@kline_${sub.interval}`;
    this.klineSubs.set(stream, sub);
    this.subscribe([stream]);
    return () => {
      this.klineSubs.delete(stream);
      this.unsubscribe([stream]);
    };
  }

  subscribeMiniTickers(
    symbols: string[],
    onTick: (s: { symbol: string; close: number; open: number; pct: number }) => void,
  ): () => void {
    const streams = symbols.map(
      (s) => `${cleanSym(s).toLowerCase()}@miniTicker`,
    );
    streams.forEach((stream, i) => {
      const inputSym = symbols[i];
      this.tickerSubs.set(stream, (d) => {
        const close = parseFloat(d.c);
        const open = parseFloat(d.o);
        onTick({
          symbol: this.symbolDecorator(inputSym),
          close,
          open,
          pct: open === 0 ? 0 : ((close - open) / open) * 100,
        });
      });
    });
    this.subscribe(streams);
    return () => {
      streams.forEach((s) => this.tickerSubs.delete(s));
      this.unsubscribe(streams);
    };
  }

  /** Every executed trade on a symbol. See `AggTradeMsg` for why. */
  subscribeTrades(symbol: string, onTrade: (t: Trade) => void): () => void {
    const stream = `${cleanSym(symbol).toLowerCase()}@aggTrade`;
    this.tradeSubs.set(stream, onTrade);
    this.subscribe([stream]);
    return () => {
      this.tradeSubs.delete(stream);
      this.unsubscribe([stream]);
    };
  }

  subscribeBookTicker(
    symbol: string,
    onTick: (data: { bid: number; ask: number }) => void,
  ): () => void {
    const stream = `${cleanSym(symbol).toLowerCase()}@bookTicker`;
    this.bookTickerSubs.set(stream, onTick);
    this.subscribe([stream]);
    return () => {
      this.bookTickerSubs.delete(stream);
      this.unsubscribe([stream]);
    };
  }

  close() {
    this.client?.closeAll();
    this.client = null;
    this.status.set("down");
  }
}

/**
 * Public WS facade with two underlying connections (spot + futures). Routes
 * subscriptions by inspecting the symbol for the ".P" suffix.
 */
export class BinanceWS {
  private spot = new BinanceWSConn("main", (s) => s);
  private futures = new BinanceWSConn("usdm", (s) => s);

  connect() {
    // Lazy: connect on first subscription
  }

  /**
   * Feed status for one symbol. Spot and futures are separate sockets, so
   * "is the feed alive?" is only answerable per symbol, not per exchange.
   */
  statusFor(symbol: string): FeedStatusEmitter {
    return isPerp(symbol) ? this.futures.status : this.spot.status;
  }

  subscribeKline(sub: KlineSubscription): () => void {
    const conn = isPerp(sub.symbol) ? this.futures : this.spot;
    return conn.subscribeKline(sub);
  }

  subscribeMiniTickers(
    symbols: string[],
    onTick: (s: { symbol: string; close: number; open: number; pct: number }) => void,
  ): () => void {
    const spotSyms = symbols.filter((s) => !isPerp(s));
    const perpSyms = symbols.filter((s) => isPerp(s));
    const unsubs: (() => void)[] = [];
    if (spotSyms.length > 0)
      unsubs.push(this.spot.subscribeMiniTickers(spotSyms, onTick));
    if (perpSyms.length > 0)
      unsubs.push(this.futures.subscribeMiniTickers(perpSyms, onTick));
    return () => unsubs.forEach((u) => u());
  }

  subscribeTrades(symbol: string, onTrade: (t: Trade) => void): () => void {
    const conn = isPerp(symbol) ? this.futures : this.spot;
    return conn.subscribeTrades(symbol, onTrade);
  }

  subscribeBookTicker(
    symbol: string,
    onTick: (data: { bid: number; ask: number }) => void,
  ): () => void {
    const conn = isPerp(symbol) ? this.futures : this.spot;
    return conn.subscribeBookTicker(symbol, onTick);
  }

  close() {
    this.spot.close();
    this.futures.close();
  }
}

let singleton: BinanceWS | null = null;
export function getBinanceWS(): BinanceWS {
  if (typeof window === "undefined") return new BinanceWS();
  if (!singleton) singleton = new BinanceWS();
  return singleton;
}
