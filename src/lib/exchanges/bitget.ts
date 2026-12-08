import crypto from "node:crypto";
import type {
  AssetBalance,
  Order,
  OrderSide,
  OrderStatus,
  OrderType,
  Position,
  TimeInForce,
} from "@/lib/binance/trading-types";

/**
 * Bitget V2 REST helper (server-side), the third venue beside Binance and
 * Bybit. Like `bybit.ts` it signs requests and normalizes every response to
 * the shapes the Binance routes emit, so the client store and UI stay
 * exchange-agnostic.
 *
 * Signature: base64(HMAC_SHA256(secret, timestamp + METHOD + requestPath +
 * ("?" + query, when there is one) + body)), sent as ACCESS-SIGN beside
 * ACCESS-KEY / -TIMESTAMP / -PASSPHRASE. The passphrase is chosen by the user
 * when the key is created, so Bitget needs three secrets where the others
 * need two.
 *
 * Demo trading is the same host with a `paptrading: 1` header and the same
 * symbols and product types (checked against the public contracts endpoint).
 *
 * Perps are USDT-M (`USDT-FUTURES`, margin coin USDT). Bitget keeps TP/SL as
 * *plan orders*, not as fields of the position, so they come back through
 * `orders-plan-pending` mapped to reduceOnly STOP_MARKET / TAKE_PROFIT_MARKET
 * orders — the same shape Binance's TP/SL have — and their ids carry the plan
 * type (`plan:<planType>:<id>`), since cancelling one is a different endpoint.
 */

const HOST = "https://api.bitget.com";
const PRODUCT = "USDT-FUTURES";
const MARGIN_COIN = "USDT";

export interface BitgetCreds {
  apiKey: string;
  apiSecret: string;
  passphrase: string;
  testnet: boolean;
}

/** The exact string that gets HMAC-signed. Exposed for unit tests. */
export function bitgetPreSign(
  timestamp: string,
  method: string,
  path: string,
  query: string,
  body: string,
): string {
  return `${timestamp}${method.toUpperCase()}${path}${query ? `?${query}` : ""}${body}`;
}

export function bitgetSign(secret: string, prehash: string): string {
  return crypto.createHmac("sha256", secret).update(prehash).digest("base64");
}

