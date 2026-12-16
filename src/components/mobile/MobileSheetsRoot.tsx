"use client";

import { useEffect } from "react";
import { useMobileStore } from "@/lib/store/mobile-store";
import { useChartStore } from "@/lib/store/chart-store";
import { useTradingStore } from "@/lib/store/trading-store";
import { MobileDrawingsSheet } from "./MobileDrawingsSheet";
import { MobileIndicatorsSheet } from "./MobileIndicatorsSheet";
import { MobileAlertsSheet } from "./MobileAlertsSheet";
import { MobileJournalSheet } from "./MobileJournalSheet";
import { MobileObjectsSheet } from "./MobileObjectsSheet";
import { MobileTimeframeSheet } from "./MobileTimeframeSheet";
import { MobileLayoutsSheet } from "./MobileLayoutsSheet";
import { MobileStrategySheet } from "./MobileStrategySheet";
import { JournalConnectDialog } from "@/components/trading/JournalConnect";
import { SymbolSelector } from "@/components/chart/SymbolSelector";

/**
 * Bridges the mobile sheet state (useMobileStore.sheet) to the various
 * dialogs / sheets across the app:
 *
 *  - "drawings"        → MobileDrawingsSheet (custom bottom sheet, tool grid)
 *  - "indicators"      → MobileIndicatorsSheet (custom fullscreen list)
 *  - "alerts"          → MobileAlertsSheet (custom fullscreen list)
 *  - "journal"         → MobileJournalSheet (desktop JournalPanel, reused)
 *  - "objects"         → MobileObjectsSheet (desktop ObjectTreePanel, reused)
 *  - "timeframe"       → MobileTimeframeSheet (custom fullscreen list)
 *  - "strategy"        → MobileStrategySheet (strategy backtest, shared panel)
 *  - "symbolSearch"    → opens the existing SymbolSelector dialog (chart store)
 *  - "chartSettings"   → opens the existing Chart settings dialog (chart store)
 *  - "apiKey"          → opens the trade-journal dialog (trading store)
 *
 * The store-driven dialogs (symbolSearch, chartSettings, apiKey) are mounted
 * elsewhere and just need the right boolean flipped; this component does that
 * via a side-effect and then clears the mobile sheet slot so closing the
 * dialog from inside still works through its own onClose.
 */
export function MobileSheetsRoot() {
  const sheet = useMobileStore((s) => s.sheet);
  const closeSheet = useMobileStore((s) => s.closeSheet);
  const apiKeyDialogOpen = useTradingStore((s) => s.connectDialogOpen);
  const setApiKeyDialogOpen = useTradingStore((s) => s.setConnectDialogOpen);

  // Bridge mobile-sheet slots that map to store-controlled dialogs.
  useEffect(() => {
    if (sheet === "symbolSearch") {
      useChartStore.getState().setSymbolDialogOpen(true);
      closeSheet();
    } else if (sheet === "chartSettings") {
      useChartStore.getState().setChartSettingsOpen(true);
      closeSheet();
    } else if (sheet === "apiKey") {
      setApiKeyDialogOpen(true);
      closeSheet();
    }
  }, [sheet, closeSheet, setApiKeyDialogOpen]);

  return (
    <>
      {sheet === "drawings" && <MobileDrawingsSheet />}
      {sheet === "indicators" && <MobileIndicatorsSheet />}
      {sheet === "alerts" && <MobileAlertsSheet />}
      {sheet === "journal" && <MobileJournalSheet />}
      {sheet === "objects" && <MobileObjectsSheet />}
      {sheet === "timeframe" && <MobileTimeframeSheet />}
      {sheet === "layouts" && <MobileLayoutsSheet />}
      {sheet === "strategy" && <MobileStrategySheet />}
      {/* Headless SymbolSelector — renders only its dialog, no trigger. */}
      <SymbolSelector noTrigger />
      {/* Rendered at root so it's reachable from the mobile menu. */}
      {apiKeyDialogOpen && (
        <JournalConnectDialog onClose={() => setApiKeyDialogOpen(false)} />
      )}
    </>
  );
}
