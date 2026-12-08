import { NextResponse } from "next/server";
import { bybitSetTradingStop, BybitError } from "@/lib/exchanges/bybit";
import { bitgetSetPositionTpSl, BitgetError } from "@/lib/exchanges/bitget";
import { requireSession } from "@/lib/supabase/require-session";

/**
 * POST /api/trade/trading-stop
 *
 * Bybit exposes TP/SL as attributes of the position itself (not reduceOnly
 * orders like Binance). This route sets/clears them via /v5/position/trading-stop.
 * Bitget's position TP/SL goes through here too (`exchange: "bitget"`), since
 * an existing one has to be modified in place. Binance handles TP/SL through
 * the normal order route.
 */
interface Body {
  apiKey: string;
  apiSecret: string;
  testnet?: boolean;
  symbol: string;
  tp?: number | null;
  sl?: number | null;
  positionIdx?: number;
  exchange?: string;
  apiPassphrase?: string;
  /** Bitget: whether the position is a long. */
  long?: boolean;
}

export async function POST(req: Request) {
  const denied = await requireSession();
  if (denied) return denied;

  try {
    const { apiKey, apiSecret, testnet, symbol, tp, sl, positionIdx, exchange, apiPassphrase, long } =
      (await req.json()) as Body;
    if (!apiKey || !apiSecret || !symbol) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
    }
    if (exchange === "bitget") {
      try {
        const result = await bitgetSetPositionTpSl(
          { apiKey, apiSecret, passphrase: apiPassphrase ?? "", testnet: !!testnet },
          symbol,
          { tp, sl, long: long !== false },
        );
        return NextResponse.json(result);
      } catch (e) {
        const code = e instanceof BitgetError ? e.code : -1;
        return NextResponse.json({ msg: e instanceof Error ? e.message : String(e), code }, { status: 400 });
      }
    }
    const result = await bybitSetTradingStop(
      { apiKey, apiSecret, testnet: !!testnet },
      symbol,
      { tp, sl, positionIdx },
    );
    return NextResponse.json(result);
  } catch (e) {
    const code = e instanceof BybitError ? e.code : -1;
    return NextResponse.json({ msg: String(e), code }, { status: 400 });
  }
}
