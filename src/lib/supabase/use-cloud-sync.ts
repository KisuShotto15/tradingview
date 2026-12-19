"use client";

import { useEffect, useRef } from "react";
import {
  useChartStore,
  DEFAULT_CONFIG,
  applyRemoteWatchlists,
  withKeyLevelDefaults,
  type Watchlist,
} from "@/lib/store/chart-store";
import {
  loadChartSettings,
  saveChartSettings,
  loadWatchlistItems,
  saveWatchlistItems,
} from "./user-data";
import { useAuth } from "./auth-context";
import { mergeWatchlists, watchlistsDiffer, type WatchlistSyncState } from "@/lib/watchlist/sync";
import { mergePresets } from "@/lib/indicators/presets";
import { mergeSavedLayouts } from "@/lib/chart/saved-layouts";
import {
  applyCandlePalette,
  CANDLE_PALETTE_VERSION,
} from "@/lib/chart/candle-palette";

const DEBOUNCE_MS = 1500;

function activeItems(watchlists: Watchlist[], activeId: string) {
  return watchlists.find((x) => x.id === activeId)?.items ?? [];
}

function localWatchlists(): WatchlistSyncState {
  const st = useChartStore.getState();
  return { lists: st.watchlists, activeId: st.activeWatchlistId, deleted: st.deletedWatchlistIds };
}

/**
 * Merge the cloud's watchlists into this device's and show the result. Run
 * before every write and when the app comes back to the foreground: the
 * settings row is written whole, so a device that saved without reading
 * first wrote its own copy of every list over whatever another device had
 * added since it loaded — a symbol added on the phone was gone from the cloud
 * the next time the desktop changed its timeframe.
 */
async function reconcileWatchlists(cloud?: Partial<WatchlistSyncState> | null): Promise<WatchlistSyncState> {
  const local = localWatchlists();
  const merged = mergeWatchlists(local, cloud);
  if (watchlistsDiffer(local, merged)) {
    applyRemoteWatchlists({
      watchlists: merged.lists as Watchlist[],
      activeWatchlistId: merged.activeId,
      deletedWatchlistIds: merged.deleted,
    });
  }
  return merged;
}

