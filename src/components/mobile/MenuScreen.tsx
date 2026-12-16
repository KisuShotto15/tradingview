"use client";

import { exchangeLabel } from "@/lib/exchanges/venue";
import {
  Activity,
  Bell,
  ChevronRight,
  KeyRound,
  LogOut,
  Palette,
  Settings,
  ShieldCheck,
  User, LayoutTemplate, FlaskConical } from "lucide-react";
import { useTradingStore } from "@/lib/store/trading-store";
import { useChartStore } from "@/lib/store/chart-store";
import { useDrawingsStore } from "@/lib/store/drawings-store";
import { useAlertsStore } from "@/lib/store/alerts-store";
import { useMobileStore } from "@/lib/store/mobile-store";
import { cn } from "@/lib/utils";
import { AppSwitch } from "@/components/layout/AppSwitch";

/**
 * Mobile Menu tab — vertical list of settings entries.
 * Tapping each entry opens the corresponding fullscreen sheet or dialog.
 */
export function MenuScreen() {
  const connected = useTradingStore((s) => s.isConnected);
  const dryRun = useTradingStore((s) => !!s.account?.dry_run);
  const exchange = useTradingStore((s) => s.exchange);
  const openSheet = useMobileStore((s) => s.openSheet);
  const layoutName = useChartStore(
    (s) => s.savedLayouts.find((l) => l.id === s.activeLayoutId)?.name,
  );
  const exLabel = exchangeLabel(exchange);
  const activeAlerts = useAlertsStore((s) => s.alerts.filter((a) => a.enabled).length);
  const activeDrawingAlerts = useDrawingsStore(
    (s) => s.drawings.filter((d) => d.alert?.enabled).length,
  );
  const activeAlertCount = activeAlerts + activeDrawingAlerts;

  // Open the chart settings dialog (reuse desktop component).
  function openChartSettings() {
    useChartStore.getState().setChartSettingsOpen(true);
  }

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      {/* Profile header */}
      <header className="flex items-center gap-3 border-b border-tv-border bg-tv-panel px-4 py-4">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-tv-bg ring-1 ring-tv-border">
          <User className="h-6 w-6 text-tv-text-muted" />
        </div>
        <div className="flex flex-col">
          <span className="text-sm font-semibold">
            {connected ? "Connected" : "Not connected"}
          </span>
          <span className="text-[11px] text-tv-text-muted">
            {connected ? `${exLabel} via journal${dryRun ? " · dry run" : ""}` : "Connect the trade journal to trade"}
          </span>
        </div>
        <AppSwitch className="ml-auto" />
      </header>

      {/* Sections */}
      <Section title="Trading">
        <Row
          icon={KeyRound}
          label="Trade journal"
          hint={connected ? exLabel : "Not connected"}
          onClick={() => openSheet("apiKey")}
        />
        <Row
          icon={Bell}
          label="Alerts"
          hint={activeAlertCount > 0 ? `${activeAlertCount} active` : undefined}
          onClick={() => openSheet("alerts")}
        />
        <Row
          icon={ShieldCheck}
          label="Journal"
          hint="Guardian"
          onClick={() => openSheet("journal")}
        />
      </Section>

      <Section title="Chart">
        <Row
          icon={LayoutTemplate}
          label="Layouts"
          hint={layoutName}
          onClick={() => openSheet("layouts")}
        />
        <Row
          icon={Activity}
          label="Indicators"
          onClick={() => openSheet("indicators")}
        />
        <Row
          icon={FlaskConical}
          label="Strategy backtest"
          hint="VWAP reversion"
          onClick={() => openSheet("strategy")}
        />
        <Row
          icon={Palette}
          label="Chart appearance"
          onClick={openChartSettings}
        />
        <Row
          icon={Settings}
          label="General settings"
          onClick={openChartSettings}
        />
      </Section>

      <div className="mt-auto px-4 py-6">
        <button className="flex w-full items-center justify-center gap-2 rounded border border-tv-border px-3 py-2.5 text-sm text-tv-red active:bg-tv-red/10">
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="bg-tv-panel/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-tv-text-muted">
        {title}
      </h3>
      <div>{children}</div>
    </section>
  );
}

function Row({
  icon: Icon, label, hint, onClick,
}: {
  icon: typeof KeyRound;
  label: string;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 border-b border-tv-border/60 px-3 py-3 text-left active:bg-tv-panel-hover",
      )}
    >
      <Icon className="h-4 w-4 text-tv-text-muted" />
      <span className="flex-1 text-sm">{label}</span>
      {hint && <span className="text-[10px] text-tv-text-muted">{hint}</span>}
      <ChevronRight className="h-4 w-4 text-tv-text-muted" />
    </button>
  );
}
