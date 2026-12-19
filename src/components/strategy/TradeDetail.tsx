"use client";

import { LineChart } from "lucide-react";
import { formatPrice } from "@/lib/format";
import type { EntryRule, Trade } from "@/lib/strategy/vwap-reversion";
import { cn } from "@/lib/utils";
import { fmtDate, fmtR, fmtTime, fmtUsd, levelName, reasonText, rTone } from "./strategy-format";

/**
 * One trade, read the way the trader reviews his own: why it went in, how it
 * came out, and what it did in between.
 */
export function TradeDetail({
  trade: t,
  onShow,
  riskUsd,
  entryRule = "first_close",
}: {
  trade: Trade;
  /** How the variant this trade belongs to confirms its entries. */
  entryRule?: EntryRule;
  onShow?: () => void;
  /** Money figures are shown at this fixed risk, so they stay readable after the compounding account has shrunk. */
  riskUsd: number;
}) {
  const long = t.side === "long";
  const k = t.riskUsd > 0 ? riskUsd / t.riskUsd : 1;
  // From the stop distance, as the engine sizes it: the stored size is rounded
  // and reads 0 once the compounding account is nearly gone.
  const fixedSize = riskUsd / Math.abs(t.entry - t.stop);
  const band = `band ${t.depth}`;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className={cn("text-sm font-semibold", long ? "text-tv-green" : "text-tv-red")}>{long ? "Long" : "Short"}</span>
        <span className="tabular-nums text-tv-text-muted">
          {fmtDate(t.entryTime)} · {fmtTime(t.entryTime)}
        </span>
        <span className={cn("ml-auto text-sm font-semibold tabular-nums", rTone(t.r))}>{fmtR(t.r)}</span>
      </div>

      {t.signalClose != null && (
        <Block title="Signal">
          <Line k="Read on" v="Binance BTCUSDT.P chart" />
          <Line k="Binance close" v={`${formatPrice(t.signalClose)}, filled at ${formatPrice(t.entry)} on Bitget`} />
        </Block>
      )}

      <Block title="Why it entered">
        {t.entryKind === "pdn" || t.entryKind === "pdr" || t.entryKind === "pdb" ? (
          <>
            <Line
              k="Setup"
              v={
                t.entryKind === "pdn"
                  ? `Rejection: came near the previous day's ${long ? "low" : "high"} without taking it and closed ${long ? "up" : "down"}`
                  : t.entryKind === "pdr"
                    ? `Sweep: took the previous day's ${long ? "low" : "high"} and closed back ${long ? "over" : "under"} it`
                    : `Breakout: closed ${long ? "over the previous day's high" : "under the previous day's low"}`
              }
            />
            {t.structPrice != null && <Line k={(t.entryKind === "pdb" ? long : !long) ? "Previous day's high" : "Previous day's low"} v={formatPrice(t.structPrice)} />}
            <Line k="Entry" v={`${formatPrice(t.entry)} at ${fmtTime(t.entryTime)}`} />
          </>
        ) : t.entryKind === "amd" ? (
          <>
            <Line k="Setup" v={`AMD: swept a structure ${long ? "low" : "high"} and closed back ${long ? "over" : "under"} it`} />
            {t.structPrice != null && t.structTime != null && <Line k={`Structure ${long ? "low" : "high"}`} v={`${formatPrice(t.structPrice)} at ${fmtTime(t.structTime)}`} />}
            <Line k="Sweep" v={`traded ${long ? "under" : "over"} it at ${fmtTime(t.extremeTime)}, closed back at ${fmtTime(t.reentryTime)}`} />
            {t.stopVolTime != null && <Line k="Stopping volume" v={`bar at ${fmtTime(t.stopVolTime)}`} />}
            <Line k="Entry" v={`${formatPrice(t.entry)} at ${fmtTime(t.entryTime)}`} />
          </>
        ) : t.entryKind && t.entryKind !== "reversion" ? (
          <>
            <Line k="Entry type" v={t.entryKind === "band_jump" ? "Momentum: jumped a whole band in one bar" : "Momentum: broke the VWAP with a strong body"} />
            <Line k={`Bar's ${long ? "low" : "high"}`} v={t.depth > 0 ? `past ${band} of the VWAP` : "inside band 1"} />
            <Line k="RSI at entry" v={t.rsiAtReentry.toFixed(1)} />
            {t.stopVolTime != null && <Line k="Stopping volume" v={`bar at ${fmtTime(t.stopVolTime)}`} />}
            <Line k="Entry" v={`${formatPrice(t.entry)} at ${fmtTime(t.entryTime)}`} />
          </>
        ) : (
          <>
        <Line k="Entry type" v="Reversion from a band" />
        <Line k="RSI extreme" v={`${t.minRsi.toFixed(1)} at ${fmtTime(t.extremeTime)}`} />
        <Line k="Deepest band" v={`${band} of the VWAP`} />
        <Line k={`RSI back ${long ? "above" : "below"} ${long ? 30 : 70}`} v={`${t.rsiAtReentry.toFixed(1)} at ${fmtTime(t.reentryTime)}`} />
        <Line k="Stoch RSI cross" v={fmtTime(t.crossTime)} />
        <Line
          k="Confirmation"
          v={entryRule === "confirm2" ? `2 closes back ${long ? "above" : "below"} ${band}` : `First close back ${long ? "above" : "below"} band ${t.confirmBand ?? t.depth}`}
        />
        <Line k="RSI divergence" v={t.divergence ? "Yes" : "No"} />
        {t.stopVolTime != null && <Line k="Stopping volume" v={`bar at ${fmtTime(t.stopVolTime)}`} />}
        {t.bandFrac != null && <Line k="Entry between bands" v={`${Math.round(t.bandFrac * 100)}% of the way from the band behind`} />}
        <Line k="Entry" v={`${formatPrice(t.entry)} at ${fmtTime(t.entryTime)}`} />
          </>
        )}
      </Block>

      <Block title="Plan">
        <Line
          k="Stop"
          v={`${formatPrice(t.stop)} (${t.stopPct.toFixed(2)}%)${t.stopCut ? ", cut to the 0.5% limit" : t.stopFloor ? ", widened to the 0.3% minimum" : ""}`}
        />
        <Line k="First target" v={`${levelName(t.targetLevel0)} at ${formatPrice(t.target0)}`} />
        <Line k="Risk on this trade" v={`${t.riskUsd < 0.1 ? t.riskUsd.toFixed(4) : fmtUsd(t.riskUsd)} USDT (2% of ${(t.equityAfter - t.pnl).toFixed(2)})`} />
        {t.beTime > 0 && <Line k="Stop to break even" v={`at ${fmtTime(t.beTime)}, after +1R`} />}
        <Line k={`Size if risking ${riskUsd} USDT`} v={`${fixedSize.toFixed(4)} BTC · ${(fixedSize * t.entry).toFixed(0)} USDT`} />
        <Line
          k="Leverage"
          v={`${t.leverageSet ?? 51}x set · position ${t.leverageUsed.toFixed(1)}x the balance${t.levCapped ? " (size capped)" : ""}`}
        />
        <Line k="Liquidation" v={formatPrice(t.liq)} />
      </Block>

      <Block title="Why it exited">
        <Line k="Exit" v={reasonText(t.reason, t.side)} />
        <Line k="Price" v={`${formatPrice(t.exit)} at ${fmtTime(t.exitTime)}`} />
        {t.boxHit !== undefined && t.reason !== "target" && t.reason !== "stop" && (
          <Line
            k="Plan if held"
            v={t.boxHit === "target" ? `first target at ${fmtTime(t.boxEnd ?? 0)}` : t.boxHit === "stop" ? `stop at ${fmtTime(t.boxEnd ?? 0)}` : "neither within 4 h"}
          />
        )}
        <Line k="Furthest band passed" v={t.reached ? levelName(t.reached) : "none"} />
        <Line k="Best move in favour" v={fmtR(t.mfeR)} tone="text-tv-green" />
        <Line k="Worst move against" v={fmtR(t.maeR)} tone="text-tv-red" />
      </Block>

      <Block title="Result">
        <Line k="Before costs" v={fmtR(t.grossR)} tone={rTone(t.grossR)} />
        <Line k={`Fees · funding if risking ${riskUsd} USDT`} v={`${fmtUsd(-t.fees * k)} · ${fmtUsd(-t.funding * k)}`} />
        <Line k={`P&L if risking ${riskUsd} USDT`} v={`${fmtUsd(t.pnl * k)} USDT`} tone={rTone(t.pnl)} />
        <Line k="Account after (2% compounding)" v={`${t.equityAfter.toFixed(2)} USDT`} />
      </Block>

      {onShow && (
        <button
          onClick={onShow}
          className="flex w-full items-center justify-center gap-1.5 rounded bg-tv-blue py-1.5 text-white active:opacity-80 [@media(pointer:coarse)]:py-2.5"
        >
          <LineChart className="h-3.5 w-3.5" />
          Show on chart
        </button>
      )}
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">{title}</div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function Line({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div className="flex gap-2">
      <span className="shrink-0 text-tv-text-muted">{k}</span>
      <span className={cn("ml-auto text-right tabular-nums", tone)}>{v}</span>
    </div>
  );
}
