"use client";

import { AuthProvider } from "@/lib/supabase/auth-context";
import { useCloudSync } from "@/lib/supabase/use-cloud-sync";
import { useDrawingsSync } from "@/lib/supabase/use-drawings-sync";
import { useAlertsSync } from "@/lib/supabase/use-alerts-sync";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useTradingSync } from "@/hooks/useTradingSync";
import { useBybitSymbols } from "@/hooks/useBybitSymbols";
import { useBitgetSymbols } from "@/hooks/useBitgetSymbols";
import { useLayoutAutosave } from "@/hooks/useLayoutAutosave";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AlertsToast } from "@/components/alerts/AlertsToast";
import { ErrorMonitor } from "@/components/ErrorMonitor";

function CloudSyncInner({ children }: { children: React.ReactNode }) {
  useCloudSync();
  useDrawingsSync();
  useAlertsSync();
  useKeyboardShortcuts();
  useTradingSync();
  useBybitSymbols();
  useBitgetSymbols();
  useLayoutAutosave();
  return (
    <>
      {children}
      <AlertsToast />
      <ErrorMonitor />
    </>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <TooltipProvider delay={150}>
        <CloudSyncInner>{children}</CloudSyncInner>
      </TooltipProvider>
    </AuthProvider>
  );
}