export function useCloudSync() {
  const { user } = useAuth();
  const initializedRef = useRef(false);

  // ── Campos que se sincronizan a la nube ──────────────────────────────────
  const symbol = useChartStore((s) => s.symbol);
  const timeframe = useChartStore((s) => s.timeframe);
  const indicators = useChartStore((s) => s.indicators);
  const hidden = useChartStore((s) => s.hidden);
  const config = useChartStore((s) => s.config);
  const chartColors = useChartStore((s) => s.chartColors);
  const adxStyle = useChartStore((s) => s.adxStyle);
  const squeezeStyle = useChartStore((s) => s.squeezeStyle);
  const keyLevels = useChartStore((s) => s.keyLevels);
  const userEMAs = useChartStore((s) => s.userEMAs);
  const chartType = useChartStore((s) => s.chartType);
  const toolDefaults = useChartStore((s) => s.toolDefaults);
  const drawingTemplates = useChartStore((s) => s.drawingTemplates);
  const indicatorPresets = useChartStore((s) => s.indicatorPresets);
  const watchlists = useChartStore((s) => s.watchlists);
  const activeWatchlistId = useChartStore((s) => s.activeWatchlistId);
  const deletedWatchlistIds = useChartStore((s) => s.deletedWatchlistIds);
  const savedLayouts = useChartStore((s) => s.savedLayouts);
  const deletedLayoutIds = useChartStore((s) => s.deletedLayoutIds);

  const setSymbol = useChartStore((s) => s.setSymbol);
  const setTimeframe = useChartStore((s) => s.setTimeframe);

  // ── Carga inicial al hacer sign-in ────────────────────────────────────────
  useEffect(() => {
    if (!user || initializedRef.current) return;
    initializedRef.current = true;

    async function init() {
      const [settings, wl] = await Promise.all([
        loadChartSettings(),
        loadWatchlistItems(),
      ]);

      /*
       * Once layouts are synced, the row's top-level symbol, studies and
       * styles are just whichever layout the *other* device had open. Laying
       * them over this device's open layout would overwrite it (and autosave
       * would then store the result in it), so they are only read from a row
       * written before layouts existed; after that the open layout comes from
       * the merged list below.
       */
      const cloudLayouts = settings?.visual_settings?.layouts;
      if (settings && !cloudLayouts) {
        setSymbol(settings.symbol);
        setTimeframe(settings.timeframe);
        useChartStore.setState({
          indicators: settings.indicators,
          hidden: settings.hidden,
          // Same reason as the store's `merge`: the cloud row holds a whole
          // `config` object, so a field added after it was written would land
          // as `undefined` on every sign-in.
          config: { ...DEFAULT_CONFIG, ...(settings.config ?? {}) },
        });
      }
      if (settings) {

        // Ajustes visuales: colores, estilos de indicadores, EMAs, chartType
        const vs = settings.visual_settings;
        if (vs) {
          useChartStore.setState({
            // Migrated here too: this runs after the persisted state has been
            // rehydrated, so an unmigrated cloud copy would put the old palette
            // straight back on every sign-in. Keyed on the stored marker, not
            // applied unconditionally — otherwise every sign-in would also
            // stomp whatever colours the user picked after the migration.
            ...(vs.chartColors && {
              chartColors:
                (vs.candlePaletteVersion ?? 0) < CANDLE_PALETTE_VERSION
                  ? applyCandlePalette(vs.chartColors)
                  : vs.chartColors,
            }),
            ...(!cloudLayouts && {
              ...(vs.adxStyle      && { adxStyle:      vs.adxStyle }),
              ...(vs.squeezeStyle  && { squeezeStyle:  vs.squeezeStyle }),
              ...(vs.keyLevels     && { keyLevels:     withKeyLevelDefaults(vs.keyLevels) }),
              ...(vs.userEMAs      !== undefined && { userEMAs: vs.userEMAs }),
              ...(vs.chartType     && { chartType:     vs.chartType }),
            }),
            /*
             * Merged per kind under what this device already has, not
             * replaced: a row written before these fields were synced has
             * none, and a device can hold a style for a tool the other one
             * never touched. The cloud wins for a kind both have, being the
             * last one saved from anywhere.
             */
            ...(vs.toolDefaults && {
              toolDefaults: { ...useChartStore.getState().toolDefaults, ...vs.toolDefaults },
            }),
            ...(vs.drawingTemplates && {
              drawingTemplates: { ...useChartStore.getState().drawingTemplates, ...vs.drawingTemplates },
            }),
            ...(vs.indicatorPresets && {
              indicatorPresets: mergePresets(useChartStore.getState().indicatorPresets, vs.indicatorPresets),
            }),
          });
        }
      }

      if (cloudLayouts && Array.isArray(cloudLayouts.list)) {
        const st = useChartStore.getState();
        st.ensureLayouts();
        const local = useChartStore.getState();
        const before = local.savedLayouts.find((l) => l.id === local.activeLayoutId);
        const deleted = [...new Set([...local.deletedLayoutIds, ...(cloudLayouts.deleted ?? [])])];
        const merged = mergeSavedLayouts(local.savedLayouts, cloudLayouts.list, deleted);
        const after = merged.find((l) => l.id === local.activeLayoutId);
        if (merged.length === 0) {
          useChartStore.setState({ savedLayouts: [], deletedLayoutIds: deleted });
          useChartStore.getState().ensureLayouts();
        } else if (!after) {
          // The open layout was deleted elsewhere: open the most recent one.
          const next = merged.slice().sort((a, b) => b.lastUsedAt - a.lastUsedAt)[0];
          useChartStore.setState({ savedLayouts: merged, deletedLayoutIds: deleted, activeLayoutId: next.id });
          useChartStore.getState().applyOpenLayout();
        } else {
          useChartStore.setState({ savedLayouts: merged, deletedLayoutIds: deleted });
          // Saved more recently on another device: show that version.
          if (!before || after.updatedAt > before.updatedAt) {
            useChartStore.getState().applyOpenLayout();
          }
        }
      }

      // Every watchlist travels in `visual_settings` now, merged with this
      // device's own. The legacy row below only carries the *active* list's
      // items, so it is read only when the full set has never been saved.
      const cloudLists = settings?.visual_settings?.watchlists;
      if (cloudLists?.lists?.length) {
        await reconcileWatchlists(cloudLists);
      } else if (wl && wl.length > 0) {
        const cloudHasLabels = wl.some((i) => i.type === "label");

        useChartStore.setState((state) => {
          const next = state.watchlists.map((w) => {
            if (w.id !== state.activeWatchlistId) return w;

            if (cloudHasLabels) {
              // Nube en formato nuevo → reemplazar para preservar labels de la nube
              return { ...w, items: wl };
            }

            // Formato legado (solo símbolos) → merge preservando labels locales
            const have = new Set(
              w.items.filter((i) => i.type === "symbol").map((i) => i.value),
            );
            const adds = wl
              .filter((i) => i.type === "symbol" && !have.has(i.value))
              .map((i) => ({
                id: Math.random().toString(36).slice(2, 10),
                type: "symbol" as const,
                value: i.value,
              }));
            return adds.length === 0 ? w : { ...w, items: [...w.items, ...adds] };
          });
          return { watchlists: next };
        });
      }
    }

    init();
  }, [user, setSymbol, setTimeframe]);

  // ── Watchlists edited on another device, picked up on return ─────────────
  useEffect(() => {
    if (!user) return;
    let last = 0;
    const pull = () => {
      if (document.visibilityState === "hidden" || !initializedRef.current) return;
      if (Date.now() - last < 10_000) return;
      last = Date.now();
      loadChartSettings()
        .then((cloud) => reconcileWatchlists(cloud?.visual_settings?.watchlists))
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", pull);
    window.addEventListener("focus", pull);
    return () => {
      document.removeEventListener("visibilitychange", pull);
      window.removeEventListener("focus", pull);
    };
  }, [user]);

  // ── Reset al hacer sign-out ───────────────────────────────────────────────
  useEffect(() => {
    if (!user) {
      initializedRef.current = false;
    }
  }, [user]);

  // ── Sync debounced de ajustes (indicadores + visual) ─────────────────────
  const settingsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!user || !initializedRef.current) return;
    if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = setTimeout(async () => {
      // Read before writing, or this device's copy of every watchlist
      // replaces lists another device edited since this one loaded.
      let lists = localWatchlists();
      try {
        const cloud = await loadChartSettings();
        lists = await reconcileWatchlists(cloud?.visual_settings?.watchlists);
      } catch {
        /* offline: write what this device has */
      }
      saveChartSettings({
        symbol,
        timeframe,
        indicators,
        hidden,
        config,
        visual_settings: {
          chartColors,
          candlePaletteVersion: CANDLE_PALETTE_VERSION,
          adxStyle,
          squeezeStyle,
          keyLevels,
          userEMAs,
          chartType,
          toolDefaults,
          drawingTemplates,
          indicatorPresets,
          watchlists: lists,
          layouts: { list: savedLayouts, deleted: deletedLayoutIds },
        },
      });
    }, DEBOUNCE_MS);
    return () => {
      if (settingsTimerRef.current) clearTimeout(settingsTimerRef.current);
    };
  }, [
    user,
    symbol, timeframe, indicators, hidden, config,
    chartColors, adxStyle, squeezeStyle, keyLevels, userEMAs, chartType,
    toolDefaults, drawingTemplates, indicatorPresets,
    watchlists, activeWatchlistId, deletedWatchlistIds,
    savedLayouts, deletedLayoutIds,
  ]);

  // ── Sync debounced de watchlist (items completos con labels) ─────────────
  const wlTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!user || !initializedRef.current) return;
    if (wlTimerRef.current) clearTimeout(wlTimerRef.current);
    const items = activeItems(watchlists, activeWatchlistId);
    wlTimerRef.current = setTimeout(() => {
      saveWatchlistItems(items);
    }, DEBOUNCE_MS);
    return () => {
      if (wlTimerRef.current) clearTimeout(wlTimerRef.current);
    };
  }, [user, watchlists, activeWatchlistId]);
}
