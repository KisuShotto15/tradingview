"use client";

import { useEffect, useState } from "react";
import { useTradingStore } from "@/lib/store/trading-store";
import { useChartStore } from "@/lib/store/chart-store";
import { getBinanceWS } from "@/lib/binance/ws";
import { getBybitWS } from "@/lib/bybit/ws";
import { getBitgetWS } from "@/lib/bitget/ws";
import { resolveSource } from "@/lib/symbols/source";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

export function BuySellOverlay() {
  const symbol = useChartStore((s) => s.symbol);
  const sidebarTab = useChartStore((s) => s.rightSidebarTab);
  const setSidebarTab = useChartStore((s) => s.setRightSidebarTab);
  const setTradingPanelOpen = useTradingStore((s) => s.setTradingPanelOpen);
  const updateForm = useTradingStore((s) => s.updateForm);
  // Every order needs a stop, a target and the journal's checklist, so there
  // is no one-click market order any more: a click opens the ticket.
  const connected = useTradingStore((s) => s.hasToken);

  const panelOpen = sidebarTab === "trade";

  const [bid, setBid] = useState<number | null>(null);
  const [ask, setAsk] = useState<number | null>(null);

  useEffect(() => {
    // Quote from the venue the chart is actually on — otherwise a Bybit chart
    // would show Binance's book. Bybit has no bookTicker stream here, so its
    // last price stands in for both sides.
    // Bitget's ticker is used the same way.
    if (resolveSource(symbol).kind === "bitget") {
      return getBitgetWS().subscribeMiniTickers([symbol], (t) => {
        setBid(t.close);
        setAsk(t.close);
      });
    }
    if (resolveSource(symbol).kind === "bybit") {
      return getBybitWS().subscribeMiniTickers([symbol], (t) => {
        setBid(t.close);
        setAsk(t.close);
      });
    }
    return getBinanceWS().subscribeBookTicker(symbol, (data) => {
      setBid(data.bid);
      setAsk(data.ask);
    });
  }, [symbol]);

  function togglePanel(open: boolean) {
    setSidebarTab(open ? "trade" : "watchlist");
    // Keeps the chart's order preview lines in step with the panel.
    setTradingPanelOpen(open);
  }

  /** Single click: bring up the order ticket pre-set to this side. */
  function openTicket(side: "BUY" | "SELL") {
    updateForm({ side });
    togglePanel(true);
  }

  if (!connected) return null;

  return (
    <div className="pointer-events-auto flex items-center gap-1">
      <button
        onClick={() => togglePanel(!panelOpen)}
        title={panelOpen ? "Hide the order panel" : "Show the order panel"}
        className={cn(
          "rounded border px-1.5 py-0.5 text-[9px] font-medium transition-colors",
          panelOpen
            ? "border-tv-text/60 bg-tv-text/15 text-tv-text"
            : "border-tv-border bg-tv-panel/80 text-tv-text-muted hover:border-tv-text/60 hover:text-tv-text",
        )}
      >
        {panelOpen ? "▶ Panel" : "◀ Trade"}
      </button>

      <button
        onClick={() => openTicket("BUY")}
        title="Open a buy ticket"
        className={cn(
          "flex flex-col items-center rounded px-2 py-0.5 text-[9px] font-semibold text-white transition-all",
          "bg-tv-blue hover:bg-tv-blue/80",
        )}
      >
        <span>Buy</span>
        {ask && <span className="font-normal opacity-80">{formatPrice(ask)}</span>}
      </button>

      <button
        onClick={() => openTicket("SELL")}
        title="Open a sell ticket"
        className={cn(
          "flex flex-col items-center rounded px-2 py-0.5 text-[9px] font-semibold text-white transition-all",
          "bg-tv-red hover:bg-tv-red/80",
        )}
      >
        <span>Sell</span>
        {bid && <span className="font-normal opacity-80">{formatPrice(bid)}</span>}
      </button>
    </div>
  );
}
