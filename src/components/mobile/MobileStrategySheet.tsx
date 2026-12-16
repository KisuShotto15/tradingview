"use client";

import { useMobileStore } from "@/lib/store/mobile-store";
import { StrategyPanel } from "@/components/strategy/StrategyPanel";
import { MobileSheet } from "./MobileSheet";

/**
 * The strategy backtest on a phone. Picking a trade closes the sheet and goes
 * to the chart, where the trade is drawn and a card steps through the rest.
 */
export function MobileStrategySheet() {
  const closeSheet = useMobileStore((s) => s.closeSheet);
  return (
    <MobileSheet title="Strategy backtest" onClose={closeSheet}>
      <div className="h-full">
        <StrategyPanel
          onShowTrade={() => {
            const m = useMobileStore.getState();
            m.closeSheet();
            m.setTab("chart");
          }}
        />
      </div>
    </MobileSheet>
  );
}