/** Query string in insertion order; the signed string and the URL share it. */
export function bitgetQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .filter(([, v]) => v !== "" && v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

interface Envelope<T> {
  code: string;
  msg: string;
  data: T;
}

export class BitgetError extends Error {
  code: string;
  constructor(code: string, msg: string) {
    super(msg);
    this.code = code;
  }
}

function headers(creds: BitgetCreds, sign: string, timestamp: string): Record<string, string> {
  const h: Record<string, string> = {
    "ACCESS-KEY": creds.apiKey,
    "ACCESS-SIGN": sign,
    "ACCESS-TIMESTAMP": timestamp,
    "ACCESS-PASSPHRASE": creds.passphrase,
    "Content-Type": "application/json",
    locale: "en-US",
  };
  if (creds.testnet) h.paptrading = "1";
  return h;
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let env: Envelope<T>;
  try {
    env = JSON.parse(text) as Envelope<T>;
  } catch {
    throw new BitgetError(String(res.status), text.slice(0, 200) || `HTTP ${res.status}`);
  }
  if (env.code !== "00000") throw new BitgetError(env.code, env.msg || "Bitget error");
  return env.data;
}

async function bitgetGet<T>(
  creds: BitgetCreds,
  path: string,
  params: Record<string, string>,
): Promise<T> {
  const timestamp = Date.now().toString();
  const qs = bitgetQuery(params);
  const sign = bitgetSign(creds.apiSecret, bitgetPreSign(timestamp, "GET", path, qs, ""));
  const res = await fetch(`${HOST}${path}${qs ? `?${qs}` : ""}`, {
    headers: headers(creds, sign, timestamp),
    cache: "no-store",
  });
  return parse<T>(res);
}

async function bitgetPost<T>(
  creds: BitgetCreds,
  path: string,
  body: Record<string, unknown>,
): Promise<T> {
  const timestamp = Date.now().toString();
  const raw = JSON.stringify(body);
  const sign = bitgetSign(creds.apiSecret, bitgetPreSign(timestamp, "POST", path, "", raw));
  const res = await fetch(`${HOST}${path}`, {
    method: "POST",
    headers: headers(creds, sign, timestamp),
    body: raw,
    cache: "no-store",
  });
  return parse<T>(res);
}

/* ───────────────────────── pure mappers ───────────────────────── */

const num = (v: unknown): number => {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

export interface RawBitgetPosition {
  symbol: string;
  holdSide: string; // "long" | "short"
  total: string;
  openPriceAvg: string;
  markPrice: string;
  unrealizedPL: string;
  leverage: string;
  liquidationPrice: string;
  marginSize: string;
  marginMode: string; // "crossed" | "isolated"
  keepMarginRate?: string;
  takeProfit?: string;
  stopLoss?: string;
}

export function mapBitgetPosition(p: RawBitgetPosition): Position {
  const size = num(p.total);
  const positionAmt = p.holdSide === "short" ? -size : size;
  const entryPrice = num(p.openPriceAvg);
  const markPrice = num(p.markPrice);
  const leverage = num(p.leverage) || 1;
  const unrealizedProfit = num(p.unrealizedPL);
  const initialMargin = num(p.marginSize);
  const notional = Math.abs(positionAmt * markPrice);
  // ROI% = P&L over the margin behind the position, as Bitget shows it.
  const percentage = initialMargin > 0
    ? (unrealizedProfit / initialMargin) * 100
    : entryPrice > 0
      ? ((markPrice - entryPrice) / entryPrice) * 100 * leverage * (positionAmt >= 0 ? 1 : -1)
      : 0;
  return {
    symbol: p.symbol,
    positionAmt,
    entryPrice,
    markPrice,
    unrealizedProfit,
    percentage,
    leverage,
    side: positionAmt > 0 ? "LONG" : positionAmt < 0 ? "SHORT" : "BOTH",
    liquidationPrice: Math.max(0, num(p.liquidationPrice)),
    notional,
    initialMargin,
    maintMargin: num(p.keepMarginRate) * notional,
    marginType: p.marginMode === "isolated" ? "isolated" : "cross",
  };
}

export interface RawBitgetOrder {
  orderId: string;
  clientOid?: string;
  symbol: string;
  size: string;
  price?: string;
  baseVolume?: string;
  status?: string;
  side: string; // "buy" | "sell"
  tradeSide?: string; // "open" | "close" | "buy_single" ...
  posSide?: string; // "long" | "short" | "net"
  orderType: string; // "limit" | "market"
  force?: string;
  reduceOnly?: string; // "YES" | "NO"
  cTime?: string;
  uTime?: string;
}

function mapStatus(s: string | undefined): OrderStatus {
  switch (s) {
    case "partially_filled":
      return "PARTIALLY_FILLED";
    case "filled":
      return "FILLED";
    case "canceled":
    case "cancelled":
      return "CANCELED";
    default:
      return "NEW";
  }
}

function mapForce(f: string | undefined): TimeInForce {
  switch (f) {
    case "ioc":
      return "IOC";
    case "fok":
      return "FOK";
    case "post_only":
      return "GTX";
    default:
      return "GTC";
  }
}

/**
 * The direction an order trades, BUY or SELL. In hedge mode Bitget names a
 * closing order after the position it closes (closing a long is `side: buy,
 * tradeSide: close`), which is the opposite of the direction it trades, and
 * the opposite of what every other venue and this app's UI mean by side.
 */
export function bitgetDirection(side: string, tradeSide?: string, posSide?: string): OrderSide {
  if (tradeSide === "close" && (posSide === "long" || posSide === "short")) {
    return posSide === "long" ? "SELL" : "BUY";
  }
  if (tradeSide === "close") return side === "buy" ? "SELL" : "BUY";
  return side === "sell" ? "SELL" : "BUY";
}

export function mapBitgetOrder(o: RawBitgetOrder, isPerp: boolean): Order {
  const closing = o.tradeSide === "close";
  return {
    orderId: o.orderId,
    clientOrderId: o.clientOid ?? "",
    symbol: o.symbol,
    side: isPerp ? bitgetDirection(o.side, o.tradeSide, o.posSide) : o.side === "sell" ? "SELL" : "BUY",
    type: o.orderType === "market" ? "MARKET" : "LIMIT",
    status: mapStatus(o.status),
    price: num(o.price),
    origQty: num(o.size),
    executedQty: num(o.baseVolume),
    timeInForce: mapForce(o.force),
    time: num(o.cTime),
    updateTime: num(o.uTime) || num(o.cTime),
    reduceOnly: o.reduceOnly === "YES" || closing,
    isPerp,
  };
}

export interface RawBitgetPlanOrder {
  orderId: string;
  clientOid?: string;
  symbol: string;
  planType: string; // "normal_plan" | "pos_profit" | "pos_loss" | "profit_plan" | "loss_plan" | ...
  triggerPrice: string;
  price?: string;
  executePrice?: string;
  size?: string;
  side: string;
  tradeSide?: string;
  posSide?: string;
  orderType?: string;
  reduceOnly?: string;
  planStatus?: string;
  cTime?: string;
  uTime?: string;
}

/** The cancel endpoint's `planType` for a listed plan order. */
export function cancelPlanType(planType: string): string {
  return planType === "normal_plan" || planType === "track_plan" ? planType : "profit_loss";
}

export function encodePlanId(planType: string, orderId: string): string {
  return `plan:${cancelPlanType(planType)}:${orderId}`;
}

export function decodePlanId(id: string): { planType: string; orderId: string } | null {
  const m = /^plan:([a-z_]+):(.+)$/.exec(id);
  return m ? { planType: m[1], orderId: m[2] } : null;
}

const isProfit = (t: string) => t === "pos_profit" || t === "profit_plan";
const isLoss = (t: string) => t === "pos_loss" || t === "loss_plan" || t === "moving_plan";

/**
 * A plan order as the app's `Order`. A TP/SL plan closes a position, so its
 * direction is the opposite of the position it guards (`posSide`); a normal
 * plan is an entry or exit at a trigger, typed STOP_MARKET (or STOP for a
 * limit plan).
 */
export function mapBitgetPlanOrder(o: RawBitgetPlanOrder): Order {
  const tpsl = isProfit(o.planType) || isLoss(o.planType);
  let side: OrderSide;
  if (tpsl && (o.posSide === "long" || o.posSide === "short")) {
    side = o.posSide === "long" ? "SELL" : "BUY";
  } else {
    side = bitgetDirection(o.side, o.tradeSide, o.posSide);
  }
  const limit = o.orderType === "limit";
  const type: OrderType = isProfit(o.planType)
    ? "TAKE_PROFIT_MARKET"
    : isLoss(o.planType)
      ? "STOP_MARKET"
      : limit
        ? "STOP"
        : "STOP_MARKET";
  return {
    orderId: encodePlanId(o.planType, o.orderId),
    clientOrderId: o.clientOid ?? "",
    symbol: o.symbol,
    side,
    type,
    status: "NEW",
    price: limit ? num(o.executePrice ?? o.price) : 0,
    origQty: num(o.size),
    executedQty: 0,
    stopPrice: num(o.triggerPrice) || undefined,
    timeInForce: "GTC",
    time: num(o.cTime),
    updateTime: num(o.uTime) || num(o.cTime),
    reduceOnly: tpsl || o.reduceOnly === "YES" || o.tradeSide === "close",
    isPerp: true,
  };
}

export interface RawBitgetFuturesAccount {
  marginCoin: string;
  available: string;
  accountEquity?: string;
  usdtEquity?: string;
  crossedMaxAvailable?: string;
  locked?: string;
}

export function mapBitgetFuturesBalance(list: RawBitgetFuturesAccount[]): AssetBalance[] {
  return list
    .map((a) => {
      const free = num(a.crossedMaxAvailable) || num(a.available);
      const equity = num(a.accountEquity) || num(a.usdtEquity) || free;
      return { asset: a.marginCoin, free, locked: Math.max(0, equity - free) };
    })
    .filter((b) => b.free > 0 || b.locked > 0);
}

export interface RawBitgetSpotAsset {
  coin: string;
  available: string;
  frozen?: string;
  locked?: string;
}

export function mapBitgetSpotBalance(list: RawBitgetSpotAsset[]): AssetBalance[] {
  return list
    .map((a) => ({
      asset: a.coin.toUpperCase(),
      free: num(a.available),
      locked: num(a.frozen) + num(a.locked),
    }))
    .filter((b) => b.free > 0 || b.locked > 0);
}

export interface RawBitgetContract {
  symbol: string;
  symbolStatus: string;
  pricePlace: string;
  priceEndStep: string;
  volumePlace: string;
  sizeMultiplier: string;
  minTradeNum: string;
  minTradeUSDT: string;
}

export function mapBitgetContract(c: RawBitgetContract) {
  const pricePrecision = Math.max(0, Math.round(num(c.pricePlace)));
  const tickSize = (num(c.priceEndStep) || 1) / 10 ** pricePrecision;
  const quantityPrecision = Math.max(0, Math.round(num(c.volumePlace)));
  const stepSize = num(c.sizeMultiplier) || 1 / 10 ** quantityPrecision;
  return {
    symbol: c.symbol,
    status: c.symbolStatus === "normal" ? "TRADING" : c.symbolStatus,
    pricePrecision,
    quantityPrecision,
    tickSize,
    stepSize,
    minNotional: num(c.minTradeUSDT) || 5,
  };
}

/**
 * The fields a futures order takes for its side in each position mode.
 * One-way: the trading direction, plus `reduceOnly`. Hedge: `tradeSide` says
 * open or close, and a close is named after the position it closes — so
 * closing a long (a SELL) is `side: buy`.
 */
export function bitgetSideFields(
  side: OrderSide,
  reduceOnly: boolean,
  hedge: boolean,
): Record<string, string> {
  if (!hedge) {
    return { side: side === "SELL" ? "sell" : "buy", ...(reduceOnly ? { reduceOnly: "YES" } : {}) };
  }
  if (reduceOnly) return { side: side === "SELL" ? "buy" : "sell", tradeSide: "close" };
  return { side: side === "SELL" ? "sell" : "buy", tradeSide: "open" };
}

/**
 * `holdSide` of a position TP/SL: the position it guards. Hedge mode names it
 * long/short; one-way names it by the position's direction, buy/sell.
 */
export function bitgetHoldSide(closingSide: OrderSide, hedge: boolean): string {
  const long = closingSide === "SELL";
  if (hedge) return long ? "long" : "short";
  return long ? "buy" : "sell";
}

/* ───────────────────── high-level operations ───────────────────── */

const futuresScope = { productType: PRODUCT, marginCoin: MARGIN_COIN };

export async function bitgetGetBalance(creds: BitgetCreds, isPerp: boolean): Promise<AssetBalance[]> {
  if (isPerp) {
    const list = await bitgetGet<RawBitgetFuturesAccount[]>(creds, "/api/v2/mix/account/accounts", {
      productType: PRODUCT,
    });
    return mapBitgetFuturesBalance(list ?? []);
  }
  const list = await bitgetGet<RawBitgetSpotAsset[]>(creds, "/api/v2/spot/account/assets", {});
  return mapBitgetSpotBalance(list ?? []);
}

export async function bitgetGetPositions(creds: BitgetCreds, symbol: string): Promise<Position[]> {
  const list = await bitgetGet<RawBitgetPosition[]>(creds, "/api/v2/mix/position/all-position", futuresScope);
  return (list ?? [])
    .filter((p) => num(p.total) !== 0 && (!symbol || p.symbol === symbol))
    .map(mapBitgetPosition);
}

export async function bitgetGetOrders(
  creds: BitgetCreds,
  isPerp: boolean,
  symbol: string,
): Promise<Order[]> {
  if (!isPerp) {
    const list = await bitgetGet<RawBitgetOrder[]>(creds, "/api/v2/spot/trade/unfilled-orders", {
      ...(symbol ? { symbol } : {}),
    });
    return (list ?? []).map((o) => mapBitgetOrder(o, false));
  }
  const scope = { productType: PRODUCT, ...(symbol ? { symbol } : {}) };
  const [open, tpsl, plans] = await Promise.all([
    bitgetGet<{ entrustedList: RawBitgetOrder[] | null }>(creds, "/api/v2/mix/order/orders-pending", scope),
    bitgetGet<{ entrustedList: RawBitgetPlanOrder[] | null }>(creds, "/api/v2/mix/order/orders-plan-pending", {
      ...scope,
      planType: "profit_loss",
    }),
    bitgetGet<{ entrustedList: RawBitgetPlanOrder[] | null }>(creds, "/api/v2/mix/order/orders-plan-pending", {
      ...scope,
      planType: "normal_plan",
    }),
  ]);
  return [
    ...(open?.entrustedList ?? []).map((o) => mapBitgetOrder(o, true)),
    ...(tpsl?.entrustedList ?? []).map(mapBitgetPlanOrder),
    ...(plans?.entrustedList ?? []).map(mapBitgetPlanOrder),
  ];
}

interface BitgetSymbolAccount {
  marginMode: string; // "crossed" | "isolated"
  posMode: string; // "one_way_mode" | "hedge_mode"
}

async function symbolAccount(creds: BitgetCreds, symbol: string): Promise<BitgetSymbolAccount> {
  const a = await bitgetGet<BitgetSymbolAccount>(creds, "/api/v2/mix/account/account", {
    symbol,
    ...futuresScope,
  });
  return { marginMode: a?.marginMode || "crossed", posMode: a?.posMode || "one_way_mode" };
}

export async function bitgetGetContractPublic(symbol: string) {
  const res = await fetch(
    `${HOST}/api/v2/mix/market/contracts?${bitgetQuery({ productType: PRODUCT, symbol })}`,
    { next: { revalidate: 3600 } },
  );
  const list = await parse<RawBitgetContract[]>(res);
  const c = list?.[0];
  if (!c) throw new BitgetError("-1", "Symbol not found");
  return mapBitgetContract(c);
}

export interface BitgetPlaceArgs {
  isPerp: boolean;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: string;
  price?: string;
  stopPrice?: string;
  reduceOnly?: boolean;
  timeInForce?: TimeInForce;
  takeProfit?: string;
  stopLoss?: string;
}

function force(tif: TimeInForce | undefined): string {
  switch (tif) {
    case "IOC":
      return "ioc";
    case "FOK":
      return "fok";
    case "GTX":
      return "post_only";
    default:
      return "gtc";
  }
}

const isTrigger = (t: OrderType) =>
  t === "STOP" || t === "STOP_MARKET" || t === "STOP_LIMIT" || t === "TAKE_PROFIT" || t === "TAKE_PROFIT_MARKET";

export async function bitgetPlaceOrder(creds: BitgetCreds, a: BitgetPlaceArgs) {
  if (!a.isPerp) return bitgetPlaceSpot(creds, a);

  const acct = await symbolAccount(creds, a.symbol);
  const hedge = acct.posMode === "hedge_mode";

  if (isTrigger(a.type)) {
    if (!a.stopPrice) throw new BitgetError("-1", "Trigger price required");
    // A reduce-only trigger is a TP or SL on the position: Bitget's own
    // position TP/SL, which closes whatever size the position has.
    if (a.reduceOnly && (a.type === "STOP_MARKET" || a.type === "TAKE_PROFIT_MARKET")) {
      return bitgetPost<{ orderId: string }>(creds, "/api/v2/mix/order/place-tpsl-order", {
        ...futuresScope,
        symbol: a.symbol,
        planType: a.type === "TAKE_PROFIT_MARKET" ? "pos_profit" : "pos_loss",
        triggerPrice: a.stopPrice,
        triggerType: "mark_price",
        holdSide: bitgetHoldSide(a.side, hedge),
      });
    }
    const limit = !!a.price && (a.type === "STOP" || a.type === "STOP_LIMIT" || a.type === "TAKE_PROFIT");
    return bitgetPost<{ orderId: string }>(creds, "/api/v2/mix/order/place-plan-order", {
      ...futuresScope,
      planType: "normal_plan",
      symbol: a.symbol,
      marginMode: acct.marginMode,
      size: a.quantity,
      triggerPrice: a.stopPrice,
      triggerType: "mark_price",
      orderType: limit ? "limit" : "market",
      ...(limit ? { price: a.price } : {}),
      ...bitgetSideFields(a.side, !!a.reduceOnly, hedge),
    });
  }

  const limit = a.type === "LIMIT";
  const body: Record<string, unknown> = {
    ...futuresScope,
    symbol: a.symbol,
    marginMode: acct.marginMode,
    size: a.quantity,
    orderType: limit ? "limit" : "market",
    ...bitgetSideFields(a.side, !!a.reduceOnly, hedge),
  };
  if (limit) {
    if (!a.price) throw new BitgetError("-1", "Limit price required");
    body.price = a.price;
    body.force = force(a.timeInForce);
  }
  if (!a.reduceOnly) {
    if (a.takeProfit) body.presetStopSurplusPrice = a.takeProfit;
    if (a.stopLoss) body.presetStopLossPrice = a.stopLoss;
  }
  return bitgetPost<{ orderId: string }>(creds, "/api/v2/mix/order/place-order", body);
}

async function bitgetPlaceSpot(creds: BitgetCreds, a: BitgetPlaceArgs) {
  if (isTrigger(a.type)) throw new BitgetError("-1", "Trigger orders are not supported on Bitget spot here");
  const limit = a.type === "LIMIT";
  let size = a.quantity;
  // A spot market buy is sized in the quote coin on Bitget; the app sizes in
  // the base coin, so convert at the last price.
  if (!limit && a.side === "BUY") {
    const res = await fetch(`${HOST}/api/v2/spot/market/tickers?${bitgetQuery({ symbol: a.symbol })}`, {
      cache: "no-store",
    });
    const t = await parse<{ lastPr: string }[]>(res);
    const last = num(t?.[0]?.lastPr);
    if (!last) throw new BitgetError("-1", "No price for market buy");
    size = (num(a.quantity) * last).toFixed(6);
  }
  return bitgetPost<{ orderId: string }>(creds, "/api/v2/spot/trade/place-order", {
    symbol: a.symbol,
    side: a.side === "SELL" ? "sell" : "buy",
    orderType: limit ? "limit" : "market",
    force: force(a.timeInForce),
    size,
    ...(limit && a.price ? { price: a.price } : {}),
  });
}

export async function bitgetCancelOrder(
  creds: BitgetCreds,
  isPerp: boolean,
  symbol: string,
  orderId: string | number,
) {
  const id = String(orderId);
  if (!isPerp) {
    return bitgetPost(creds, "/api/v2/spot/trade/cancel-order", { symbol, orderId: id });
  }
  const plan = decodePlanId(id);
  if (plan) {
    return bitgetPost(creds, "/api/v2/mix/order/cancel-plan-order", {
      ...futuresScope,
      symbol,
      planType: plan.planType,
      orderIdList: [{ orderId: plan.orderId }],
    });
  }
  return bitgetPost(creds, "/api/v2/mix/order/cancel-order", { ...futuresScope, symbol, orderId: id });
}

/**
 * The TP (or SL) plan orders that guard one position, split into Bitget's
 * position-level one (`pos_profit` / `pos_loss`, at most one, closes the whole
 * position) and any others (partial `profit_plan` / `loss_plan`). In hedge
 * mode a symbol holds a long and a short, told apart by `posSide`.
 */
export function pickTpSlOrders(
  list: RawBitgetPlanOrder[],
  kind: "tp" | "sl",
  hedge: boolean,
  long: boolean,
): { position: RawBitgetPlanOrder | null; others: RawBitgetPlanOrder[] } {
  const own = list.filter(
    (o) =>
      (kind === "tp" ? isProfit(o.planType) : isLoss(o.planType) && o.planType !== "moving_plan") &&
      (!hedge || !o.posSide || o.posSide === (long ? "long" : "short")),
  );
  const posType = kind === "tp" ? "pos_profit" : "pos_loss";
  const position = own.find((o) => o.planType === posType) ?? null;
  return { position, others: own.filter((o) => o !== position) };
}

/**
 * Set, move or clear an open position's TP and/or SL (`undefined` leaves one
 * alone, `null` clears it). Bitget keeps one position-level TP and SL, and
 * placing a second while one stands is refused, so an existing one is moved
 * in place (`modify-tpsl-order`) rather than cancelled and placed again; the
 * generic cancel-and-replace used to fail there without a word, and the line
 * went back to where it was.
 */
export async function bitgetSetPositionTpSl(
  creds: BitgetCreds,
  symbol: string,
  opts: { tp?: number | null; sl?: number | null; long: boolean },
) {
  const acct = await symbolAccount(creds, symbol);
  const hedge = acct.posMode === "hedge_mode";
  const listed = await bitgetGet<{ entrustedList: RawBitgetPlanOrder[] | null }>(
    creds,
    "/api/v2/mix/order/orders-plan-pending",
    { productType: PRODUCT, symbol, planType: "profit_loss" },
  );
  const list = listed?.entrustedList ?? [];
  const cancel = async (orders: RawBitgetPlanOrder[]) => {
    if (orders.length === 0) return;
    await bitgetPost(creds, "/api/v2/mix/order/cancel-plan-order", {
      ...futuresScope,
      symbol,
      planType: "profit_loss",
      orderIdList: orders.map((o) => ({ orderId: o.orderId })),
    });
  };
  for (const kind of ["tp", "sl"] as const) {
    const value = kind === "tp" ? opts.tp : opts.sl;
    if (value === undefined) continue;
    const { position, others } = pickTpSlOrders(list, kind, hedge, opts.long);
    if (value === null || !(value > 0)) {
      await cancel(position ? [position, ...others] : others);
      continue;
    }
    await cancel(others);
    if (position) {
      try {
        await bitgetPost(creds, "/api/v2/mix/order/modify-tpsl-order", {
          ...futuresScope,
          symbol,
          orderId: position.orderId,
          triggerPrice: String(value),
          triggerType: "mark_price",
          size: "",
        });
        continue;
      } catch {
        // Fall back to replacing it.
        await cancel([position]);
      }
    }
    await bitgetPost(creds, "/api/v2/mix/order/place-tpsl-order", {
      ...futuresScope,
      symbol,
      planType: kind === "tp" ? "pos_profit" : "pos_loss",
      triggerPrice: String(value),
      triggerType: "mark_price",
      holdSide: bitgetHoldSide(opts.long ? "SELL" : "BUY", hedge),
    });
  }
  return { ok: true };
}

export async function bitgetSetLeverage(creds: BitgetCreds, symbol: string, leverage: number) {
  const body = { ...futuresScope, symbol, leverage: String(leverage) };
  try {
    return await bitgetPost(creds, "/api/v2/mix/account/set-leverage", body);
  } catch (e) {
    // An isolated hedge-mode symbol keeps one leverage per side and asks for
    // `holdSide`; set both, so the setting reads the same as on other venues.
    const acct = await symbolAccount(creds, symbol).catch(() => null);
    if (!acct || acct.marginMode !== "isolated" || acct.posMode !== "hedge_mode") throw e;
    await bitgetPost(creds, "/api/v2/mix/account/set-leverage", { ...body, holdSide: "long" });
    return bitgetPost(creds, "/api/v2/mix/account/set-leverage", { ...body, holdSide: "short" });
  }
}
