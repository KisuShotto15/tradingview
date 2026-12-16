"use client";

import { useEffect } from "react";
import { useStrategyStore } from "@/lib/strategy/strategy-store";
import { useChartStore } from "@/lib/store/chart-store";
import { useMobileStore } from "@/lib/store/mobile-store";

let started = false;

/** Same test as `useIsMobile`, read at the moment the trade opens. */
const phoneLayout = () =>
  window.matchMedia("(max-width: 767px), ((max-height: 500px) and (pointer: coarse))").matches;

/**
 * Opens a backtest trade from a link such as `/charts/?bt=45&v=dynamic`
 * (the journal's automatic backtest section links here). The parameters are
 * removed from the address once read, so a reload doesn't jump again. It runs
 * once per page load: the page first renders the desktop shell and then the
 * phone one, so this must survive the first unmount.
 */
export function StrategyDeepLink() {
  useEffect(() => {
    if (started) return;
    started = true;
    const q = new URLSearchParams(location.search);
    const id = Number(q.get("bt"));
    if (!q.has("bt") || !Number.isFinite(id)) return;
    const variant = q.get("v") || "dynamic";
    q.delete("bt");
    q.delete("v");
    const rest = q.toString();
    history.replaceState(null, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);

    let unsub = () => {};
    const open = () => {
      const s = useStrategyStore.getState();
      if (!s.report) return;
      unsub();
      const v = s.report.variants.find((x) => x.key === variant) ?? s.report.variants[0];
      if (v.key !== s.variantKey) s.setVariant(v.key);
      const trade = v.trades.find((t) => t.id === id);
      if (!trade) return;
      s.show(trade);
      if (phoneLayout()) useMobileStore.getState().setTab("chart");
      else useChartStore.getState().setRightSidebarTab("strategy");
    };
    unsub = useStrategyStore.subscribe(open);
    useStrategyStore.getState().load();
    open();
  }, []);
  return null;
}
