/**
 * Public instrument metadata (tick size, lot step, minimum notional) for the
 * Bybit and Bitget charts, used by `/api/trade/exchange-info` for the price
 * axis's precision. No credentials: orders go through the trade journal,
 * which holds the keys (see `src/lib/journal/exec.ts`).
 */

const num = (v: unknown): number => {
  const n = parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

/** Decimals a step size carries (0.001 → 3, 1e-7 → 7). */
function decimals(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const s = step.toString();
  if (s.includes("e-")) return parseInt(s.split("e-")[1], 10);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

export interface RawBybitInstrument {
  symbol: string;
  status: string;
  priceFilter: { tickSize: string };
  lotSizeFilter: { qtyStep: string; minOrderQty: string; minNotionalValue?: string };
}

export function mapBybitInstrument(i: RawBybitInstrument) {
  const tickSize = num(i.priceFilter.tickSize) || 0.01;
  const stepSize = num(i.lotSizeFilter.qtyStep) || 0.001;
  return {
    symbol: i.symbol,
    status: i.status,
    pricePrecision: decimals(tickSize),
    quantityPrecision: decimals(stepSize),
    tickSize,
    stepSize,
    minNotional: num(i.lotSizeFilter.minNotionalValue) || 5,
  };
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

/** Bybit `/v5/market/instruments-info` (linear perps or spot). */
export async function bybitGetInstrumentPublic(testnet: boolean, isPerp: boolean, symbol: string) {
  const host = testnet ? "https://api-testnet.bybit.com" : "https://api.bybit.com";
  const qs = new URLSearchParams({ category: isPerp ? "linear" : "spot", symbol });
  const res = await fetch(`${host}/v5/market/instruments-info?${qs}`, { next: { revalidate: 3600 } });
  const env = (await res.json()) as { retCode: number; retMsg: string; result: { list?: RawBybitInstrument[] } };
  if (env.retCode !== 0) throw new Error(env.retMsg || "Bybit error");
  const inst = env.result?.list?.[0];
  if (!inst) throw new Error("Symbol not found");
  return mapBybitInstrument(inst);
}

/** Bitget `/api/v2/mix/market/contracts` (USDT-M perps). */
export async function bitgetGetContractPublic(symbol: string) {
  const qs = new URLSearchParams({ productType: "USDT-FUTURES", symbol });
  const res = await fetch(`https://api.bitget.com/api/v2/mix/market/contracts?${qs}`, {
    next: { revalidate: 3600 },
  });
  const text = await res.text();
  let env: { code: string; msg: string; data: RawBitgetContract[] };
  try {
    env = JSON.parse(text);
  } catch {
    throw new Error(text.slice(0, 200) || `HTTP ${res.status}`);
  }
  if (env.code !== "00000") throw new Error(env.msg || "Bitget error");
  const c = env.data?.[0];
  if (!c) throw new Error("Symbol not found");
  return mapBitgetContract(c);
}
