"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { OrderWallsOverlay, type WallsOptions } from "./OrderWallsOverlay";
import { cleanSym } from "@/lib/binance/rest";
import { flushSync } from "react-dom";
import {
  createChartEx,
  CandlestickSeries,
  LineSeries,
  BaselineSeries,
  HistogramSeries,
  AreaSeries,
  CrosshairMode,
  PriceScaleMode,
  MismatchDirection,
  createSeriesMarkers,
  type AutoscaleInfoProvider,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
  type MouseEventParams,
} from "lightweight-charts";
import { isDataJump } from "@/lib/chart/data-jump";
import { TAG_H } from "@/lib/chart/plate-order";
import { getBinanceWS } from "@/lib/binance/ws";
import { subscribeFinnhubTrades } from "@/lib/finnhub/client";
import { getBybitWS } from "@/lib/bybit/ws";
import { getBitgetWS } from "@/lib/bitget/ws";
import {
  extractSymbols,
  evaluateCandleAt,
} from "@/lib/binance/synthetic";
import { fetchCandles, fetchOlderCandles } from "@/lib/data/fetch";
import { resolveSource } from "@/lib/symbols/source";
import { getSymbolInfo } from "@/lib/trading/symbol-info";
import { ema, rsi, macd, obv } from "@/lib/indicators";
import { stochRsi } from "@/lib/indicators/stochrsi";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useFeedStatus } from "@/hooks/useFeedStatus";
import { cn } from "@/lib/utils";
import { barCloseTime } from "@/lib/chart/countdown";
import { missingBars, tailConnects, tailIsNoop } from "@/lib/chart/tail-repair";
import {
  markChartTick,
  resetChartTick,
  CHART_TICK_STALE_MS,
} from "@/lib/feed-status";
import { adx as adxCalc } from "@/lib/indicators/adx";
import { squeezeMomentum } from "@/lib/indicators/squeeze";
import { vwapBands } from "@/lib/indicators/vwap";
import { SqueezeOverlay } from "./SqueezeOverlay";
import { installSmoothAutoscale, snapSmoothAutoscale } from "./smoothAutoscale";
import { vumanchu as vumanchuCalc } from "@/lib/indicators/vumanchu";
import type { Candle, Timeframe } from "@/lib/binance/types";
import {
  INDICATOR_COLORS,
  useChartStore,
  type IndicatorKey,
  DEFAULT_CHART_COLORS,
  withKeyLevelDefaults,
} from "@/lib/store/chart-store";
import { formatPrice, formatVolume, priceFormatFor, axisPriceFormatter } from "@/lib/format";
import { ArrowUpDown, Bell, ChevronUp, ChevronsRight, Copy, Eraser, Maximize2, Settings2, Trash2 } from "lucide-react";
import { IndicatorPill } from "./IndicatorPill";
import { MeasureOverlay } from "./MeasureOverlay";
import { DrawingsLayer } from "./drawings/DrawingsLayer";
import { PlacementPreview, MagnetIndicator } from "./PlacementPreview";
import { OrderLinesLayer } from "@/components/trading/OrderLinesLayer";
import { BuySellOverlay } from "@/components/trading/BuySellOverlay";
import { FloatingContextToolbar } from "./FloatingContextToolbar";
import { BarCountdown } from "./BarCountdown";
import { LocalTimeScale } from "@/lib/chart/local-time-scale";
import { drawingIdAtPoint } from "@/lib/chart/hit-drawing";
import { ChartQuickActionsSheet } from "@/components/mobile/ChartQuickActionsSheet";
import { AxisPlusButton } from "./AxisPlusButton";
import { AlertPriceLines } from "@/components/alerts/AlertPriceLines";
import { DrawingAxisLabels } from "./drawings/DrawingAxisLabels";
import { KeyLevelsOverlay } from "./KeyLevelsOverlay";
import { VolumeProfileOverlay } from "./VolumeProfileOverlay";
import { computeKeyLevels } from "@/lib/indicators/keylevels";
import { useKeyLevelSources } from "@/hooks/useKeyLevelSources";
import type { SqueezePoint } from "@/lib/indicators/squeeze";
import { xToTime, timeToX, timeframeToSeconds, timeframeLabel } from "@/lib/chart/coords";
import { volumeColor } from "@/lib/chart/volume-color";
import { getTvColors } from "@/lib/chart/theme";
import { useReplayStore } from "@/lib/replay/replay-store";
import { indexForRevealedUntil, sessionDataEnd, sessionStartIndex, sessionWindow } from "@/lib/replay/session";
import { ReplayToolbar } from "./ReplayToolbar";
import { BacktestPanel } from "./BacktestPanel";
import { BacktestOverlay } from "./BacktestOverlay";
import { StrategyTradeOverlay } from "@/components/strategy/StrategyTradeOverlay";
import { useStrategyStore } from "@/lib/strategy/strategy-store";
import { useBacktestStore } from "@/lib/backtest/backtest-store";
import { candlesRef as globalCandlesRef } from "@/lib/chart/candles-ref";
import { reportError } from "@/lib/monitoring/report";
import { magnetFor, magnetRadius, magnetSnap } from "@/lib/chart/magnet";
import {
  registerIndicatorLevels,
  valueAtTime,
  type LevelSeries,
} from "@/lib/chart/indicator-levels";
import { registerCrosshairAimer } from "@/lib/chart/crosshair";
import { useDrawings } from "@/lib/supabase/use-drawings";
import { inChartScope, useDrawingsStore } from "@/lib/store/drawings-store";
import { unifiedHistory, registerViewportApplier, isApplyingHistory } from "@/lib/history";
import { registerPricePerPixel } from "@/lib/chart/nudge";
import { registerChartCapture, composeChartPng } from "@/lib/chart/snapshot";
import {
  captureViewport,
  carryViewAcrossTimeframe,
  restoreViewport,
  sameCandles,
  type CarriedView,
} from "@/lib/chart/viewport-memory";
import { PAGE_BARS, keepOlderHistory, prependOlder, shouldPage } from "@/lib/chart/history-paging";
import { loadViewport, saveViewport } from "@/lib/chart/viewport-store";
import { generateId, FIB_LEVELS_DEFAULT } from "@/lib/drawings/types";
import { FIB_EXT_RATIOS_DEFAULT } from "@/lib/drawings/fib";
import { useAlertMonitor } from "@/hooks/useAlertMonitor";
import { PaneScaleButtons } from "./PaneScaleButtons";
import { useFreehandDrawing } from "./useFreehandDrawing";
import { usePriceAxisWheelZoom } from "./usePriceAxisWheelZoom";
import { useHighLowLines } from "./useHighLowLines";
import { useExtendedHoursLine } from "./useExtendedHoursLine";
import { usePaneStretchPersistence } from "./usePaneStretchPersistence";
import { durationLabel, constrainToAxis, smaOf } from "@/lib/chart/price-chart-math";
import {
  type MeasureState,
  INITIAL_MEASURE,
  AXIS_CONSTRAIN_TOOLS,
  MENU_ITEM_CLS,
  type HoverInfo,
  type LastValues,
  STALE_BAR_GRACE_SEC,
  STALE_BAR_CHECK_MS,
  KLINE_QUIET_MS,
  PRICE_RENDER_MS,
  RESUBSCRIBE_MIN_GAP_MS,
  MAX_SPLICE_BARS,
  FULL_REFETCH_MIN_GAP_MS,
  OSC_RAIL_COLOR,
  OSC_MID_RAIL_COLOR,
  OSC_RAIL_STYLE,
  STOCH_RSI_BAND_FILL,
  STOCH_RSI_K_COLOR,
  STOCH_RSI_D_COLOR,
  STOCH_RSI_OVERSOLD,
  STOCH_RSI_OVERBOUGHT,
  FUTURE_AXIS_BARS,
  REPLAY_STRIP_PX,
  type PaneOffset,
  RSI_LINE_COLOR,
  RSI_MA_COLOR,
  RSI_BAND_FILL,
  RSI_ZONE_UP_FILL,
  RSI_ZONE_DOWN_FILL,
  RSI_SPIKE_UP_STRONG,
  RSI_SPIKE_UP_FADE,
  RSI_SPIKE_DOWN_STRONG,
  RSI_SPIKE_DOWN_FADE,
  LIVE_SCROLL_MS,
} from "./price-chart-constants";

interface Props {
  symbol: string;
  timeframe: Timeframe;
  /**
   * Whether this chart is the focused pane of the layout. The single-chart
   * layout passes nothing and is always active.
   *
   * Several things in the app are, by design, about "the chart" rather than
   * "a chart": the global `candlesRef` that drawing drags extrapolate from,
   * the undo/redo viewport applier, the snapshot capture, the crosshair aimer,
   * the nudge probe, the feed's chart-tick watchdog and the alert monitor.
   * They are single-slot on purpose — there is one symbol you are working on —
   * so in a multi-chart layout exactly one pane owns them: this one. The
   * others still draw, stream and update; they just do not claim the slots,
   * and they take them over the moment they are clicked.
   */
  active?: boolean;
}

// Palette lives in globals.css (`--color-tv-*`); read it once so the chart
// canvas stays in sync with the CSS/Tailwind theme. See src/lib/chart/theme.ts.
const TV_COLORS = getTvColors();

export function PriceChart({ symbol, timeframe, active = true }: Props) {
  const isMobile = useIsMobile();
  // Read from inside the chart's long-lived event handlers, which are created
  // once and would otherwise close over the first render's `false`.
  /** Last legend key written, so an unchanged legend costs no render. */
  const hoverKeyRef = useRef<string | null>(null);
  /** When the user last pressed on one of the chart's own canvases. */
  const canvasGestureAtRef = useRef(0);
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  /**
   * How much taller the price pane is than one sub-pane.
   *
   * 3 leaves the price pane at 60% with two studies open, which is fine on a
   * desktop plot and cramped on a phone; 5 puts it at ~71%, which is the
   * share a mobile charting app gives the candles. Derived from the reactive
   * hook rather than a module-level `window.innerWidth`, so rotating the
   * phone re-applies it.
   */
  const mainPaneStretch = isMobile ? 5 : 3;
  /** Feed status dot beside the venue in the legend (the old bottom status
   *  bar was removed to give the chart its height). */
  const feed = useFeedStatus(symbol);
  /** Pointer type of the most recent press, so a `contextmenu` raised by a
   *  touch long-press can be told apart from a real right-click. */
  const lastPointerTypeRef = useRef<string>("mouse");
  const containerRef = useRef<HTMLDivElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const localTimeRef = useRef<LocalTimeScale | null>(null);
  /** The timeframe at chart creation; the load effect keeps the mode current. */
  const initialTimeframeRef = useRef(timeframe);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lineSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const areaSeriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  /** Whitespace only: carries future times so the time axis labels them in replay. */
  const futureAxisRef = useRef<ISeriesApi<"Line"> | null>(null);
  /** Per-user EMA instance: id → series */
  const emaSeriesMapRef = useRef<Map<string, ISeriesApi<"Line">>>(new Map());
  /**
   * The price pane's overlay lines as plain arrays, for the magnet to snap to
   * ("Snap to indicators").
   *
   * Captured where each study is computed rather than read back off the
   * series: `ISeriesApi.data()` rebuilds its array on every call, and this is
   * asked on every pointer move over the chart, times however many studies
   * are on. A key is dropped when its study is turned off or hidden, so the
   * magnet never offers a level that is not on screen.
   */
  const overlayLevelsRef = useRef<Map<string, LevelSeries[]>>(new Map());
  const rsiRef = useRef<ISeriesApi<"Line"> | null>(null);
  const stochRsiKRef = useRef<ISeriesApi<"Line"> | null>(null);
  const stochRsiDRef = useRef<ISeriesApi<"Line"> | null>(null);
  const stochRsi20Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const stochRsi80Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const stochRsi50Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const stochRsiBandRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const rsi30Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const rsi50Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const rsi70Ref = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiMaRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rsiBandRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const rsiZoneUpRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const rsiZoneDownRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const rsiSpikeUpRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const rsiSpikeDownRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const macdRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdSignalRef = useRef<ISeriesApi<"Line"> | null>(null);
  const macdHistRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  // ADX pane
  const adxRef = useRef<ISeriesApi<"Line"> | null>(null);
  const adxPlusDIRef = useRef<ISeriesApi<"Line"> | null>(null);
  const adxMinusDIRef = useRef<ISeriesApi<"Line"> | null>(null);
  const adxKeyLevelRef = useRef<ISeriesApi<"Line"> | null>(null);
  // Squeeze Momentum pane
  const squeezeHistRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const squeezeDotsRef = useRef<ISeriesApi<"Line"> | null>(null);
  const squeezeDotsMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  // VuManChu pane
  // VuManChu Cipher B, drawn the way the original Pine script draws it (see
  // the pane effect below): areas fill to zero, not to the pane's bottom.
  const vmcWt1Ref = useRef<ISeriesApi<"Baseline"> | null>(null);
  const vmcWt2Ref = useRef<ISeriesApi<"Baseline"> | null>(null);
  const vmcVwapRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const vmcMfiRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const vmcMfiBarRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcRsiRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcStochKRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcStochDRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcObRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcOsRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcZeroRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vmcMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  // OBV pane
  const obvRef = useRef<ISeriesApi<"Line"> | null>(null);
  /** Anchored VWAP: the mean line, plus an [upper, lower] pair per sigma band. */
  const vwapRef = useRef<{
    mean: ISeriesApi<"Line">;
    bands: [ISeriesApi<"Line">, ISeriesApi<"Line">][];
  } | null>(null);
  const candlesRef = useRef<Candle[]>([]);
  /**
   * `active` for the callbacks, which are registered once and outlive the
   * render that created them.
   */
  const activeRef = useRef(active);
  activeRef.current = active;
  /**
   * Set this chart's candles, and mirror them to the module-level ref only
   * while this pane is the focused one — that ref means "the candles of the
   * chart you are working on", and in a multi-chart layout the panes would
   * otherwise overwrite each other on every tick, so a drag on one chart
   * would extrapolate times from another's bars.
   */
  const publishCandles = (arr: Candle[]) => {
    candlesRef.current = arr;
    if (activeRef.current) globalCandlesRef.current = arr;
  };
  /**
   * What this chart can lend the app, built in the chart-creation effect and
   * handed to the single-slot registries only while this pane is focused.
   */
  const viewportApplierRef = useRef<((r: { from: number; to: number }) => void) | null>(null);
  const chartCaptureRef = useRef<(() => Promise<Blob | null>) | null>(null);
  const pricePerPixelRef = useRef<(() => number | null) | null>(null);
  const crosshairAimerRef = useRef<((x: number, y: number) => boolean) | null>(null);
  /** The touch cursor puck (see `movePuck`), moved imperatively. */
  const puckRef = useRef<HTMLDivElement>(null);
  /** High/Low tags drawn against the plate when their native label would sit on it. */
  const hiTagRef = useRef<HTMLDivElement>(null);
  const loTagRef = useRef<HTMLDivElement>(null);
  const hidePuckRef = useRef<(() => void) | null>(null);
  /*
   * Touch placement: aim first, confirm second.
   *
   * On a phone a tool used to arm with nothing on screen, and the point
   * landed wherever the finger lifted — so there was no way to see where it
   * would go before committing it, and no way to let go and look. This holds
   * the aim, in container coordinates, for as long as a point-click tool is
   * armed on a touch device; the confirm button is what places the point.
   */
  const touchAimRef = useRef<{ x: number; y: number } | null>(null);
  const setAimRef = useRef<((clientX: number, clientY: number, withPuck: boolean) => void) | null>(null);
  // Shape of the current view (bar span + offset from the last bar), kept fresh
  // as the user pans/zooms so it survives a symbol change and can be reapplied
  // to keep the same zoom + scroll position on the next symbol.
  const viewShapeRef = useRef<{ span: number; rightOffset: number } | null>(null);
  /** Stops the running "back to now" scroll (see `scrollToLive`), if any. */
  const liveScrollStopRef = useRef<(() => void) | null>(null);
  // Full candle array snapshot captured when bar replay starts (candlesRef holds
  // the truncated slice while replay is active).
  const replayFullRef = useRef<Candle[]>([]);
  /*
   * The frame a day session asked for (a backtest trade from its signal to its
   * exit), applied by the slice render itself right after it draws that
   * session's candles. Setting it from the load two frames later lost the race
   * about half the time: the slice could land after the range, and the chart
   * then kept an older view.
   */
  const replayFrameRef = useRef<{ full: Candle[]; range: { from: number; to: number } } | null>(null);
  const savedPaneHeightsRef = useRef<number[]>([]);
  /** Previous `subPanesHidden`, so the collapse effect can tell a real
   *  transition from a re-run caused by an indicator being toggled. */
  const prevSubPanesHiddenRef = useRef(false);
  /** Sub-pane study maximized over the whole chart by a double-click (TradingView's
   *  pane maximize), and every pane's stretch factor from before it. Per chart
   *  and not persisted: it is a way of looking, not a setting. */
  const [maximizedPane, setMaximizedPane] = useState<IndicatorKey | null>(null);
  const preMaxStretchRef = useRef<number[] | null>(null);
  const firstPointRef = useRef<{ time: number; price: number } | null>(null);
  const placementPointsRef = useRef<Array<{ time: number; price: number }>>([]);
  // Last unconstrained cursor (time/price) — lets Shift snap the preview the
  // instant it's pressed, without needing a mouse move.
  const lastCursorRef = useRef<{ time: number; price: number } | null>(null);
  // Tracked Shift state — the chart's crosshair events don't reliably carry the
  // modifier while moving, so we key the axis-constrain off our own ref.
  const shiftHeldRef = useRef(false);
  /**
   * Tracked Ctrl/Cmd state, for exactly the same reason as Shift above — and
   * it is the reason the magnet never answered to Ctrl while a drawing was
   * being placed. Every decision on that path read `param.sourceEvent?.ctrlKey`
   * off the `MouseEventParams`, but the click handler is not wired to
   * lightweight-charts' `subscribeClick`: the app raises it itself from its own
   * `pointerup` and builds the param by hand, so `sourceEvent` was simply
   * absent and the test was `undefined` every single time. Holding Ctrl did
   * nothing whatsoever. A tracked ref also answers when the key is pressed
   * without the pointer moving, which no pointer event would report at all.
   */
  const ctrlHeldRef = useRef(false);
  /*
   * The magnet for a gesture on this chart. Ctrl/Cmd is tracked by key as well
   * as read off the event, because the chart's own crosshair events do not
   * reliably carry the modifier, and because a key press produces no pointer
   * event at all — the preview has to update from the last known position.
   * `magnetFor` applies TradingView's rule that the modifier *inverts* the
   * toolbar setting rather than adding to it.
   */
  const magnetNow = (e?: { ctrlKey?: boolean; metaKey?: boolean } | null, release = false) =>
    magnetFor(
      {
        ctrlKey: ctrlHeldRef.current || Boolean(e?.ctrlKey),
        metaKey: Boolean(e?.metaKey),
      },
      { release },
    );
  const chartColorsRef = useRef(DEFAULT_CHART_COLORS);

  const indicators = useChartStore((s) => s.indicators);
  const hidden = useChartStore((s) => s.hidden);
  const config = useChartStore((s) => s.config);
  /** Order walls: the spot book behind this chart, BTC only for now. */
  const wallsBook = cleanSym(symbol) === "BTCUSDT" ? "BTCUSDT" : null;
  const [wallsStatus, setWallsStatus] = useState<"connecting" | "live" | "down">("connecting");
  const wallsOptions = useMemo<WallsOptions>(
    () => ({
      minQty: config.wallsMinQty,
      maxQty: config.wallsMaxQty,
      history: config.wallsHistory,
      profile: config.wallsProfile,
      labels: config.wallsLabels,
      maxAuto: config.wallsMaxAuto,
      // Hidden still records: the feed stays subscribed, it just draws nothing.
      hidden: hidden.walls,
    }),
    [config.wallsMinQty, config.wallsMaxQty, config.wallsHistory, config.wallsProfile, config.wallsLabels, config.wallsMaxAuto, hidden.walls],
  );
  const userEMAs = useChartStore((s) => s.userEMAs);
  const removeUserEMA = useChartStore((s) => s.removeUserEMA);
  const toggleUserEMAHidden = useChartStore((s) => s.toggleUserEMAHidden);
  const adxStyle = useChartStore((s) => s.adxStyle);
  const squeezeStyle = useChartStore((s) => s.squeezeStyle);
  const indicatorOverlays = useChartStore((s) => s.indicatorOverlays);
  const paneZOrder = useChartStore((s) => s.paneZOrder);
  const setPaneZOrder = useChartStore((s) => s.setPaneZOrder);
  const mainPaneOrder = useChartStore((s) => s.mainPaneOrder);
  const setMainPaneOrder = useChartStore((s) => s.setMainPaneOrder);
  const logScale = useChartStore((s) => s.logScale);
  const indicatorLogScale = useChartStore((s) => s.indicatorLogScale);
  const mainPriceScaleMode = useChartStore((s) => s.mainPriceScaleMode);
  const mainPriceScaleInverted = useChartStore((s) => s.mainPriceScaleInverted);
  const pillsCollapsed = useChartStore((s) => s.pillsCollapsed);
  const subPanesHidden = useChartStore((s) => s.subPanesHidden);
  const showBarCountdown = useChartStore((s) => s.showBarCountdown);
  const showHighLowLines = useChartStore((s) => s.showHighLowLines);
  const vwapStyle = useChartStore((s) => s.vwapStyle);
  // Anchored VWAP is an intraday study: it is drawn on minute timeframes only
  // ("1M" is a month, hence the lowercase test). Toggling it on elsewhere
  // keeps the setting but draws nothing, and it returns on a minute chart.
  const vwapShown = indicators.vwap && timeframe.endsWith("m");
  const vrvpStyle = useChartStore((s) => s.vrvpStyle);
  const keyLevelsStored = useChartStore((s) => s.keyLevels);
  // Configs saved before a section (e.g. sessions) existed arrive without it.
  const keyLevelsCfg = useMemo(() => withKeyLevelDefaults(keyLevelsStored), [keyLevelsStored]);
  const sessionLevelsOn = Object.values(keyLevelsCfg.sessions).some((x) => x.curr || x.prev);
  /** Daily/4h/monthly (and 15m for sessions) candles from the exchange, so the
   *  levels don't depend on how much history the chart's timeframe has loaded. */
  const keyLevelSources = useKeyLevelSources(symbol, indicators.keylevels, sessionLevelsOn);
  const keyLevelSourcesRef = useRef(keyLevelSources);
  keyLevelSourcesRef.current = keyLevelSources;
  const chartColors = useChartStore((s) => s.chartColors);
  chartColorsRef.current = chartColors;
  /** Volume bar colour for a candle: the candle palette's own, see `volumeColor`. */
  const volColor = (k: { open: number; close: number }) =>
    volumeColor(chartColorsRef.current, k.close >= k.open);
  const chartType = useChartStore((s) => s.chartType);
  const tool = useChartStore((s) => s.tool);
  const setTool = useChartStore((s) => s.setTool);
  const removeIndicator = useChartStore((s) => s.removeIndicator);
  const toggleHidden = useChartStore((s) => s.toggleHidden);
  const setSettingsTarget = useChartStore((s) => s.setSettingsTarget);
  const setIndicatorOverlay = useChartStore((s) => s.setIndicatorOverlay);
  const openAlertDialog = useChartStore((s) => s.openAlertDialog);
  const setCurrentLivePrice = useChartStore((s) => s.setCurrentLivePrice);

  // Bar replay state (drives the truncated candle feed below).
  const replayActive = useReplayStore((s) => s.active);
  const replayPicking = useReplayStore((s) => s.picking);
  const replayPlaying = useReplayStore((s) => s.playing);
  const replaySpeed = useReplayStore((s) => s.speed);
  // NOTE: cursorIndex is intentionally NOT subscribed as a selector — it changes
  // up to ~60×/s, and re-rendering this large component per tick crashes the
  // renderer. The feed reads it imperatively and coalesces to one frame (below).
  const drawingsApi = useDrawings();
  // Note: useAlertMonitor relies on lastPrice (state); see below where it's invoked.

  // Refs to avoid recreating subscribeClick on every tool change
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const drawingsApiRef = useRef(drawingsApi);
  drawingsApiRef.current = drawingsApi;
  const setToolRef = useRef(setTool);
  setToolRef.current = setTool;
  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  const timeframeRef = useRef(timeframe);
  timeframeRef.current = timeframe;
  const configRef = useRef(config);
  configRef.current = config;

  const [chartContextMenu, setChartContextMenu] = useState<{ x: number; y: number; price: number; region: "chart" | "scale" } | null>(null);
  /** Price the touch "+" was tapped at; non-null while its sheet is open. */
  const [quickActionsPrice, setQuickActionsPrice] = useState<number | null>(null);
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [lastPrice, setLastPrice] = useState<{ value: number; pct: number } | null>(null);
  // True while the newest bar is scrolled out of view to the right — what
  // shows the "back to now" button. Set from the logical-range handler.
  const [awayFromLive, setAwayFromLive] = useState(false);
  const [lastValues, setLastValues] = useState<LastValues>({});
  const [paneOffsets, setPaneOffsets] = useState<PaneOffset[]>([]);
  // Whether each pane's price scale is currently in auto-scale mode, so the
  // "A" button can highlight like "L" does — keyed the same as those buttons
  // ("main" | IndicatorKey). Undefined reads as true (the library's default).
  // Re-synced after any mouseup, since dragging the price scale flips this
  // off internally with no public change event to subscribe to.
  const [autoScaleOn, setAutoScaleOn] = useState<Record<string, boolean>>({});
  const [measure, setMeasure] = useState<MeasureState>(INITIAL_MEASURE);
  /** Bumping this tears down and rebuilds the live subscription. Used when
   *  the socket looks healthy but this symbol's stream has gone quiet. */
  const [feedNonce, setFeedNonce] = useState(0);
  const lastResubAtRef = useRef(0);
  /*
   * This chart's own stream clock, separate from the global `markChartTick`.
   *
   * The global one exists for the status badge and is written only by the
   * focused pane, so in a multi-chart layout every other pane's repair loop
   * was reading somebody else's ticks: a streaming pane beside a focused
   * stock or macro chart saw "no tick, ever", rebuilt its subscription after
   * a minute and then spliced a REST tail over its live bar every five
   * seconds. Deltas of `Date.now()` only, never compared with exchange times,
   * so a wrong system clock cannot skew them.
   */
  const lastTickAtRef = useRef(0);
  const lastKlineAtRef = useRef(0);
  const lastFullFetchAtRef = useRef(0);
  /** Price scales the user had on manual when a load began; see the load effect. */
  const manualScalesRef = useRef(new Set<ISeriesApi<SeriesType>>());
  /** `symbol|timeframe` the load effect last ran for; see `resubscribeOnly`. */
  const loadedKeyRef = useRef<string | null>(null);
  const [dragKey, setDragKey] = useState<IndicatorKey | null>(null);
  const pointerDragRef = useRef<{ key: IndicatorKey } | null>(null);
  const [renderTick, setRenderTick] = useState(0);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [previewState, setPreviewState] = useState<{
    first: { time: number; price: number } | null;
    extra: Array<{ time: number; price: number }>;
    cursor: { time: number; price: number } | null;
  } | null>(null);
  const [magnetTarget, setMagnetTarget] = useState<{ time: number; price: number } | null>(null);
  const [squeezePts, setSqueezePts] = useState<SqueezePoint[]>([]);
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const latestCrosshairParamRef = useRef<MouseEventParams<Time> | null>(null);
  const paneOffsetsRef = useRef(paneOffsets);
  paneOffsetsRef.current = paneOffsets;
  const indicatorPaneIdxRef = useRef<Record<"rsi" | "stochrsi" | "macd" | "adx" | "squeeze" | "vumanchu", number>>(
    { rsi: 1, stochrsi: 2, macd: 3, adx: 4, squeeze: 5, vumanchu: 6 },
  );

  /*
   * Drive alerts off the live price tick — from the focused pane only.
   *
   * The monitor reads the module-level candle ref for its RSI and MACD
   * conditions and for interpolating a sloped line to "now", and that ref
   * belongs to the focused pane. An unfocused pane running the monitor would
   * evaluate *its* symbol's alerts against *another* chart's candles, which is
   * worse than not evaluating them: a wrong fire cannot be told from a right
   * one. A null price is the hook's own "do nothing" input.
   *
   * The cost is that alerts only fire for the pane you are working on, which
   * is what the app did before layouts existed. Firing for every open pane
   * means giving the monitor its own candles per symbol, not relaxing this.
   */
  useAlertMonitor(symbol, active ? (lastPrice?.value ?? null) : null);

  /*
   * Claim the single-slot registries while this pane is the focused one.
   *
   * Registered from here rather than from the chart-creation effect so the
   * hand-over happens on every focus change, not once per mount: with two
   * charts up, whichever mounted last would otherwise own undo's viewport,
   * the snapshot button and the crosshair aimer forever. `renderTick` is in
   * the deps so a pane that is focused before its chart exists still claims
   * them on the next repaint.
   */
  useEffect(() => {
    if (!active) return;
    if (viewportApplierRef.current) registerViewportApplier(viewportApplierRef.current);
    if (chartCaptureRef.current) registerChartCapture(chartCaptureRef.current);
    if (pricePerPixelRef.current) registerPricePerPixel(pricePerPixelRef.current);
    if (crosshairAimerRef.current) registerCrosshairAimer(crosshairAimerRef.current);
    registerIndicatorLevels((time) => {
      const out: number[] = [];
      for (const serie of overlayLevelsRef.current.values()) {
        const v = valueAtTime(serie, time);
        if (v !== null) out.push(v);
      }
      return out;
    });
    // The candle ref means "the focused chart's candles", so it moves too.
    globalCandlesRef.current = candlesRef.current;
  }, [active, renderTick]);

  // TradingView's High/Low price lines; see the hook. Called here because
  // effect order is part of the behaviour.
  useHighLowLines(showHighLowLines, { chartRef, candleSeriesRef, candlesRef, hiTagRef, loTagRef });
  useExtendedHoursLine(symbol, candleSeriesRef);

  // Helper — compute pane top offsets from chart layout
  function recomputePaneOffsets() {
    if (!chartRef.current) return;
    const panes = chartRef.current.panes();
    let top = 0;
    const offsets: PaneOffset[] = panes.map((p) => {
      const h = p.getHeight();
      const o = { top, height: h };
      top += h;
      return o;
    });
    setPaneOffsets(offsets);
  }

  // Re-read each pane's actual autoScale flag off its series, so the "A"
  // button's highlight reflects reality after a price-scale drag (which
  // flips it off internally) without a public event to react to instead.
  function resyncAutoScaleStates() {
    const next: Record<string, boolean> = {};
    const bySeries: Record<string, ISeriesApi<SeriesType> | null> = {
      main: candleSeriesRef.current,
      rsi: rsiRef.current,
      stochrsi: stochRsiKRef.current,
      macd: macdRef.current,
      adx: adxRef.current,
      squeeze: squeezeHistRef.current,
      vumanchu: vmcWt2Ref.current,
    };
    for (const [key, s] of Object.entries(bySeries)) {
      if (s) next[key] = s.priceScale().options().autoScale;
    }
    // Keep the previous object when nothing changed: this runs on every
    // pointer release, and a fresh object would re-render the whole chart.
    setAutoScaleOn((prev) => {
      const keys = Object.keys(next);
      const same =
        keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === next[k]);
      return same ? prev : next;
    });
  }

  // Create chart once
  useEffect(() => {
    if (!containerRef.current) return;

    // Captured for the cleanup: the ref object never changes, but the lint
    // rule cannot know that and the warning is worth not carrying.
    const overlayLevels = overlayLevelsRef.current;
    const initColors = chartColorsRef.current;
    // The library's time scale, reading times in the viewer's zone rather
    // than UTC (see local-time.ts). The data stays in real UTC seconds.
    const localTime = new LocalTimeScale();
    localTime.setIntraday(timeframeToSeconds(initialTimeframeRef.current) < 86_400);
    localTimeRef.current = localTime;
    const chart = createChartEx<Time, LocalTimeScale>(containerRef.current, localTime, {
      localization: { timeFormatter: localTime.formatCrosshair },
      layout: {
        background: { color: initColors.bg },
        textColor: TV_COLORS.text,
        fontFamily: "var(--font-sans), Inter, system-ui, sans-serif",
        fontSize: 12,
        panes: { separatorColor: TV_COLORS.border, separatorHoverColor: TV_COLORS.border },
      },
      grid: {
        vertLines: { color: initColors.gridLines },
        horzLines: { color: initColors.gridLines },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: TV_COLORS.textMuted, width: 1, style: 3, labelBackgroundColor: TV_COLORS.panel },
        horzLine: { color: TV_COLORS.textMuted, width: 1, style: 3, labelBackgroundColor: TV_COLORS.panel },
      },
      rightPriceScale: {
        borderColor: TV_COLORS.border,
        textColor: TV_COLORS.textMuted,
        // Less headroom above the highest bar (default top is ~0.2, which on a
        // log scale squeezes the candles). Bottom leaves room for the volume overlay.
        scaleMargins: { top: 0.06, bottom: 0.08 },
      },
      timeScale: {
        borderColor: TV_COLORS.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 12,
        barSpacing: 8,
      },
      autoSize: true,
    });
    // Auto scale glides to each new range instead of jumping (before any series).
    installSmoothAutoscale(chart);

    // PANE 0 — Candles + EMAs
    candleSeriesRef.current = chart.addSeries(CandlestickSeries, {
      upColor: initColors.bodyUp,
      downColor: initColors.bodyDown,
      borderUpColor: initColors.borderUp,
      borderDownColor: initColors.borderDown,
      wickUpColor: initColors.wickUp,
      wickDownColor: initColors.wickDown,
      priceLineColor: TV_COLORS.textMuted,
      priceLineStyle: 2,
    });

    const initChartType = useChartStore.getState().chartType;
    lineSeriesRef.current = chart.addSeries(LineSeries, {
      color: "#2962ff",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: initChartType === "line",
    });
    areaSeriesRef.current = chart.addSeries(AreaSeries, {
      lineColor: "#2962ff",
      topColor: "rgba(41,98,255,0.4)",
      bottomColor: "rgba(41,98,255,0.0)",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: initChartType === "area",
    });
    if (initChartType !== "candles") {
      candleSeriesRef.current.applyOptions({ visible: false });
    }
    // The time axis only labels times some series has a point at, so in bar
    // replay — where the data stops at the playhead — it went blank to the
    // right of the current bar. This series holds whitespace (time, no value)
    // for the bars still to come: nothing is drawn and nothing is scaled, but
    // the axis keeps reading the hours ahead, as TradingView's does.
    futureAxisRef.current = chart.addSeries(LineSeries, {
      color: "rgba(0,0,0,0)",
      lineVisible: false,
      pointMarkersVisible: false,
      crosshairMarkerVisible: false,
      priceLineVisible: false,
      lastValueVisible: false,
      autoscaleInfoProvider: () => null,
    });

    chartRef.current = chart;

    // Click handler — drawing tools
    const handleChartClick = (param: MouseEventParams) => {
      if (!param.point || !candleSeriesRef.current) return;
      const rawPrice = candleSeriesRef.current.coordinateToPrice(param.point.y);
      if (rawPrice === null || !isFinite(rawPrice as number)) return;
      let price: number = rawPrice as number;

      // Resolve cursor time — extrapolate past last candle if needed
      const intervalSec = timeframeToSeconds(
        useChartStore.getState().timeframe,
      );
      let resolvedTime: number | null = param.time ? Number(param.time) : null;
      if (resolvedTime === null) {
        resolvedTime = xToTime(
          chart,
          param.point.x,
          candlesRef.current,
          intervalSec,
        );
      }

      // Bar-replay start picker: a click chooses the bar to begin replay from.
      if (useReplayStore.getState().picking) {
        const arr = replayFullRef.current.length ? replayFullRef.current : candlesRef.current;
        if (resolvedTime !== null && arr.length) {
          let idx = arr.findIndex((c) => c.time >= resolvedTime!);
          if (idx === -1) idx = arr.length - 1;
          useReplayStore.getState().setTotal(arr.length);
          useReplayStore.getState().setStart(idx);
          // Deliberately do NOT move the viewport: the later candles just vanish
          // in place, leaving room to the right for replay to reveal them.
        }
        return;
      }

      // Magnet: Ctrl held, or the persistent magnet-mode toggle → snap price
      // to the nearest candle OHLC or other drawing's level
      const clickMagnet = magnetNow(param.sourceEvent);
      if (clickMagnet.on && resolvedTime !== null) {
        const snapped = magnetSnap(
          price,
          resolvedTime,
          candlesRef.current,
          undefined,
          magnetRadius(candleSeriesRef.current, param.point.y),
          clickMagnet.strength,
        );
        if (snapped !== null) price = snapped;
      }

      // Measure dismiss: any non-shift click in "done" phase clears it
      // (Shift+click is handled by capture-phase listener on outerRef)
      if (measureRef.current.phase === "done" && !param.sourceEvent?.shiftKey) {
        setMeasure(INITIAL_MEASURE);
      }

      /*
       * A touch tap on a drawing selects it. The drawings' own hit areas are
       * inert on touch while unselected (so a drag over one pans the chart),
       * which leaves this tap as the only way to pick one — found by
       * geometry, since the browser can no longer say what was tapped. A
       * mouse still hits the shapes directly.
       */
      if (
        (toolRef.current === "cursor" || toolRef.current === "eraser") &&
        lastPointerTypeRef.current !== "mouse" &&
        outerRef.current &&
        containerRef.current
      ) {
        const cr = containerRef.current.getBoundingClientRect();
        const id = drawingIdAtPoint(outerRef.current, cr.left + param.point.x, cr.top + param.point.y);
        if (id) {
          useDrawingsStore.getState().setSelected(id);
          return;
        }
      }

      // Cursor click on empty chart area → deselect any selected drawing
      if (toolRef.current === "cursor") {
        useDrawingsStore.getState().setSelected(null);
        return;
      }

      if (toolRef.current === "hline") {
        void drawingsApiRef.current.add({
          id: generateId(),
          kind: "hline",
          symbol: symbolRef.current,
          price,
          ...(useChartStore.getState().toolDefaults["hline"] ?? {}),
        });
        setToolRef.current("cursor");
        return;
      }

      if (toolRef.current === "vline") {
        if (resolvedTime === null) return;
        void drawingsApiRef.current.add({
          id: generateId(),
          kind: "vline",
          symbol: symbolRef.current,
          time: resolvedTime,
          ...(useChartStore.getState().toolDefaults["vline"] ?? {}),
        });
        setToolRef.current("cursor");
        return;
      }

      if (toolRef.current === "hray") {
        if (resolvedTime === null) return;
        void drawingsApiRef.current.add({
          id: generateId(),
          kind: "hray",
          symbol: symbolRef.current,
          anchor: { time: resolvedTime, price },
          ...(useChartStore.getState().toolDefaults["hray"] ?? {}),
        });
        setToolRef.current("cursor");
        return;
      }

      if (toolRef.current === "text") {
        if (resolvedTime === null) return;
        void drawingsApiRef.current.add({
          id: generateId(),
          kind: "text",
          symbol: symbolRef.current,
          anchor: { time: resolvedTime, price },
          text: "",
          ...(useChartStore.getState().toolDefaults["text"] ?? {}),
        } as Parameters<typeof drawingsApiRef.current.add>[0]);
        setToolRef.current("cursor");
        return;
      }

      // Callout: click 1 = the point it marks, click 2 = the text-box position.
      if (toolRef.current === "callout") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const first = firstPointRef.current;
        if (!first) {
          firstPointRef.current = { time, price };
          setPreviewState({ first: { time, price }, extra: [], cursor: { time, price } });
        } else {
          void drawingsApiRef.current.add({
            id: generateId(),
            kind: "callout",
            symbol: symbolRef.current,
            anchor: first,
            target: { time, price },
            text: "",
            ...(useChartStore.getState().toolDefaults["callout"] ?? {}),
          } as Parameters<typeof drawingsApiRef.current.add>[0]);
          firstPointRef.current = null;
          setPreviewState(null);
          setToolRef.current("cursor");
        }
        return;
      }

      // XABCD harmonic: five clicks (X, A, B, C, D).
      if (toolRef.current === "xabcd") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        placementPointsRef.current.push({ time, price });
        if (placementPointsRef.current.length >= 5) {
          void drawingsApiRef.current.add({
            id: generateId(),
            kind: "xabcd",
            symbol: symbolRef.current,
            points: [...placementPointsRef.current],
            ...(useChartStore.getState().toolDefaults["xabcd"] ?? {}),
          } as Parameters<typeof drawingsApiRef.current.add>[0]);
          placementPointsRef.current = [];
          setPreviewState(null);
          setToolRef.current("cursor");
        } else {
          const pts = placementPointsRef.current;
          setPreviewState({ first: pts[0] ?? null, extra: pts.slice(1), cursor: { time, price } });
        }
        return;
      }

      if (
        toolRef.current === "trendline" ||
        toolRef.current === "ray" ||
        toolRef.current === "arrow"
      ) {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const first = firstPointRef.current;
        const kind = toolRef.current;
        if (!first) {
          firstPointRef.current = { time, price };
          setPreviewState({ first: { time, price }, extra: [], cursor: { time, price } });
        } else {
          let b = { time, price };
          if ((shiftHeldRef.current || param.sourceEvent?.shiftKey) && candleSeriesRef.current) {
            b = constrainToAxis(chart, candleSeriesRef.current, candlesRef.current, intervalSec, first, b);
          }
          void drawingsApiRef.current.add({
            id: generateId(),
            kind,
            symbol: symbolRef.current,
            a: first,
            b,
            ...(useChartStore.getState().toolDefaults[kind] ?? {}),
          } as Parameters<typeof drawingsApiRef.current.add>[0]);
          firstPointRef.current = null;
          setPreviewState(null);
          setToolRef.current("cursor");
        }
        return;
      }

      if (toolRef.current === "long" || toolRef.current === "short") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const kind = toolRef.current;
        const entry = price;
        // Default distance: ~8% of visible price range so the box is proportional on screen
        const mainPaneH = paneOffsetsRef.current[0]?.height ?? 400;
        const priceTop = candleSeriesRef.current?.coordinateToPrice(10) ?? null;
        const priceBot = candleSeriesRef.current?.coordinateToPrice(mainPaneH - 10) ?? null;
        const visibleRange =
          priceTop !== null && priceBot !== null
            ? Math.abs((priceTop as number) - (priceBot as number))
            : null;
        const dist = visibleRange ? visibleRange * 0.16 : Math.abs(entry) * 0.01 || 1;
        const target = kind === "long" ? entry + dist : entry - dist;
        const stop = kind === "long" ? entry - dist : entry + dist;
        const intervalSec = timeframeToSeconds(
          useChartStore.getState().timeframe,
        );
        // Default width: fixed pixel target so the box looks the same regardless of zoom/timeframe
        const tsOpts = chart.timeScale().options() as { barSpacing?: number };
        const barSpacing = tsOpts.barSpacing ?? 8;
        const widthBars = Math.max(3, Math.round(144 / barSpacing));
        const timeB = time + widthBars * intervalSec;
        const defaults = useChartStore.getState().toolDefaults[kind] ?? {};
        void drawingsApiRef.current.add({
          id: generateId(),
          kind,
          symbol: symbolRef.current,
          entry,
          stop,
          target,
          timeA: time,
          timeB,
          ...defaults,
        } as Parameters<typeof drawingsApiRef.current.add>[0]);
        firstPointRef.current = null;
        setPreviewState(null);
        setToolRef.current("cursor");
        return;
      }

      if (toolRef.current === "price-range") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const first = firstPointRef.current;
        if (!first) {
          firstPointRef.current = { time, price };
          setPreviewState({ first: { time, price }, extra: [], cursor: { time, price } });
        } else {
          void drawingsApiRef.current.add({
            id: generateId(),
            kind: "price-range",
            symbol: symbolRef.current,
            priceA: first.price,
            priceB: price,
            timeA: first.time,
            timeB: time,
            ...(useChartStore.getState().toolDefaults["price-range"] ?? {}),
          });
          firstPointRef.current = null;
          setPreviewState(null);
          setToolRef.current("cursor");
        }
        return;
      }

      if (toolRef.current === "rectangle") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const first = firstPointRef.current;
        if (!first) {
          firstPointRef.current = { time, price };
          setPreviewState({ first: { time, price }, extra: [], cursor: { time, price } });
        } else {
          void drawingsApiRef.current.add({
            id: generateId(),
            kind: "rectangle",
            symbol: symbolRef.current,
            a: { time: first.time, price: first.price },
            b: { time, price },
            ...(useChartStore.getState().toolDefaults["rectangle"] ?? {}),
          });
          firstPointRef.current = null;
          setPreviewState(null);
          setToolRef.current("cursor");
        }
        return;
      }

      if (toolRef.current === "date-range") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const first = firstPointRef.current;
        if (!first) {
          firstPointRef.current = { time, price };
          setPreviewState({ first: { time, price }, extra: [], cursor: { time, price } });
        } else {
          void drawingsApiRef.current.add({
            id: generateId(),
            kind: "date-range",
            symbol: symbolRef.current,
            timeA: first.time,
            timeB: time,
            ...(useChartStore.getState().toolDefaults["date-range"] ?? {}),
          });
          firstPointRef.current = null;
          setPreviewState(null);
          setToolRef.current("cursor");
        }
        return;
      }

      if (toolRef.current === "fib-retracement") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const first = firstPointRef.current;
        if (!first) {
          firstPointRef.current = { time, price };
          setPreviewState({ first: { time, price }, extra: [], cursor: { time, price } });
        } else {
          void drawingsApiRef.current.add({
            id: generateId(),
            kind: "fib-retracement",
            symbol: symbolRef.current,
            a: first,
            b: { time, price },
            levels: [...FIB_LEVELS_DEFAULT],
            ...(useChartStore.getState().toolDefaults["fib-retracement"] ?? {}),
          });
          firstPointRef.current = null;
          setPreviewState(null);
          setToolRef.current("cursor");
        }
        return;
      }

      if (
        toolRef.current === "parallel-channel" ||
        toolRef.current === "fib-extension" ||
        toolRef.current === "pitchfork"
      ) {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const kind = toolRef.current;
        placementPointsRef.current.push({ time, price });
        if (placementPointsRef.current.length >= 3) {
          const [a, b, c] = placementPointsRef.current;
          void drawingsApiRef.current.add({
            id: generateId(),
            kind,
            symbol: symbolRef.current,
            a,
            b,
            c,
            ...(kind === "fib-extension" ? { levels: FIB_EXT_RATIOS_DEFAULT } : {}),
            ...(useChartStore.getState().toolDefaults[kind] ?? {}),
          } as Parameters<typeof drawingsApiRef.current.add>[0]);
          placementPointsRef.current = [];
          setPreviewState(null);
          setToolRef.current("cursor");
        } else {
          // Update preview with the new accumulated point
          const pts = placementPointsRef.current;
          setPreviewState({
            first: pts[0] ?? null,
            extra: pts.slice(1),
            cursor: { time, price },
          });
        }
        return;
      }

      if (toolRef.current === "measure") {
        if (resolvedTime === null) return;
        const time = resolvedTime;
        const current = measureRef.current;
        if (current.phase === "idle") {
          setMeasure({
            phase: "placing",
            a: { time, price },
            b: { time, price },
          });
        } else if (current.phase === "placing") {
          setMeasure({
            phase: "done",
            a: current.a,
            b: { time, price },
          });
        } else {
          setMeasure({
            phase: "placing",
            a: { time, price },
            b: { time, price },
          });
        }
      }
    };

    // Crosshair handler
    chart.subscribeCrosshairMove((param) => {
      latestCrosshairParamRef.current = param;
      // Compute the cursor's (time, price) — used by placement preview + magnet
      let cursorTime: number | null = null;
      let cursorPrice: number | null = null;
      if (param.point && candleSeriesRef.current) {
        const p = candleSeriesRef.current.coordinateToPrice(param.point.y);
        if (p !== null && isFinite(p as number)) {
          cursorPrice = p as number;
          if (param.time) {
            cursorTime = Number(param.time);
          } else {
            // Past last candle / before first — extrapolate
            const intervalSec = timeframeToSeconds(
              useChartStore.getState().timeframe,
            );
            cursorTime = xToTime(
              chart,
              param.point.x,
              candlesRef.current,
              intervalSec,
            );
          }
        }
      }

      // Magnet target: when Ctrl is held (or magnet mode is on) + tool active
      // + cursor over chart
      const t = toolRef.current;
      const tracksMagnet =
        t !== "cursor" &&
        t !== "eraser" &&
        cursorTime !== null &&
        cursorPrice !== null;
      const magnet = magnetNow(param.sourceEvent);
      if (magnet.on && tracksMagnet) {
        const snapped = magnetSnap(
          cursorPrice!,
          cursorTime!,
          candlesRef.current,
          undefined,
          param.point ? magnetRadius(candleSeriesRef.current, param.point.y) : undefined,
          magnet.strength,
        );
        setMagnetTarget({ time: cursorTime!, price: snapped ?? cursorPrice! });
      } else {
        setMagnetTarget((prev) => (prev === null ? prev : null));
      }

      // Measure preview — works for both the measure tool and Shift+Click shortcut
      if (
        (toolRef.current === "measure" || measureRef.current.phase === "placing") &&
        measureRef.current.phase === "placing" &&
        cursorTime !== null &&
        cursorPrice !== null
      ) {
        setMeasure((prev) =>
          prev.phase === "placing"
            ? { ...prev, b: { time: cursorTime!, price: cursorPrice! } }
            : prev,
        );
      }

      // Drawing-tool placement preview (follow cursor between clicks)
      if (cursorTime !== null && cursorPrice !== null) {
        lastCursorRef.current = { time: cursorTime, price: cursorPrice };
        // Apply snap to preview cursor if Ctrl held
        let pc: { time: number; price: number } = { time: cursorTime, price: cursorPrice };
        if (magnet.on) {
          const snapped = magnetSnap(
            cursorPrice,
            cursorTime,
            candlesRef.current,
            undefined,
            param.point ? magnetRadius(candleSeriesRef.current, param.point.y) : undefined,
            magnet.strength,
          );
          if (snapped !== null) pc = { time: cursorTime, price: snapped };
        }
        // Shift held → constrain the preview to horizontal/vertical for line tools.
        // Uses our tracked ref because the chart's move events don't reliably
        // carry the modifier state.
        if (
          shiftHeldRef.current &&
          firstPointRef.current &&
          AXIS_CONSTRAIN_TOOLS.has(toolRef.current) &&
          candleSeriesRef.current
        ) {
          const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
          pc = constrainToAxis(chart, candleSeriesRef.current, candlesRef.current, intervalSec, firstPointRef.current, pc);
        }
        setPreviewState((prev) => (prev ? { ...prev, cursor: pc } : prev));
      }

      if (!param.time || !candleSeriesRef.current) {
        if (hoverKeyRef.current !== null) {
          hoverKeyRef.current = null;
          setHover(null);
        }
        return;
      }
      const data = param.seriesData.get(candleSeriesRef.current);
      const vol = volumeSeriesRef.current
        ? param.seriesData.get(volumeSeriesRef.current)
        : null;
      if (data && "open" in data) {
        const o = data.open as number;
        const c = data.close as number;
        /*
         * Only re-render when the legend would actually read differently.
         *
         * This fires on every pointer move, and on a phone that is a touch
         * stream at the display's refresh rate — each one was re-rendering
         * the whole chart component and its overlays, which is what made the
         * crosshair lag behind the finger and then jump. Within one candle
         * the OHLC line is identical, so the only move worth a render is one
         * that crosses into another bar (or a tick that changes the live
         * bar's close, which arrives about once a second, not per pixel).
         */
        const key = `${param.time}:${c}:${vol && "value" in vol ? vol.value : 0}`;
        if (hoverKeyRef.current === key) return;
        hoverKeyRef.current = key;
        setHover({
          o,
          h: data.high as number,
          l: data.low as number,
          c,
          v: vol && "value" in vol ? (vol.value as number) : 0,
          time: Number(param.time),
          pct: o === 0 ? 0 : ((c - o) / o) * 100,
        });
      }
    });

    // Re-render the SVG overlays (drawings, order lines, measure) on pan / zoom
    // so their pixel coords stay in sync with the chart's own canvas. A plain
    // setState here lags visibly behind the chart during a drag: the canvas
    // repaints synchronously/immediately as lightweight-charts handles the
    // pointer event, while a normal React state update is flushed on a later
    // tick. flushSync forces the overlay's re-render (and DOM commit) to
    // happen in the same tick as the chart's own update, eliminating the lag.
    //
    // At most once per frame, though. A pinch or a fast drag on a phone can
    // move the range several times between two paints, and each flushSync
    // re-rendered the whole chart component and every overlay inside the
    // touch handler, for positions nobody ever saw. The render now runs in
    // the next animation frame — which lightweight-charts paints in as well,
    // so the overlays still land in the same frame as the canvas.
    let tickRaf = 0;
    const bumpRenderTick = () => {
      if (tickRaf) return;
      tickRaf = requestAnimationFrame(() => {
        tickRaf = 0;
        flushSync(() => setRenderTick((t) => t + 1));
      });
    };
    const tsRangeHandler = () => bumpRenderTick();
    chart.timeScale().subscribeVisibleTimeRangeChange(tsRangeHandler);
    /*
     * The capabilities this chart can lend the rest of the app are built here,
     * where the chart object is in scope, but *registered* by the effect below
     * — each registry holds one function, and in a multi-chart layout they
     * belong to the focused pane. Registering here would give them to whichever
     * pane happened to mount last, so undo would pan someone else's chart.
     */
    // Undo/redo restoring pan/zoom.
    viewportApplierRef.current = (range) => {
      chart.timeScale().setVisibleLogicalRange({ from: range.from, to: range.to });
    };
    // A snapshot compositing the chart canvas with the SVG overlays, so UI
    // elsewhere (the header button) can grab the annotated view.
    chartCaptureRef.current = async () => {
      const root = outerRef.current;
      if (!root) return null;
      return composeChartPng(chart, root);
    };
    // The vertical scale, so keyboard nudging can move a drawing by whole
    // pixels regardless of the symbol's price magnitude.
    pricePerPixelRef.current = () => {
      const series = candleSeriesRef.current;
      if (!series) return null;
      const top = series.coordinateToPrice(100);
      const bottom = series.coordinateToPrice(200);
      if (top === null || bottom === null) return null;
      const perPixel = Math.abs((top as number) - (bottom as number)) / 100;
      return perPixel > 0 ? perPixel : null;
    };

    let zoomSaveTimer: ReturnType<typeof setTimeout> | null = null;
    let lastViewport: { from: number; to: number } | null = null;
    const logicalRangeHandler = () => {
      bumpRenderTick();
      // Keep the view shape fresh (span + right offset) while there is real data,
      // so a later symbol change can reproduce the same zoom + scroll position.
      const liveRange = chart.timeScale().getVisibleLogicalRange();
      // The newest bar is off the right edge once the range ends more than a
      // bar short of it. React drops the update when the value is unchanged,
      // so calling this on every pan frame costs nothing.
      setAwayFromLive(
        !!liveRange && candlesRef.current.length > 0 && liveRange.to < candlesRef.current.length - 2,
      );
      if (liveRange && liveRange.to > liveRange.from && candlesRef.current.length > 0) {
        viewShapeRef.current = {
          span: liveRange.to - liveRange.from,
          rightOffset: liveRange.to - (candlesRef.current.length - 1),
        };
      }
      if (zoomSaveTimer) clearTimeout(zoomSaveTimer);
      zoomSaveTimer = setTimeout(() => {
        const range = chart.timeScale().getVisibleLogicalRange();
        if (!range || range.to <= range.from) return;
        const bars = Math.round(range.to - range.from);
        if (bars >= 5 && bars <= 5000) {
          useChartStore.getState().setVisibleBars(bars);
        }
        // Remember where this chart was left, so a restart — or the phone
        // evicting the app — comes back to the same bars rather than to the
        // right edge. Debounced with the rest of this block, so a pan writes
        // once it settles, not once per frame.
        saveViewport(
          symbolRef.current,
          useChartStore.getState().timeframe,
          captureViewport(range, candlesRef.current.map((c) => c.time)),
        );
        // Push viewport op to unified history (skip during undo/redo application)
        if (!isApplyingHistory) {
          const before = lastViewport ?? { from: range.from, to: range.to };
          const after = { from: range.from, to: range.to };
          if (Math.abs(before.from - after.from) > 0.5 || Math.abs(before.to - after.to) > 0.5) {
            unifiedHistory.push({ kind: "viewport", before, after });
          }
        }
        lastViewport = { from: range.from, to: range.to };
      }, 600);
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(logicalRangeHandler);

    // ResizeObserver — recompute pane offsets when chart container resizes
    const ro = new ResizeObserver((entries) => {
      requestAnimationFrame(() => recomputePaneOffsets());
      const cr = entries[0]?.contentRect;
      if (cr) setContainerSize({ width: cr.width, height: cr.height });
    });
    ro.observe(containerRef.current);
    // mouseup on the chart container catches pane-separator drag-resizes
    // (ResizeObserver only fires on container resize, not internal pane layout changes)
    const onPaneMouseUp = () =>
      requestAnimationFrame(() => {
        recomputePaneOffsets();
        resyncAutoScaleStates();
      });
    containerRef.current.addEventListener("mouseup", onPaneMouseUp);
    // A finger never raises `mouseup` after a drag, so on a phone a price-axis
    // drag turned auto scale off while the "A" went on reading on. Any pointer
    // that ends anywhere re-reads the flags — on the window, in the capture
    // phase, so a release outside the chart (or one a handler stops) counts.
    // The re-read is a few option lookups and React drops an unchanged result.
    window.addEventListener("pointerup", onPaneMouseUp, true);
    window.addEventListener("pointercancel", onPaneMouseUp, true);
    window.addEventListener("touchend", onPaneMouseUp, true);

    // Right-click context menu — "Add alert at [price]"
    //
    // Touch is excluded, and that is the whole point of tracking the pointer
    // type. A long press is how lightweight-charts summons the crosshair on a
    // phone, and the browser raises `contextmenu` from that same gesture — so
    // every attempt to read a price popped this menu over the chart instead.
    // `preventDefault` still runs, to suppress the browser's own long-press
    // callout; only our menu is skipped. Adding an alert from touch goes
    // through the alerts sheet's "+", which opens the same dialog.
    const onPointerTypeProbe = (e: PointerEvent) => {
      lastPointerTypeRef.current = e.pointerType;
    };
    containerRef.current.addEventListener("pointerdown", onPointerTypeProbe, { capture: true });

    /*
     * Chart clicks and taps are recognised here rather than through
     * `chart.subscribeClick`.
     *
     * lightweight-charts counts clicks itself, and a second one inside 500ms
     * fires **no** click event at all unless it landed within a few pixels of
     * the first (5px for a mouse, 30px for a tap) — it is being held as the
     * possible second half of a double-click. Every two-point drawing — trend
     * line, ray, arrow, rectangle, fib, channel, long/short, the ranges,
     * XABCD, measure — is placed with two clicks that are deliberately far
     * apart, so placing one at any natural speed silently lost the second
     * point: the first stayed armed and nothing appeared. A one-click drawing
     * such as a horizontal line never shows it, which is why this read as
     * "some drawings don't work". It is worst on a phone, where the window is
     * 500ms either way and tapping is quick, but a fast mouse does it too.
     *
     * A click here is: press and release with the same pointer, little
     * movement (a bigger allowance for a finger than a mouse), not held long
     * enough to be a long-press, and starting on one of the chart's own
     * canvases. That last condition is what the library gave us for free: it
     * listens on its canvas, so anything stacked above — the drawings and
     * order-line SVGs, the indicator pills, the floating toolbar, the price
     * chip — never reached it. Without the check a tap on a drawing would
     * bubble up here and deselect it on release, and a tap on a toolbar
     * button would drop a drawing behind it.
     */
    const CLICK_SLOP_PX = { mouse: 5, touch: 12 };
    const LONG_PRESS_MS = 600;
    /** Past this, a press is a deliberate hold rather than a tap. */
    const TAP_MS = 250;
    const clickTrack = { id: -1, x: 0, y: 0, t: 0, ok: false };
    /*
     * Every press, whatever it landed on, so the crosshair can be cleaned up
     * after gestures that should never have raised one. `clickTrack` cannot
     * do this: it only follows presses on the chart's own canvases, and two
     * of the three cases here start somewhere else.
     */
    const pressTrack = { id: -1, x: 0, y: 0, t: 0, onScale: false, ok: false };

    const onAnyDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return; // the mouse has a real hover
      const el = containerRef.current;
      if (!el) return;
      const x = e.clientX - el.getBoundingClientRect().left;
      pressTrack.id = e.pointerId;
      pressTrack.x = e.clientX;
      pressTrack.y = e.clientY;
      pressTrack.t = Date.now();
      pressTrack.onScale = x > chart.timeScale().width();
      pressTrack.ok = true;
    };

    /*
     * The crosshair belongs to a deliberate hold on the chart, and nothing
     * else.
     *
     * lightweight-charts raises it from gestures that are not that: a quick
     * tap, and a press on the price scale — which is where the A and L
     * buttons sit, so adjusting the scale left a crosshair stuck across the
     * chart. Rather than try to stop the library mid-gesture, let it do what
     * it does and put the chart back afterwards: this is the one place that
     * decides whether a crosshair survives, so the rule holds however the
     * library decides to behave.
     */
    const onAnyUp = (e: PointerEvent) => {
      if (!pressTrack.ok || e.pointerId !== pressTrack.id) return;
      pressTrack.ok = false;
      const moved =
        Math.abs(e.clientX - pressTrack.x) > CLICK_SLOP_PX.touch ||
        Math.abs(e.clientY - pressTrack.y) > CLICK_SLOP_PX.touch;
      const held = Date.now() - pressTrack.t >= TAP_MS;
      // A drag is a pan or a scale drag; leave whatever the library did.
      if (moved) return;
      /*
       * A placement gesture is the one tap that *should* leave a crosshair
       * behind: it is the aim, and the confirm bar is about to be shown
       * against it. This runs in the capture phase, before `onClickUp`
       * clears the flag.
       */
      if (placing.active) return;
      // Same for an aim that is already placed: a tap on the price scale
      // must not take the armed cursor away with it.
      if (touchAimRef.current) return;
      if (pressTrack.onScale || !held) chart.clearCrosshairPosition();
    };

    /*
     * Placing a point by touch: press, slide, release.
     *
     * With a tool armed there was no way to see where a point would land
     * before committing it — a finger covers what it is pointing at, and the
     * crosshair only comes up on a long press, by which time you have
     * already decided. So while a tool is armed, pressing puts the crosshair
     * under the finger straight away and sliding moves it, with the preview
     * of the shape drawn from it; the point lands where the crosshair is when
     * the finger lifts, not where it first touched down.
     *
     * Panning and zooming are switched off for the duration, or the chart
     * would slide out from under the point being placed.
     */
    const placing = { active: false, x: 0, y: 0, fx: 0, fy: 0, ax: 0, ay: 0 };

    /*
     * The armed cursor moves by the finger's travel, not to the finger.
     *
     * Pressing used to throw the aim to wherever the finger landed, so the
     * cursor could not be nudged: every touch restarted it under a fingertip
     * that hides it. TradingView's mobile cursor is a trackpad — a finger
     * anywhere on the plot drags the cursor by its own displacement, and a tap
     * places the point where the cursor is. `fx/fy` is where the finger came
     * down and `ax/ay` where the aim was at that moment (both viewport px).
     */
    const relativeAim = (clientX: number, clientY: number) => {
      const el = containerRef.current;
      if (!el) return { x: clientX, y: clientY };
      const rect = el.getBoundingClientRect();
      const plotW = Math.min(rect.width, chart.timeScale().width());
      const paneH = paneOffsetsRef.current[0]?.height ?? rect.height;
      const x = Math.min(Math.max(placing.ax + (clientX - placing.fx), rect.left + 1), rect.left + plotW - 1);
      const y = Math.min(Math.max(placing.ay + (clientY - placing.fy), rect.top + 1), rect.top + paneH - 1);
      return { x, y };
    };

    /**
     * Put the crosshair under a viewport position. Shared by touch placement
     * and, through the registry below, by every drawing drag — a drag holds
     * pointer capture, so the chart's canvas never sees the moves and its
     * crosshair would otherwise stay frozen where the drag started.
     */
    const placeCrosshair = (
      clientX: number,
      clientY: number,
      excludeId?: string,
    ): boolean => {
      const el = containerRef.current;
      const series = candleSeriesRef.current;
      if (!el || !series) return false;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (x > chart.timeScale().width()) return false;
      const price = series.coordinateToPrice(y);
      const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
      const time = xToTime(chart, x, candlesRef.current, intervalSec);
      if (price === null || time === null) return false;
      /*
       * The crosshair shows where the point will LAND, not where the finger
       * is — the puck above shows the finger.
       *
       * This is TradingView's mobile model, and it is what makes a strong
       * magnet legible instead of broken. There the cursor puck tracks the
       * finger 1:1 while the crosshair and its price-scale label sit on the
       * snapped level, however far that is. Aiming the crosshair at the raw
       * finger instead — what this did — meant the axis label read a price
       * the point was never going to take, and nothing on screen said where
       * it *was* going.
       */
      const bars = candlesRef.current;
      // A drag (a drawing is named) may be a whole line moving by its body,
      // which keeps the strong magnet's release; placing a point does not.
      const magnet = magnetNow(null, excludeId !== undefined);
      let aimPrice = price as number;
      let aimTime: number = time;
      if (magnet.on) {
        const snapped = magnetSnap(
          price as number,
          time,
          bars,
          excludeId,
          magnetRadius(series, y),
          magnet.strength,
        );
        if (snapped !== null) {
          aimPrice = snapped;
          // Snap the vertical to the bar's own centre too, the way the
          // magnet's horizontal gate already picked that bar.
          const logical = chart.timeScale().coordinateToLogical(x);
          if (logical !== null && bars.length > 0 && logical >= 0 && logical <= bars.length - 1) {
            aimTime = bars[Math.round(logical)].time;
          }
        }
      }
      chart.setCrosshairPosition(aimPrice, aimTime as UTCTimestamp, series);
      return true;
    };

    /*
     * The cursor puck: a mark that follows the finger exactly, always.
     *
     * A finger covers what it points at, and with the magnet on the crosshair
     * is somewhere else entirely — so without this there is nothing on screen
     * that moves with the drag, and the gesture reads as frozen even while it
     * is working. TradingView's mobile app draws the same puck for the same
     * reason. It is positioned imperatively rather than through state: this
     * runs on every touch move, and a React render per move is what made the
     * crosshair lag behind the finger once before.
     */
    const movePuck = (clientX: number, clientY: number) => {
      const puck = puckRef.current;
      const el = outerRef.current;
      if (!puck || !el) return;
      if (lastPointerTypeRef.current === "mouse") return; // a mouse has its own cursor
      const rect = el.getBoundingClientRect();
      puck.style.transform = `translate(${clientX - rect.left}px, ${clientY - rect.top}px)`;
      puck.style.opacity = "1";
    };
    const hidePuck = () => {
      if (puckRef.current) puckRef.current.style.opacity = "0";
    };
    hidePuckRef.current = hidePuck;
    crosshairAimerRef.current = (cx: number, cy: number) => {
      // Every drawing drag routes through here (see `crosshair.ts`), so the
      // puck follows a dragged shape as well as a point being placed.
      movePuck(cx, cy);
      /*
       * A shape that can snap to its own levels sticks to where it started,
       * so a drag excludes the drawing being dragged — which is the selected
       * one. Placing a NEW point excludes nothing, and must not: the aim and
       * the click have to answer from the same set of levels or the
       * crosshair projects one price and the point takes another. That is
       * exactly what happened with a drawing left selected — the crosshair
       * skipped its level and the click snapped straight to it.
       */
      return placeCrosshair(cx, cy, useDrawingsStore.getState().selectedId ?? undefined);
    };

    const aimCrosshair = (clientX: number, clientY: number) => {
      setAim(clientX, clientY, true);
    };

    /**
     * Put the aim somewhere and remember it.
     *
     * `withPuck` is false when nothing is touching the screen — arming a tool
     * seeds the aim in the middle of the plot, and a puck with no finger
     * under it would be a lie.
     */
    const setAim = (clientX: number, clientY: number, withPuck: boolean) => {
      if (!placeCrosshair(clientX, clientY)) return;
      if (withPuck) movePuck(clientX, clientY);
      placing.x = clientX;
      placing.y = clientY;
      const el = containerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        touchAimRef.current = { x: clientX - rect.left, y: clientY - rect.top };
      }
    };
    setAimRef.current = setAim;

    const onPlaceMove = (e: PointerEvent) => {
      if (!placing.active || e.pointerId !== clickTrack.id) return;
      e.preventDefault();
      const aim = relativeAim(e.clientX, e.clientY);
      aimCrosshair(aim.x, aim.y);
    };

    const onClickDown = (e: PointerEvent) => {
      // A second pointer means a pinch or a multi-touch gesture, not a click.
      if (clickTrack.ok && e.pointerId !== clickTrack.id) {
        clickTrack.ok = false;
        /*
         * And it ends the placement gesture, which is the only thing that
         * ever gives panning and zooming back: `onClickUp` bails on an
         * unknown pointer, so without this a pinch while a tool was armed
         * left the chart unable to scroll or scale for good.
         */
        if (placing.active) {
          placing.active = false;
          chart.applyOptions({ handleScroll: true, handleScale: true });
        }
        return;
      }
      const target = e.target as Element | null;
      if (!target || target.tagName !== "CANVAS") return; // something above owns it
      // Also the signal the price-axis "+" uses to tell a real gesture from
      // the crosshair events the library emits on its own re-renders.
      canvasGestureAtRef.current = Date.now();
      clickTrack.id = e.pointerId;
      clickTrack.x = e.clientX;
      clickTrack.y = e.clientY;
      clickTrack.t = Date.now();
      clickTrack.ok = true;

      /*
       * `brush` and `highlighter` draw freehand from their own drag handler
       * (below), so they are not point-click tools: routing them through the
       * aim/confirm path would leave a confirm bar up after every stroke.
       */
      const armed =
        toolRef.current !== "cursor" &&
        toolRef.current !== "eraser" &&
        toolRef.current !== "brush" &&
        toolRef.current !== "highlighter";
      if (armed && e.pointerType !== "mouse" && !useReplayStore.getState().picking) {
        placing.active = true;
        placing.fx = e.clientX;
        placing.fy = e.clientY;
        const el = containerRef.current;
        const aim = touchAimRef.current;
        if (aim && el) {
          // An aim is already on the chart: the finger drags it from there.
          const rect = el.getBoundingClientRect();
          placing.ax = rect.left + aim.x;
          placing.ay = rect.top + aim.y;
          placing.x = placing.ax;
          placing.y = placing.ay;
          movePuck(placing.ax, placing.ay);
        } else {
          // No aim yet (the seed failed): start it under the finger.
          placing.ax = e.clientX;
          placing.ay = e.clientY;
          placing.x = e.clientX;
          placing.y = e.clientY;
          aimCrosshair(e.clientX, e.clientY);
        }
        chart.applyOptions({ handleScroll: false, handleScale: false });
      }
    };

    /**
     * Place a point at a viewport position, through the same handler a mouse
     * click goes through.
     *
     * Factored out of the pointer-up path because touch placement no longer
     * commits on release: the confirm button calls this instead.
     */
    const commitAt = (
      clientX: number,
      clientY: number,
      mods: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean } = {
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      },
    ) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      // Past the time scale's width is the price axis, which is not a
      // placement surface — lightweight-charts keeps its own gestures there.
      if (x > chart.timeScale().width()) return;
      // Match what the library's own param carried: the bar's timestamp while
      // the click is over the data, and nothing past the last bar so the
      // handler falls back to extrapolating.
      const logical = chart.timeScale().coordinateToLogical(x);
      const bars = candlesRef.current;
      const time =
        logical !== null && bars.length > 0 && logical >= 0 && logical <= bars.length - 1
          ? bars[Math.round(logical)].time
          : undefined;
      /*
       * Hand the handler the originating event's modifier state.
       *
       * This param is built here rather than coming from the library, and it
       * used to carry only the point and the time — so every
       * `param.sourceEvent?.…` test downstream read `undefined`. Ctrl could
       * not engage the magnet and Shift could not keep a finished measurement
       * on screen, with nothing to show why. The shape mirrors
       * lightweight-charts' own `TouchMouseEventData` so the handler cannot
       * tell the difference.
       */
      handleChartClick({
        point: { x, y },
        time,
        sourceEvent: {
          clientX,
          clientY,
          pageX: clientX + window.scrollX,
          pageY: clientY + window.scrollY,
          screenX: clientX,
          screenY: clientY,
          localX: x,
          localY: y,
          ...mods,
        },
      } as unknown as MouseEventParams);
    };

    const onClickUp = (e: PointerEvent) => {
      hidePuckRef.current?.();
      if (!clickTrack.ok || e.pointerId !== clickTrack.id) return;
      clickTrack.ok = false;
      const wasPlacing = placing.active;
      if (placing.active) {
        /*
         * Placing is over; give panning and zooming back. Whether this also
         * placed the point is decided below, by the same tap test a click
         * goes through: a tap places, a drag or a hold only moves the aim.
         *
         * It used to place unconditionally, so a point landed wherever the
         * finger came off the glass — press to bring the cursor up, slide to
         * read a level, and a drawing appeared on release without anyone
         * asking for one.
         */
        placing.active = false;
        chart.applyOptions({ handleScroll: true, handleScale: true });
      }
      const slop = e.pointerType === "mouse" ? CLICK_SLOP_PX.mouse : CLICK_SLOP_PX.touch;
      // A drag is a pan, and a long press is the crosshair — neither clicks.
      if (Math.abs(e.clientX - clickTrack.x) > slop) return;
      if (Math.abs(e.clientY - clickTrack.y) > slop) return;
      if (Date.now() - clickTrack.t > LONG_PRESS_MS) return;
      // A tap with a tool armed places the point at the cursor, which the
      // finger only steers — not under the finger itself.
      const at = wasPlacing ? { x: placing.x, y: placing.y } : { x: e.clientX, y: e.clientY };
      commitAt(at.x, at.y, {
        ctrlKey: e.ctrlKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
      });
    };

    /*
     * A cancelled pointer ends the gesture as surely as a lift does.
     *
     * Nothing used to clear `clickTrack`/`placing` on a cancel, so the chart
     * was left believing a finger was still down: the next press looked like
     * a second pointer and was dropped, and panning stayed switched off. The
     * browser stealing the touch was one way in — the `touch-action` write in
     * the tool effect closes that one — but an incoming call, a second finger
     * or the system back gesture all cancel a pointer too, and none of those
     * should cost the user a tap.
     */
    const onClickCancel = (e: PointerEvent) => {
      hidePuckRef.current?.();
      if (clickTrack.ok && e.pointerId === clickTrack.id) clickTrack.ok = false;
      if (placing.active) {
        placing.active = false;
        chart.applyOptions({ handleScroll: true, handleScale: true });
      }
    };

    containerRef.current.addEventListener("pointerdown", onClickDown, { capture: true });
    containerRef.current.addEventListener("pointerup", onClickUp);
    containerRef.current.addEventListener("pointercancel", onClickCancel);
    containerRef.current.addEventListener("pointermove", onPlaceMove);
    containerRef.current.addEventListener("pointerdown", onAnyDown, { capture: true });
    containerRef.current.addEventListener("pointerup", onAnyUp, { capture: true });
    containerRef.current.addEventListener("pointercancel", onAnyUp, { capture: true });

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const pt = lastPointerTypeRef.current;
      if (pt === "touch" || pt === "pen") return;
      if (!candleSeriesRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const price = candleSeriesRef.current.coordinateToPrice(y);
      if (price === null || isNaN(price as number)) return;
      // Right of the time-scale width = over the price scale (different menu).
      const region: "chart" | "scale" = x > chart.timeScale().width() ? "scale" : "chart";
      setChartContextMenu({ x, y, price: price as number, region });
    };
    containerRef.current.addEventListener("contextmenu", onContextMenu);
    const probeTarget = containerRef.current;

    recomputePaneOffsets();
    const initRect = containerRef.current.getBoundingClientRect();
    setContainerSize({ width: initRect.width, height: initRect.height });

    return () => {
      chart.timeScale().unsubscribeVisibleTimeRangeChange(tsRangeHandler);
      if (tickRaf) cancelAnimationFrame(tickRaf);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(logicalRangeHandler);
      ro.disconnect();
      containerRef.current?.removeEventListener("mouseup", onPaneMouseUp);
      window.removeEventListener("pointerup", onPaneMouseUp, true);
      window.removeEventListener("pointercancel", onPaneMouseUp, true);
      window.removeEventListener("touchend", onPaneMouseUp, true);
      containerRef.current?.removeEventListener("contextmenu", onContextMenu);
      // Captured target: the ref may already be null by teardown, and a
      // capture-phase listener has to be removed with the same flag it was
      // added with or it stays attached.
      probeTarget.removeEventListener("pointerdown", onPointerTypeProbe, { capture: true });
      probeTarget.removeEventListener("pointerdown", onClickDown, { capture: true });
      probeTarget.removeEventListener("pointerup", onClickUp);
      probeTarget.removeEventListener("pointercancel", onClickCancel);
      probeTarget.removeEventListener("pointermove", onPlaceMove);
      probeTarget.removeEventListener("pointerdown", onAnyDown, { capture: true });
      probeTarget.removeEventListener("pointerup", onAnyUp, { capture: true });
      probeTarget.removeEventListener("pointercancel", onAnyUp, { capture: true });
      crosshairAimerRef.current = null;
      overlayLevels.clear();
      if (activeRef.current) {
        registerCrosshairAimer(null);
        registerIndicatorLevels(null);
      }
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      lineSeriesRef.current = null;
      areaSeriesRef.current = null;
      volumeSeriesRef.current = null;
      futureAxisRef.current = null;
      emaSeriesMapRef.current.clear();
      // The chart owns these series; dropping the handles keeps a remount from
      // reusing ones that belong to a chart that no longer exists.
      vwapRef.current = null;
      rsiRef.current = null;
      rsi30Ref.current = null;
      rsi70Ref.current = null;
      macdRef.current = null;
      macdSignalRef.current = null;
      macdHistRef.current = null;
    };
  }, []);

  // Switch chart display type (candles / line / area)
  useEffect(() => {
    if (!candleSeriesRef.current) return;
    candleSeriesRef.current.applyOptions({ visible: chartType === "candles" });
    lineSeriesRef.current?.applyOptions({ visible: chartType === "line" });
    areaSeriesRef.current?.applyOptions({ visible: chartType === "area" });
  }, [chartType]);

  // Double-click to open indicator settings
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    function onDblClick(e: MouseEvent) {
      if (toolRef.current !== "cursor") return;
      const rect = el!.getBoundingClientRect();
      const relY = e.clientY - rect.top;

      const offsets = paneOffsetsRef.current;
      let clickedPane = 0;
      for (let i = 0; i < offsets.length; i++) {
        if (relY >= offsets[i].top && relY < offsets[i].top + offsets[i].height) {
          clickedPane = i;
          break;
        }
      }

      const state = useChartStore.getState();

      if (clickedPane === 0) {
        // Main pane: open EMA settings if click is near a line (within 10px)
        const param = latestCrosshairParamRef.current;
        if (param) {
          for (const [id, series] of emaSeriesMapRef.current) {
            const data = param.seriesData.get(series);
            if (data && "value" in data) {
              const yCoord = series.priceToCoordinate(data.value as number);
              if (yCoord !== null && Math.abs(yCoord - relY) <= 10) {
                state.setSettingsTarget({ kind: "ema", id });
                return;
              }
            }
          }
        }
        // Open Key Levels settings if click is near a key level line (within 8px)
        if (state.indicators.keylevels && !state.hidden.keylevels && candleSeriesRef.current) {
          const levels = computeKeyLevels(candlesRef.current, withKeyLevelDefaults(state.keyLevels), keyLevelSourcesRef.current, timeframeToSeconds(timeframeRef.current));
          for (const lvl of levels) {
            const yCoord = candleSeriesRef.current.priceToCoordinate(lvl.price);
            if (yCoord !== null && Math.abs((yCoord as number) - relY) <= 8) {
              state.setSettingsTarget("keylevels");
              return;
            }
          }
        }
        // Double-click on empty background → collapse/restore the indicator
        // sub-panes, the way TradingView maximizes the price pane.
        //
        // Only when nothing is selected and no placement is in flight: a
        // dblclick that lands while a drawing is selected (or mid-draw) is
        // someone deselecting or finishing a shape, and silently hiding every
        // RSI/MACD pane there would feel like a glitch. The drawing layer
        // clears the selection on its own click, so by the time a *second*
        // click arrives on empty background the selection is already null —
        // hence reading it here rather than trusting the first click.
        //
        // Restricted to the plot area: lightweight-charts owns double-click on
        // the price scale (it resets autoscale there), and hijacking it to
        // collapse every pane instead would be the wrong response entirely.
        const plotWidth = chartRef.current?.timeScale().width() ?? rect.width;
        if (e.clientX - rect.left > plotWidth) return;

        const d = useDrawingsStore.getState();
        if (d.selectedId === null && d.placement.draft === null) {
          state.toggleSubPanesHidden();
        }
        return;
      }

      // Sub-pane: find host indicator
      const idxMap = indicatorPaneIdxRef.current;
      let hostKey: IndicatorKey | null = null;
      for (const k of ["rsi", "stochrsi", "macd", "adx", "squeeze", "vumanchu"] as const) {
        if (idxMap[k] === clickedPane && state.indicators[k]) {
          const target = state.indicatorOverlays[k];
          if (!target || target === "own" || !state.indicators[target as IndicatorKey]) {
            hostKey = k;
            break;
          }
        }
      }
      if (!hostKey) return;

      // On (or right by) one of the study's lines → its settings. Anywhere
      // else in the pane → maximize it over the whole chart, TradingView's
      // double-click; a second one in the maximized pane restores the layout.
      const lineKey = subPaneLineAt(clickedPane, relY - offsets[clickedPane].top, hostKey);
      if (lineKey) {
        state.setSettingsTarget(lineKey);
        return;
      }
      const plotW = chartRef.current?.timeScale().width() ?? rect.width;
      if (e.clientX - rect.left > plotW) return;
      setMaximizedPane((cur) => (cur ? null : hostKey));
    }

    /**
     * Which study's line the pane-relative `y` sits on, if any: a drawn line
     * (a `LineSeries`, or a `BaselineSeries` with a visible line) whose value
     * at the bar under the cursor is within a few pixels. Flat series are
     * levels (the 30/70 rails, VuManChu's ±53/±60), not the study's lines, and
     * filled areas with transparent edges are the RSI's fills — neither counts,
     * or the rails alone would claim half of a short pane.
     */
    function subPaneLineAt(paneIdx: number, y: number, hostKey: IndicatorKey): IndicatorKey | null {
      const chart = chartRef.current;
      const param = latestCrosshairParamRef.current;
      if (!chart || !param) return null;
      const pane = chart.panes()[paneIdx];
      if (!pane) return null;
      const seen = (c: unknown) =>
        typeof c === "string" && c !== "transparent" && !/rgba\([^)]*,\s*0(\.0+)?\s*\)$/.test(c);
      for (const series of pane.getSeries()) {
        const o = series.options() as unknown as Record<string, unknown>;
        if (o.visible === false || o.lineVisible === false) continue;
        const type = series.seriesType();
        if (type === "Line") {
          if (!seen(o.color)) continue;
        } else if (type === "Baseline") {
          if (!seen(o.topLineColor) && !seen(o.bottomLineColor)) continue;
        } else continue;
        const data = param.seriesData.get(series);
        if (!data || !("value" in data)) continue;
        const value = data.value as number;
        const first = series.dataByIndex(0, MismatchDirection.NearestRight);
        const last = series.dataByIndex(Number.MAX_SAFE_INTEGER, MismatchDirection.NearestLeft);
        const flat =
          !!first && !!last && "value" in first && "value" in last &&
          first.value === value && last.value === value;
        if (flat) continue;
        const yc = series.priceToCoordinate(value);
        if (yc === null || Math.abs((yc as number) - y) > 8) continue;
        return series === adxRef.current ? "adx" : hostKey;
      }
      return null;
    }

    // A double tap is the touch double-click. Mobile browsers do not raise
    // `dblclick` from it here (lightweight-charts handles the touches), so
    // two quick taps in the same spot are recognised by hand. A tap is a
    // press released within TAP_SLOP_PX of where it began; the native event,
    // should a browser send one too, is dropped right after a synthetic one.
    const TAP_SLOP_PX = 12;
    const DOUBLE_TAP_MS = 350;
    let down: { x: number; y: number } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;
    let synthAt = -Infinity;
    function onTapDown(e: PointerEvent) {
      down = e.pointerType === "touch" && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
    }
    function onTapUp(e: PointerEvent) {
      if (e.pointerType !== "touch" || !down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX;
      down = null;
      if (moved) {
        lastTap = null;
        return;
      }
      const now = performance.now();
      if (
        lastTap &&
        now - lastTap.t < DOUBLE_TAP_MS &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < TAP_SLOP_PX * 2.5
      ) {
        lastTap = null;
        synthAt = now;
        onDblClick(e);
        return;
      }
      lastTap = { t: now, x: e.clientX, y: e.clientY };
    }
    function onNativeDblClick(e: MouseEvent) {
      if (performance.now() - synthAt < 600) return;
      onDblClick(e);
    }

    el.addEventListener("dblclick", onNativeDblClick);
    el.addEventListener("pointerdown", onTapDown, { capture: true });
    el.addEventListener("pointerup", onTapUp, { capture: true });
    return () => {
      el.removeEventListener("dblclick", onNativeDblClick);
      el.removeEventListener("pointerdown", onTapDown, { capture: true });
      el.removeEventListener("pointerup", onTapUp, { capture: true });
    };
  }, []);

  usePriceAxisWheelZoom(
    { containerRef, chartRef, candleSeriesRef, candlesRef, paneOffsetsRef },
    resyncAutoScaleStates,
  );

  // Collapse/expand sub-panes (dblclick on empty chart background).
  // setHeight() is clamped to MIN_PANE_HEIGHT=30 inside lightweight-charts.
  // setStretchFactor(0) bypasses that limit → pane renders at the 2px layout minimum.
  // The main pane auto-expands to fill the freed space. No container resize needed.
  //
  // Also re-runs when `indicators` changes, because adding a study while
  // collapsed creates a fresh pane at its default stretch factor — without
  // this it would pop open on its own, contradicting the collapsed state.
  useEffect(() => {
    if (!chartRef.current) return;
    const panes = chartRef.current.panes();
    const wasHidden = prevSubPanesHiddenRef.current;
    prevSubPanesHiddenRef.current = subPanesHidden;

    if (subPanesHidden) {
      panes.forEach((p, i) => {
        if (i === 0) return;
        // Capture only real heights: re-running this while already collapsed
        // would otherwise overwrite every saved factor with 0 and lose them.
        const factor = p.getStretchFactor();
        if (factor > 0) savedPaneHeightsRef.current[i] = factor;
        p.setStretchFactor(0);
      });
    } else if (wasHidden) {
      // Restore only on the collapsed→expanded transition: doing it on every
      // `indicators` change would reset pane heights the user had dragged.
      panes.forEach((p, i) => {
        if (i === 0) return;
        const saved = savedPaneHeightsRef.current[i];
        // Fall back to 1 — the factor the pane-creation code assigns a fresh
        // sub-pane. A pane with nothing saved (collapsed state restored from
        // localStorage, or the study added while collapsed) would otherwise
        // stay at 0 forever: permanently invisible, with no way back.
        p.setStretchFactor(saved && saved > 0 ? saved : 1);
      });
    } else {
      return; // Expanded and staying expanded — leave pane heights alone.
    }
    requestAnimationFrame(() => recomputePaneOffsets());
  }, [subPanesHidden, indicators]);

  // Manage volume — overlay at the bottom of the main pane
  useEffect(() => {
    if (!chartRef.current) return;
    if (indicators.volume && !volumeSeriesRef.current) {
      const v = chartRef.current.addSeries(
        HistogramSeries,
        {
          priceFormat: { type: "volume" },
          priceScaleId: "volume",
          color: TV_COLORS.textMuted,
          priceLineVisible: false,
          lastValueVisible: false,
        },
        0,
      );
      v.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
      volumeSeriesRef.current = v;
      const data = candlesRef.current.map((k) => ({
        time: k.time as UTCTimestamp,
        value: k.volume,
        color: volColor(k),
      }));
      v.setData(data);
    } else if (!indicators.volume && volumeSeriesRef.current && chartRef.current) {
      chartRef.current.removeSeries(volumeSeriesRef.current);
      volumeSeriesRef.current = null;
    }
    requestAnimationFrame(() => recomputePaneOffsets());
  }, [indicators.volume]);

  // RSI pane
  useEffect(() => {
    if (!chartRef.current) return;
    if (indicators.rsi && !rsiRef.current) {
      const paneIndex = 1;
      ensurePane(paneIndex);
      const chart = chartRef.current;
      // Creation order is z-order: backdrops, then rails, then the fills, then
      // the lines on top.
      const flatBand = (fill: string) => ({
        baseValue: { type: "price" as const, price: 0 },
        topFillColor1: fill,
        topFillColor2: fill,
        bottomFillColor1: "rgba(0,0,0,0)",
        bottomFillColor2: "rgba(0,0,0,0)",
        topLineColor: "rgba(0,0,0,0)",
        bottomLineColor: "rgba(0,0,0,0)",
        lineWidth: 1 as const,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });

      // 30..70 tint, and the two solid extreme zones. Each is a constant
      // series filled down to a baseValue, which renders as a rectangle.
      //
      // The extreme zones run out to 0 and 100, and left in the autoscale
      // they pinned the pane to the whole 0..100 range: the line, which lives
      // between about 25 and 75, got half the pane's height. TradingView
      // scales to the line and its bands and lets the zones run off the
      // edge, which is what makes its RSI read bigger — so these two opt out.
      const outOfScale = { autoscaleInfoProvider: () => null };
      rsiBandRef.current = chart.addSeries(BaselineSeries, flatBand(RSI_BAND_FILL), paneIndex);
      rsiZoneUpRef.current = chart.addSeries(
        BaselineSeries,
        { ...flatBand(RSI_ZONE_UP_FILL), ...outOfScale },
        paneIndex,
      );
      // The lower zone fills *downwards* from its baseline, so it uses the
      // bottom pair instead.
      rsiZoneDownRef.current = chart.addSeries(
        BaselineSeries,
        {
          ...flatBand("rgba(0,0,0,0)"),
          bottomFillColor1: RSI_ZONE_DOWN_FILL,
          bottomFillColor2: RSI_ZONE_DOWN_FILL,
          ...outOfScale,
        },
        paneIndex,
      );

      const rail = {
        color: OSC_RAIL_COLOR,
        lineWidth: 1 as const,
        lineStyle: OSC_RAIL_STYLE,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      };
      const r30 = chart.addSeries(LineSeries, rail, paneIndex);
      const r50 = chart.addSeries(LineSeries, { ...rail, color: OSC_MID_RAIL_COLOR }, paneIndex);
      const r70 = chart.addSeries(LineSeries, rail, paneIndex);

      // The two gradient fills follow the RSI itself. The gradient has a stop
      // exactly at the base value whatever else it spans, so the fade always
      // starts at the level that was crossed.
      //
      // Deliberately not `relativeGradient`, which runs the gradient between
      // the base and the visible extreme instead of across the pane, and
      // breaks both ways the visible data can fall short of the level. With
      // no point past it, the extreme sits on the wrong side of the base and
      // the canvas pads the gap with the first stop: a solid red bar on the
      // 70 line. With every point exactly on it, the span is zero, the stop
      // offset is NaN, `addColorStop` throws mid-paint, and this pane and
      // every pane painted after it freeze — the RSI line "disappearing"
      // while zooming. Spanning the pane has neither edge case.
      rsiSpikeUpRef.current = chart.addSeries(
        BaselineSeries,
        {
          baseValue: { type: "price", price: 70 },
          topFillColor1: RSI_SPIKE_UP_STRONG,
          topFillColor2: RSI_SPIKE_UP_FADE,
          bottomFillColor1: "rgba(0,0,0,0)",
          bottomFillColor2: "rgba(0,0,0,0)",
          // The visible line is drawn once, by `rsiRef` below; these two would
          // otherwise paint it three times over, each a different colour.
          topLineColor: "rgba(0,0,0,0)",
          bottomLineColor: "rgba(0,0,0,0)",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        },
        paneIndex,
      );
      rsiSpikeDownRef.current = chart.addSeries(
        BaselineSeries,
        {
          baseValue: { type: "price", price: 30 },
          topFillColor1: "rgba(0,0,0,0)",
          topFillColor2: "rgba(0,0,0,0)",
          bottomFillColor1: RSI_SPIKE_DOWN_FADE,
          bottomFillColor2: RSI_SPIKE_DOWN_STRONG,
          topLineColor: "rgba(0,0,0,0)",
          bottomLineColor: "rgba(0,0,0,0)",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        },
        paneIndex,
      );

      rsiMaRef.current = chart.addSeries(
        LineSeries,
        {
          color: RSI_MA_COLOR,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          // No dot under the crosshair: with two lines plus three fills in one
          // short pane, the markers sit on top of the levels being read.
          crosshairMarkerVisible: false,
        },
        paneIndex,
      );
      const r = chart.addSeries(
        LineSeries,
        {
          color: RSI_LINE_COLOR,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        },
        paneIndex,
      );

      rsiRef.current = r;
      rsi30Ref.current = r30;
      rsi50Ref.current = r50;
      rsi70Ref.current = r70;
      try {
        chart.panes()[1]?.setStretchFactor(1);
        chart.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateRSI();
    } else if (!indicators.rsi && rsiRef.current && chartRef.current) {
      for (const ref of [
        rsiRef, rsi30Ref, rsi50Ref, rsi70Ref, rsiMaRef,
        rsiBandRef, rsiZoneUpRef, rsiZoneDownRef, rsiSpikeUpRef, rsiSpikeDownRef,
      ]) {
        if (ref.current) {
          try { chartRef.current.removeSeries(ref.current); } catch {}
          ref.current = null;
        }
      }
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.rsi]);

  // MACD pane
  useEffect(() => {
    if (!chartRef.current) return;
    // Teardown first, like every other sub-pane: `addSeries` cannot move a
    // series between panes, and another study toggling on or off shifts this
    // one's computed index. The old `if (on && !ref) create` shape silently
    // did nothing on those re-runs, leaving MACD drawn in a pane that now
    // belongs to something else.
    for (const ref of [macdRef, macdSignalRef, macdHistRef]) {
      if (ref.current) {
        try { chartRef.current.removeSeries(ref.current); } catch {}
        ref.current = null;
      }
    }
    if (indicators.macd) {
      const paneIndex = panelIndexFor("macd");
      ensurePane(paneIndex);
      const m = chartRef.current.addSeries(
        LineSeries,
        {
          color: INDICATOR_COLORS.macd,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        },
        paneIndex,
      );
      const s = chartRef.current.addSeries(
        LineSeries,
        {
          color: TV_COLORS.yellow,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        },
        paneIndex,
      );
      const h = chartRef.current.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false },
        paneIndex,
      );
      macdRef.current = m;
      macdSignalRef.current = s;
      macdHistRef.current = h;
      try {
        chartRef.current.panes()[paneIndex]?.setStretchFactor(1);
        chartRef.current.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateMACD();
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.macd, indicators.rsi, indicators.stochrsi, indicators.adx, indicators.squeeze, indicators.vumanchu, indicatorOverlays]);

  /**
   * Compute pane index for a sub-chart indicator. Fixed display order:
   *   1: RSI, 2: MACD, 3: ADX, 4: Squeeze, 5: VuManChu
   * Each indicator falls into the next available index based on which higher-priority ones are enabled.
   */
  /**
   * Make sure `index` exists as a pane before a series is added to it.
   *
   * `addSeries(..., paneIndex)` does not create intermediate panes: an index
   * beyond the last existing pane is clamped to the next free one. That bit
   * hard when Stoch RSI was inserted into the ordering — MACD asked for pane
   * 3 while only 0..1 existed, so its *first* series was clamped into pane 2
   * (creating it) and the other two then landed in 3. The result was the MACD
   * line drawn inside the Stoch RSI pane, with that pane's scale blown out to
   * MACD's range, while the histogram sat correctly one pane below.
   *
   * Every sub-pane effect calls this first, so the requested index is always
   * the index actually used, no matter which study mounts first.
   */
  function ensurePane(index: number) {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      while (chart.panes().length <= index) chart.addPane();
    } catch {
      // Older builds without addPane: fall back to the clamping behaviour.
    }
  }

  function panelIndexFor(key: "rsi" | "stochrsi" | "macd" | "adx" | "squeeze" | "vumanchu" | "obv"): number {
    const order: Array<typeof key> = ["rsi", "stochrsi", "macd", "adx", "squeeze", "vumanchu", "obv"];
    const assigned: Record<string, number> = {};
    let idx = 1;
    for (const k of order) {
      const target = indicatorOverlays[k];
      if (target && target !== "own" && indicators[target]) {
        // Share target's pane. If target not yet computed (comes later in order),
        // fall back to current idx — the target will land on the same idx.
        assigned[k] = assigned[target] ?? idx;
      } else {
        assigned[k] = idx;
        if (indicators[k]) idx++;
      }
    }
    return assigned[key];
  }

  // ── ADX pane ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!chartRef.current) return;
    // Always teardown first so changes to pane assignment (overlays) take effect
    if (adxRef.current) {
      try { chartRef.current.removeSeries(adxRef.current); } catch {}
      adxRef.current = null;
    }
    if (adxPlusDIRef.current) {
      try { chartRef.current.removeSeries(adxPlusDIRef.current); } catch {}
      adxPlusDIRef.current = null;
    }
    if (adxMinusDIRef.current) {
      try { chartRef.current.removeSeries(adxMinusDIRef.current); } catch {}
      adxMinusDIRef.current = null;
    }
    if (adxKeyLevelRef.current) {
      try { chartRef.current.removeSeries(adxKeyLevelRef.current); } catch {}
      adxKeyLevelRef.current = null;
    }
    if (indicators.adx) {
      const paneIndex = panelIndexFor("adx");
      ensurePane(paneIndex);
      const style = useChartStore.getState().adxStyle;
      // When ADX shares a pane with another indicator, give it its own overlay
      // price scale so it auto-scales independently (ADX: 0-100 vs Squeeze: ±3
      // would leave ADX completely off-screen on a shared scale).
      const adxOverlayTarget = indicatorOverlays.adx;
      const adxIsGuest = !!(adxOverlayTarget && adxOverlayTarget !== "own" && indicators[adxOverlayTarget as IndicatorKey]);
      const adxScaleId = adxIsGuest ? "adx-overlay" : "right";
      adxRef.current = chartRef.current.addSeries(
        LineSeries,
        { color: style.adxColor, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId },
        paneIndex,
      );
      adxPlusDIRef.current = chartRef.current.addSeries(
        LineSeries,
        { color: style.plusDiColor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId },
        paneIndex,
      );
      adxMinusDIRef.current = chartRef.current.addSeries(
        LineSeries,
        { color: style.minusDiColor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId },
        paneIndex,
      );
      // Key level: constant horizontal line that must not affect price scale auto-fit.
      // autoscaleInfoProvider: () => null excludes it from the auto-scale calculation
      // so the ADX line is not compressed by the constant-value series.
      adxKeyLevelRef.current = chartRef.current.addSeries(
        LineSeries,
        {
          color: style.keyLevelColor,
          lineWidth: 1,
          lineStyle: 0,
          priceLineVisible: false,
          lastValueVisible: false,
          priceScaleId: adxScaleId,
          autoscaleInfoProvider: () => null,
        },
        paneIndex,
      );
      try {
        chartRef.current.panes()[paneIndex]?.setStretchFactor(1);
        chartRef.current.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateADX();
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.adx, indicators.rsi, indicators.stochrsi, indicators.macd, indicatorOverlays]);

  // ── Squeeze Momentum pane ────────────────────────────────────────────────
  useEffect(() => {
    if (!chartRef.current) return;
    // Always teardown first so changes in pane assignment (overlays added /
    // removed, RSI/MACD/ADX toggled) move the series to the correct pane.
    if (squeezeHistRef.current) {
      try { chartRef.current.removeSeries(squeezeHistRef.current); } catch {}
      squeezeHistRef.current = null;
    }
    if (squeezeDotsRef.current) {
      try { chartRef.current.removeSeries(squeezeDotsRef.current); } catch {}
      squeezeDotsRef.current = null;
    }
    squeezeDotsMarkersRef.current = null;
    if (indicators.squeeze) {
      const paneIndex = panelIndexFor("squeeze");
      ensurePane(paneIndex);
      // HistogramSeries with per-bar 4 colors (Pine logic) for both modes —
      // the visible result is the colored fill from baseline (0) to value.
      squeezeHistRef.current = chartRef.current.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false },
        paneIndex,
      );
      squeezeDotsRef.current = chartRef.current.addSeries(
        LineSeries,
        {
          color: "transparent",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        },
        paneIndex,
      );
      squeezeDotsMarkersRef.current = createSeriesMarkers(squeezeDotsRef.current);
      try {
        chartRef.current.panes()[paneIndex]?.setStretchFactor(1);
        chartRef.current.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateSqueeze();
      // When ADX and Squeeze share a pane, enforce the configured visual z-order.
      // Default: ADX (guest) on top. Controlled via paneZOrder[hostKey].
      if (indicators.adx && panelIndexFor("adx") === paneIndex) {
        const hostKey: IndicatorKey = indicatorOverlays.squeeze === "adx" ? "adx" : "squeeze";
        const zOrder = paneZOrder[hostKey];
        // Default: ADX on top (index > squeeze). Explicit order overrides when both keys present.
        const adxShouldBeOnTop =
          !zOrder || !zOrder.includes("adx") || !zOrder.includes("squeeze")
            ? true
            : zOrder.indexOf("adx") > zOrder.indexOf("squeeze");
        if (adxShouldBeOnTop) {
          const adxSt = useChartStore.getState().adxStyle;
          const adxScaleId = "adx-overlay";
          if (adxRef.current) { try { chartRef.current.removeSeries(adxRef.current); } catch {} adxRef.current = null; }
          if (adxPlusDIRef.current) { try { chartRef.current.removeSeries(adxPlusDIRef.current); } catch {} adxPlusDIRef.current = null; }
          if (adxMinusDIRef.current) { try { chartRef.current.removeSeries(adxMinusDIRef.current); } catch {} adxMinusDIRef.current = null; }
          if (adxKeyLevelRef.current) { try { chartRef.current.removeSeries(adxKeyLevelRef.current); } catch {} adxKeyLevelRef.current = null; }
          adxRef.current = chartRef.current.addSeries(LineSeries, { color: adxSt.adxColor, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId }, paneIndex);
          adxPlusDIRef.current = chartRef.current.addSeries(LineSeries, { color: adxSt.plusDiColor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId }, paneIndex);
          adxMinusDIRef.current = chartRef.current.addSeries(LineSeries, { color: adxSt.minusDiColor, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId }, paneIndex);
          adxKeyLevelRef.current = chartRef.current.addSeries(LineSeries, { color: adxSt.keyLevelColor, lineWidth: 1, lineStyle: 0, priceLineVisible: false, lastValueVisible: false, priceScaleId: adxScaleId, autoscaleInfoProvider: () => null }, paneIndex);
          updateADX();
        }
        // If !adxShouldBeOnTop: Squeeze was added last in this effect → Squeeze already on top
      }
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.squeeze, indicators.rsi, indicators.stochrsi, indicators.macd, indicators.adx, indicatorOverlays, paneZOrder]);

  // ── VuManChu Cipher B pane ───────────────────────────────────────────────
  useEffect(() => {
    if (!chartRef.current) return;
    // Always teardown VuManChu series first to handle overlay/pane changes
    {
      const vmcRefs = [vmcWt1Ref, vmcWt2Ref, vmcVwapRef, vmcMfiRef, vmcMfiBarRef, vmcRsiRef, vmcStochKRef, vmcStochDRef, vmcObRef, vmcOsRef, vmcZeroRef];
      for (const r of vmcRefs) {
        if (r.current) {
          try { chartRef.current.removeSeries(r.current); } catch {}
          r.current = null;
        }
      }
      vmcMarkersRef.current = null;
    }
    if (indicators.vumanchu) {
      const paneIndex = panelIndexFor("vumanchu");
      ensurePane(paneIndex);
      /*
       * Series in the Pine script's plot order, which is z-order here too.
       * Its `plot.style_area` fills to zero, so the waves are BaselineSeries
       * on a 0 base with the same colour both sides; an AreaSeries fills to
       * the bottom of the pane, which is what turned the pane into one red
       * wash. Colours are the script's own (colorWT1/colorWT2, the white VWAP and
       * the RSI+MFI #3ee145 / #ff3d2e).
       */
      const c = chartRef.current;
      // No crosshair dots on any of the pane's series: with seven of them a
      // hover drew a cluster of dots over the waves (the user asked for none).
      const quiet = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false } as const;
      const area = (rgba: string, line: string, labelled: boolean) =>
        c.addSeries(
          BaselineSeries,
          {
            ...quiet,
            // Only the two waves carry an axis label. The original labels
            // every plot, but six labels in one short pane do not fit: the
            // library stacks them past the pane's bottom, under the A/L
            // buttons, and re-sorts the whole stack whenever two values
            // cross — on a phone that read as the scale's labels jumping
            // about on every tick.
            lastValueVisible: labelled,
            baseValue: { type: "price", price: 0 },
            topFillColor1: rgba, topFillColor2: rgba,
            bottomFillColor1: rgba, bottomFillColor2: rgba,
            topLineColor: line, bottomLineColor: line,
            lineWidth: 1,
          },
          paneIndex,
        );
      // The 100 level is a near-invisible row of dots in the original, but
      // it is what makes the pane's range run from -100 to 100.
      vmcObRef.current = c.addSeries(
        LineSeries,
        { ...quiet, color: "rgba(255, 255, 255, 0.12)", lineWidth: 1, lineStyle: 1, crosshairMarkerVisible: false },
        paneIndex,
      );
      // The MFI bar: a strip at -95..-99 coloured by the RSI+MFI's sign.
      vmcMfiBarRef.current = c.addSeries(
        LineSeries,
        { ...quiet, lineWidth: 3, crosshairMarkerVisible: false },
        paneIndex,
      );
      vmcWt1Ref.current = area("#90caf9", "#90caf9", true);
      vmcWt2Ref.current = area("rgba(13, 71, 161, 0.8)", "rgba(13, 71, 161, 0.8)", true);
      // White, as the script's vwapColor, at its transp 45.
      vmcVwapRef.current = area("rgba(255, 255, 255, 0.55)", "rgba(255, 255, 255, 0.55)", false);
      vmcMfiRef.current = c.addSeries(
        BaselineSeries,
        {
          ...quiet,
          baseValue: { type: "price", price: 0 },
          topFillColor1: "rgba(62, 225, 69, 0.6)", topFillColor2: "rgba(62, 225, 69, 0.6)",
          bottomFillColor1: "rgba(255, 61, 46, 0.6)", bottomFillColor2: "rgba(255, 61, 46, 0.6)",
          topLineColor: "rgba(62, 225, 69, 0.8)", bottomLineColor: "rgba(255, 61, 46, 0.8)",
          lineWidth: 1,
        },
        paneIndex,
      );
      // Stochastic RSI, on by default in the original: K #21baf3, D #673ab7.
      vmcStochKRef.current = c.addSeries(LineSeries, { ...quiet, color: "#21baf3", lineWidth: 2 }, paneIndex);
      vmcStochDRef.current = c.addSeries(LineSeries, { ...quiet, color: "#673ab7", lineWidth: 1 }, paneIndex);
      // RSI (off by default), raw 0..100, coloured green at or under 30 and
      // red at or over 60 per point; purple between.
      vmcRsiRef.current = c.addSeries(LineSeries, { ...quiet, color: "#e600e6", lineWidth: 2 }, paneIndex);
      // Levels: 60 / -60 solid, 53 / -53 dotted, on a carrier at 0.
      vmcZeroRef.current = c.addSeries(
        LineSeries,
        { ...quiet, color: "rgba(255, 255, 255, 0)", lineWidth: 1, crosshairMarkerVisible: false },
        paneIndex,
      );
      for (const [price, style, alpha] of [
        [60, 0, 0.45], [-60, 0, 0.45], [53, 1, 0.3], [-53, 1, 0.3],
      ] as const) {
        vmcZeroRef.current.createPriceLine({
          price, color: `rgba(255, 255, 255, ${alpha})`, lineWidth: 1, lineStyle: style,
          axisLabelVisible: false, title: "",
        });
      }
      // The -60 level's twin keeps the old ref's slot; nothing draws on it.
      vmcOsRef.current = null;
      if (vmcWt2Ref.current) {
        vmcMarkersRef.current = createSeriesMarkers(vmcWt2Ref.current);
      }
      try {
        chartRef.current.panes()[paneIndex]?.setStretchFactor(1.4);
        chartRef.current.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateVumanchu();
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.vumanchu, indicators.rsi, indicators.stochrsi, indicators.macd, indicators.adx, indicators.squeeze, indicatorOverlays]);

  // ── Stochastic RSI pane ──────────────────────────────────────────────────
  useEffect(() => {
    if (!chartRef.current) return;
    // Teardown first, like the other sub-panes: a change to the overlay target
    // moves the series to a different pane index, which addSeries cannot do.
    for (const ref of [
      stochRsiKRef, stochRsiDRef, stochRsi20Ref, stochRsi80Ref, stochRsi50Ref, stochRsiBandRef,
    ] as React.RefObject<ISeriesApi<"Line" | "Baseline"> | null>[]) {
      if (ref.current) {
        try { chartRef.current.removeSeries(ref.current); } catch {}
        ref.current = null;
      }
    }
    if (indicators.stochrsi) {
      const paneIndex = panelIndexFor("stochrsi");
      ensurePane(paneIndex);
      const band = {
        color: OSC_RAIL_COLOR,
        lineWidth: 1 as const,
        lineStyle: OSC_RAIL_STYLE,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        // These two deliberately DO feed autoscale (no `autoscaleInfoProvider:
        // () => null` here, unlike ADX's key level): they are what keeps the
        // pane showing at least 20..80 when K and D are pinned at an extreme,
        // which is most of the time for this oscillator.
      };
      // Creation order is z-order: the 20..80 background first, the levels,
      // then K and D on top.
      stochRsiBandRef.current = chartRef.current.addSeries(
        BaselineSeries,
        {
          baseValue: { type: "price", price: STOCH_RSI_OVERSOLD },
          topFillColor1: STOCH_RSI_BAND_FILL,
          topFillColor2: STOCH_RSI_BAND_FILL,
          bottomFillColor1: "rgba(0,0,0,0)",
          bottomFillColor2: "rgba(0,0,0,0)",
          topLineColor: "rgba(0,0,0,0)",
          bottomLineColor: "rgba(0,0,0,0)",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        },
        paneIndex,
      );
      stochRsi20Ref.current = chartRef.current.addSeries(LineSeries, band, paneIndex);
      stochRsi50Ref.current = chartRef.current.addSeries(
        LineSeries,
        { ...band, color: OSC_MID_RAIL_COLOR },
        paneIndex,
      );
      stochRsi80Ref.current = chartRef.current.addSeries(LineSeries, band, paneIndex);
      stochRsiKRef.current = chartRef.current.addSeries(
        LineSeries,
        { color: STOCH_RSI_K_COLOR, lineWidth: 2, priceLineVisible: false, lastValueVisible: false },
        paneIndex,
      );
      stochRsiDRef.current = chartRef.current.addSeries(
        LineSeries,
        { color: STOCH_RSI_D_COLOR, lineWidth: 2, priceLineVisible: false, lastValueVisible: false },
        paneIndex,
      );
      try {
        chartRef.current.panes()[paneIndex]?.setStretchFactor(1);
        chartRef.current.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateStochRsi();
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.stochrsi, indicators.rsi, indicators.macd, indicators.adx, indicators.squeeze, indicators.vumanchu, indicatorOverlays]);

  // ── OBV pane ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!chartRef.current) return;
    if (obvRef.current) {
      try { chartRef.current.removeSeries(obvRef.current); } catch {}
      obvRef.current = null;
    }
    if (indicators.obv) {
      const paneIndex = panelIndexFor("obv");
      ensurePane(paneIndex);
      obvRef.current = chartRef.current.addSeries(
        LineSeries,
        {
          color: INDICATOR_COLORS.obv,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        },
        paneIndex,
      );
      try {
        chartRef.current.panes()[paneIndex]?.setStretchFactor(1);
        chartRef.current.panes()[0]?.setStretchFactor(mainPaneStretch);
      } catch {}
      updateOBV();
    }
    requestAnimationFrame(() => recomputePaneOffsets());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicators.obv, indicators.rsi, indicators.stochrsi, indicators.macd, indicators.adx, indicators.squeeze, indicators.vumanchu, indicatorOverlays]);

  // Visibility — eye toggle (hidden state) + enabled state combined.
  // Sub-pane series are also hidden when subPanesHidden (so their legend headers vanish).
  useEffect(() => {
    const isSubPane = (key: IndicatorKey) =>
      key === "rsi" || key === "stochrsi" || key === "macd" || key === "adx" || key === "squeeze" || key === "vumanchu" || key === "obv";
    const v = (key: IndicatorKey) =>
      indicators[key] && !hidden[key] && !(isSubPane(key) && subPanesHidden);
    // EMAs visibility is driven by per-instance `hidden` flag in the sync effect
    if (rsiRef.current) rsiRef.current.applyOptions({ visible: v("rsi") });
    if (rsi30Ref.current) rsi30Ref.current.applyOptions({ visible: v("rsi") });
    if (rsi50Ref.current) rsi50Ref.current.applyOptions({ visible: v("rsi") });
    if (rsi70Ref.current) rsi70Ref.current.applyOptions({ visible: v("rsi") });
    if (rsiMaRef.current) rsiMaRef.current.applyOptions({ visible: v("rsi") });
    for (const ref of [rsiBandRef, rsiZoneUpRef, rsiZoneDownRef, rsiSpikeUpRef, rsiSpikeDownRef]) {
      ref.current?.applyOptions({ visible: v("rsi") });
    }
    if (stochRsiKRef.current) stochRsiKRef.current.applyOptions({ visible: v("stochrsi") });
    if (stochRsiDRef.current) stochRsiDRef.current.applyOptions({ visible: v("stochrsi") });
    if (stochRsi20Ref.current) stochRsi20Ref.current.applyOptions({ visible: v("stochrsi") });
    if (stochRsi80Ref.current) stochRsi80Ref.current.applyOptions({ visible: v("stochrsi") });
    stochRsi50Ref.current?.applyOptions({ visible: v("stochrsi") });
    stochRsiBandRef.current?.applyOptions({ visible: v("stochrsi") });
    if (macdRef.current) macdRef.current.applyOptions({ visible: v("macd") });
    if (macdSignalRef.current) macdSignalRef.current.applyOptions({ visible: v("macd") });
    if (macdHistRef.current) macdHistRef.current.applyOptions({ visible: v("macd") });
    if (volumeSeriesRef.current) volumeSeriesRef.current.applyOptions({ visible: v("volume") });
    // ADX pane — respect per-line visibility from adxStyle
    const adxSt = useChartStore.getState().adxStyle;
    if (adxRef.current) adxRef.current.applyOptions({ visible: v("adx") && adxSt.showAdx });
    if (adxPlusDIRef.current) adxPlusDIRef.current.applyOptions({ visible: v("adx") && adxSt.showPlusDi });
    if (adxMinusDIRef.current) adxMinusDIRef.current.applyOptions({ visible: v("adx") && adxSt.showMinusDi });
    if (adxKeyLevelRef.current) adxKeyLevelRef.current.applyOptions({ visible: v("adx") && (adxSt.showKeyLevel ?? true) });
    // Squeeze pane — the histogram provides the price-scale anchor for the SVG
    // overlay; always keep it visible so priceToCoordinate(0) never returns null.
    // The actual show/hide of the histogram colours is handled by the SVG overlay.
    if (squeezeHistRef.current) squeezeHistRef.current.applyOptions({ visible: v("squeeze") });
    if (squeezeDotsRef.current) squeezeDotsRef.current.applyOptions({ visible: v("squeeze") });
    // VuManChu pane
    if (obvRef.current) obvRef.current.applyOptions({ visible: v("obv") });
    if (vmcWt1Ref.current) vmcWt1Ref.current.applyOptions({ visible: v("vumanchu") });
    if (vmcWt2Ref.current) vmcWt2Ref.current.applyOptions({ visible: v("vumanchu") });
    if (vmcVwapRef.current) vmcVwapRef.current.applyOptions({ visible: v("vumanchu") });
    if (vmcMfiRef.current) vmcMfiRef.current.applyOptions({ visible: v("vumanchu") });
    if (vmcMfiBarRef.current) vmcMfiBarRef.current.applyOptions({ visible: v("vumanchu") });
    if (vmcRsiRef.current) vmcRsiRef.current.applyOptions({ visible: v("vumanchu") && !!config.vumanchuShowRsi });
    if (vmcStochKRef.current) vmcStochKRef.current.applyOptions({ visible: v("vumanchu") && config.vumanchuShowStoch !== false });
    if (vmcStochDRef.current) vmcStochDRef.current.applyOptions({ visible: v("vumanchu") && config.vumanchuShowStoch !== false });
    if (vmcObRef.current) vmcObRef.current.applyOptions({ visible: v("vumanchu") });
    if (vmcOsRef.current) vmcOsRef.current.applyOptions({ visible: v("vumanchu") });
    if (vmcZeroRef.current) vmcZeroRef.current.applyOptions({ visible: v("vumanchu") });
  }, [indicators, hidden, subPanesHidden, config.vumanchuShowRsi, config.vumanchuShowStoch]);

  // Apply price scale mode/inversion — main candle pane ONLY (uses the
  // candle series's own price scale so sub-pane indicators are unaffected).
  // Log and percentage/indexed-to-100 are mutually exclusive in the library.
  useEffect(() => {
    if (!candleSeriesRef.current) return;
    const mode =
      mainPriceScaleMode === "percentage"
        ? PriceScaleMode.Percentage
        : mainPriceScaleMode === "indexed100"
          ? PriceScaleMode.IndexedTo100
          : logScale
            ? PriceScaleMode.Logarithmic
            : PriceScaleMode.Normal;
    candleSeriesRef.current.priceScale().applyOptions({
      mode,
      invertScale: mainPriceScaleInverted,
    });
  }, [logScale, mainPriceScaleMode, mainPriceScaleInverted]);

  // Per-indicator log scale — applies to that indicator's pane price scale
  useEffect(() => {
    const apply = (
      seriesRef: React.RefObject<ISeriesApi<"Line" | "Area" | "Histogram" | "Candlestick"> | null>,
      enabled: boolean,
    ) => {
      if (!seriesRef.current) return;
      seriesRef.current.priceScale().applyOptions({
        mode: enabled ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
      });
    };
    apply(
      rsiRef as unknown as React.RefObject<ISeriesApi<"Line"> | null>,
      !!indicatorLogScale.rsi,
    );
    apply(
      stochRsiKRef as unknown as React.RefObject<ISeriesApi<"Line"> | null>,
      !!indicatorLogScale.stochrsi,
    );
    apply(
      macdRef as unknown as React.RefObject<ISeriesApi<"Line"> | null>,
      !!indicatorLogScale.macd,
    );
    apply(
      adxRef as unknown as React.RefObject<ISeriesApi<"Line"> | null>,
      !!indicatorLogScale.adx,
    );
    apply(
      squeezeHistRef as unknown as React.RefObject<ISeriesApi<"Histogram"> | null>,
      !!indicatorLogScale.squeeze,
    );
    apply(
      vmcWt2Ref as unknown as React.RefObject<ISeriesApi<"Area"> | null>,
      !!indicatorLogScale.vumanchu,
    );
  }, [indicatorLogScale, indicators]);

  // Apply chart color customization
  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.applyOptions({
      layout: { background: { color: chartColors.bg } },
      grid: {
        vertLines: { color: chartColors.gridLines },
        horzLines: { color: chartColors.gridLines },
      },
    });
    if (candleSeriesRef.current) {
      candleSeriesRef.current.applyOptions({
        upColor: chartColors.bodyUp,
        downColor: chartColors.bodyDown,
        borderUpColor: chartColors.borderUp,
        borderDownColor: chartColors.borderDown,
        wickUpColor: chartColors.wickUp,
        wickDownColor: chartColors.wickDown,
      });
    }
    // The volume bars take their colour from the candles, per bar, so a
    // palette change has to re-set them.
    volumeSeriesRef.current?.setData(
      candlesRef.current.map((k) => ({
        time: k.time as UTCTimestamp,
        value: k.volume,
        color: volumeColor(chartColors, k.close >= k.open),
      })),
    );
  }, [chartColors]);

  // Sync user EMAs: create/remove series, update color/lineWidth, refresh data
  useEffect(() => {
    if (!chartRef.current) return;
    const map = emaSeriesMapRef.current;
    const wantedIds = new Set(userEMAs.map((e) => e.id));
    // Remove series no longer in the list
    for (const [id, series] of Array.from(map.entries())) {
      if (!wantedIds.has(id)) {
        try {
          chartRef.current.removeSeries(series);
        } catch {}
        map.delete(id);
      }
    }
    // Add or update series for current instances
    for (const e of userEMAs) {
      let series = map.get(e.id);
      if (!series) {
        series = chartRef.current.addSeries(LineSeries, {
          color: e.color,
          lineWidth: (e.lineWidth as 1 | 2 | 3 | 4) ?? 1,
          priceLineVisible: false,
          lastValueVisible: false,
          visible: !e.hidden,
        });
        map.set(e.id, series);
      } else {
        series.applyOptions({
          color: e.color,
          lineWidth: (e.lineWidth as 1 | 2 | 3 | 4) ?? 1,
          visible: !e.hidden,
        });
      }
    }
    updateEMAs();
  }, [userEMAs]);

  // Anchored VWAP: create or drop the seven main-pane lines, keep their style
  // in sync, then refill. Series live only while the study is on, so a chart
  // without it pays nothing.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (!vwapShown) {
      if (vwapRef.current) {
        const { mean, bands } = vwapRef.current;
        for (const sx of [mean, ...bands.flat()]) {
          try {
            chart.removeSeries(sx);
          } catch {}
        }
        vwapRef.current = null;
      }
      for (const k of [...overlayLevelsRef.current.keys()]) {
        if (k.startsWith("vwap:")) overlayLevelsRef.current.delete(k);
      }
      return;
    }

    if (!vwapRef.current) {
      const mk = (color: string) =>
        chart.addSeries(LineSeries, {
          color,
          lineWidth: vwapStyle.lineWidth,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
      vwapRef.current = {
        mean: mk(vwapStyle.color),
        bands: [0, 1, 2].map((i) => [
          mk(vwapStyle.bandColors[i]),
          mk(vwapStyle.bandColors[i]),
        ]) as [ISeriesApi<"Line">, ISeriesApi<"Line">][],
      };
    }

    const v = vwapRef.current;
    const visible = !hidden.vwap;
    // Out of the auto scale unless the user turned "Affect scale" on: the
    // lines may then run past the top or bottom of the pane.
    const autoscaleInfoProvider: AutoscaleInfoProvider = vwapStyle.affectScale
      ? (base) => base()
      : () => null;
    v.mean.applyOptions({
      color: vwapStyle.color,
      lineWidth: vwapStyle.lineWidth,
      visible,
      autoscaleInfoProvider,
    });
    v.bands.forEach(([up, dn], i) => {
      const opts = {
        color: vwapStyle.bandColors[i],
        lineWidth: vwapStyle.lineWidth,
        visible: visible && vwapStyle.showBands[i],
        autoscaleInfoProvider,
      };
      up.applyOptions(opts);
      dn.applyOptions(opts);
    });
    updateVWAP();
    // `updateVWAP` reads everything it needs off refs and the store.
     
  }, [vwapShown, hidden.vwap, vwapStyle]);

  useEffect(() => {
    updateRSI();
  }, [config.rsi, config.rsiMaLength, config.rsiUpperZone, config.rsiLowerZone]);

  useEffect(() => {
    updateStochRsi();
     
  }, [
    config.stochRsiLength,
    config.stochRsiStochLength,
    config.stochRsiK,
    config.stochRsiD,
  ]);

  useEffect(() => {
    updateMACD();
  }, [config.macdFast, config.macdSlow, config.macdSignal]);

  useEffect(() => {
    updateADX();
  }, [config.adx, config.adxDiLen, config.adxKeyLevel, adxStyle]);

  useEffect(() => {
    updateSqueeze();
  }, [config.squeezeBB, config.squeezeBBMult, config.squeezeKC, config.squeezeKCMult, squeezeStyle]);

  useEffect(() => {
    updateVumanchu();
  }, [
    config.vumanchuChannelLen,
    config.vumanchuAvgLen,
    config.vumanchuMaLen,
    config.vumanchuMfiPeriod,
    config.vumanchuMfiMult,
    config.vumanchuMfiPosY,
  ]);

  // Reset selection when symbol changes
  useEffect(() => {
    useDrawingsStore.getState().setSelected(null);
  }, [symbol]);

  // Cursor style when drawing tools are active + reset measure on tool change
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.style.cursor =
        tool === "brush" || tool === "highlighter" ? "crosshair"
        : tool !== "cursor" && tool !== "eraser" ? "crosshair" : "";
      /*
       * And the browser does not get to take the gesture.
       *
       * The chart's canvases carry `touch-action: auto`, so once a finger has
       * travelled a few pixels the browser claims the touch for scrolling and
       * fires `pointercancel` — the move events stop, and with them the aim.
       * Measured: a 176px drag with a tool armed produced one `pointerdown`,
       * one `pointercancel` after the first move, and then nothing, so the
       * crosshair froze at the position it reached on that first move and the
       * next tap was eaten as a stray second pointer. That is the whole of
       * "the cursor is stuck and it takes two taps to draw".
       *
       * Panning with no tool armed is unaffected: lightweight-charts handles
       * touch panning itself and calls `preventDefault`, so it never needed
       * the browser's gesture. This is the same fix `DrawingsLayer` and
       * `OrderLinesLayer` already carry for their overlays.
       */
      containerRef.current.style.touchAction =
        tool === "cursor" || tool === "eraser" ? "" : "none";
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-seeds local state when its source changes; intended
    if (tool !== "measure") setMeasure(INITIAL_MEASURE);
    // Reset multi-click placement when switching tools
    firstPointRef.current = null;
    placementPointsRef.current = [];
    setPreviewState(null);
  }, [tool]);

  useFreehandDrawing(tool, { containerRef, chartRef, candleSeriesRef, candlesRef, drawingsApiRef, symbolRef });

  // Track Ctrl key globally for magnet visual + apply snap to preview
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Control" && e.key !== "Meta") return;
      const down = e.type === "keydown";
      ctrlHeldRef.current = down;
      if (!down) {
        setMagnetTarget(null);
        return;
      }
      /*
       * Show where it would snap straight away, from the last known cursor
       * position, instead of waiting for the pointer to move.
       *
       * Pressing a key produces no pointer event, so every magnet decision
       * here is recomputed on the next mouse move — press Ctrl while aiming
       * and hold still, and nothing happens at all. That is indistinguishable
       * from the magnet being broken, which is precisely how it was reported.
       */
      const series = candleSeriesRef.current;
      const last = lastCursorRef.current;
      if (!series || !last) return;
      // With the toolbar magnet already on, holding the key turns it *off*,
      // so the target goes away rather than appearing.
      const held = magnetNow();
      if (!held.on) {
        setMagnetTarget(null);
        return;
      }
      const y = series.priceToCoordinate(last.price);
      const snapped = magnetSnap(
        last.price,
        last.time,
        candlesRef.current,
        undefined,
        y === null ? undefined : magnetRadius(series, y as number),
        held.strength,
      );
      setMagnetTarget({ time: last.time, price: snapped ?? last.price });
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, []);

  // Window-level mousemove drives the placement preview. We listen on the
  // window (not the container) so that lightweight-charts' internal
  // stopPropagation calls can't suppress our updates.
  useEffect(() => {
    function onMove(e: MouseEvent) {
      const container = containerRef.current;
      if (!container || !chartRef.current || !candleSeriesRef.current) return;
      // Only do work when there's an active placement
      if (!firstPointRef.current && placementPointsRef.current.length === 0) return;
      const rect = container.getBoundingClientRect();
      // Skip when cursor is outside the chart
      if (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        return;
      }
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rawPrice = candleSeriesRef.current.coordinateToPrice(y);
      if (rawPrice === null || !isFinite(rawPrice as number)) return;
      const intervalSec = timeframeToSeconds(
        useChartStore.getState().timeframe,
      );
      const t = xToTime(chartRef.current, x, candlesRef.current, intervalSec);
      if (t === null) return;
      let price = rawPrice as number;
      const time = t;
      const moveMagnet = magnetNow(e);
      if (moveMagnet.on) {
        const snapped = magnetSnap(
          price,
          time,
          candlesRef.current,
          undefined,
          magnetRadius(candleSeriesRef.current, y),
          moveMagnet.strength,
        );
        if (snapped !== null) price = snapped;
        setMagnetTarget({ time, price });
      }
      lastCursorRef.current = { time, price };
      // Shift → keep the line horizontal/vertical while moving (line tools).
      let cur = { time, price };
      if (
        (shiftHeldRef.current || e.shiftKey) &&
        firstPointRef.current &&
        AXIS_CONSTRAIN_TOOLS.has(toolRef.current)
      ) {
        cur = constrainToAxis(
          chartRef.current,
          candleSeriesRef.current,
          candlesRef.current,
          intervalSec,
          firstPointRef.current,
          cur,
        );
      }
      setPreviewState((prev) => (prev ? { ...prev, cursor: cur } : prev));
    }
    window.addEventListener("mousemove", onMove);
    return () => {
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  function updateEMAs() {
    const c = candlesRef.current;
    if (c.length === 0) return;
    const emas = useChartStore.getState().userEMAs;
    for (const k of [...overlayLevelsRef.current.keys()]) {
      if (k.startsWith("ema:")) overlayLevelsRef.current.delete(k);
    }
    for (const e of emas) {
      const series = emaSeriesMapRef.current.get(e.id);
      if (!series) continue;
      const data = ema(c, e.period);
      series.setData(
        data.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })),
      );
      // A hidden EMA is still a series, but it is not on screen, so the
      // magnet must not pull to it.
      if (!e.hidden) overlayLevelsRef.current.set("ema:" + e.id, data);
    }
    const lastVol = c.at(-1)?.volume;
    setLastValues((prev) => ({ ...prev, volume: lastVol }));
  }

  function updateVWAP() {
    const c = candlesRef.current;
    const v = vwapRef.current;
    if (!v || c.length === 0) return;
    const st = useChartStore.getState().vwapStyle;
    const pts = vwapBands(c, st.anchor);

    // A point's colour paints the segment running to the *next* point, so the
    // last bar of a session is drawn transparent. Without this the chart draws
    // a long diagonal from where one session ended to where the next one
    // starts — the reset would read as a real price move.
    const line = (value: (p: (typeof pts)[number]) => number) =>
      pts.map((p, i) => {
        const d: { time: UTCTimestamp; value: number; color?: string } = {
          time: p.time as UTCTimestamp,
          value: value(p),
        };
        if (i + 1 < pts.length && pts[i + 1].anchor !== p.anchor) {
          d.color = "transparent";
        }
        return d;
      });

    v.mean.setData(line((p) => p.vwap));
    v.bands.forEach(([up, dn], j) => {
      const n = j + 1;
      up.setData(line((p) => p.vwap + n * p.sd));
      dn.setData(line((p) => p.vwap - n * p.sd));
    });

    // The same seven lines, for the magnet.
    const levels = (value: (p: (typeof pts)[number]) => number) =>
      pts.map((p) => ({ time: p.time, value: value(p) }));
    overlayLevelsRef.current.set("vwap:mean", levels((p) => p.vwap));
    for (const n of [1, 2, 3]) {
      overlayLevelsRef.current.set("vwap:+" + n, levels((p) => p.vwap + n * p.sd));
      overlayLevelsRef.current.set("vwap:-" + n, levels((p) => p.vwap - n * p.sd));
    }
  }

  function updateOBV() {
    const c = candlesRef.current;
    if (c.length === 0 || !obvRef.current) return;
    const data = obv(c).map((p) => ({
      time: p.time as UTCTimestamp,
      value: p.value,
    }));
    obvRef.current.setData(data);
  }

  function updateRSI() {
    const c = candlesRef.current;
    if (c.length === 0 || !rsiRef.current) return;
    const cfg = configRef.current;
    const pts = rsi(c, cfg.rsi);
    const data = pts.map((p) => ({
      time: p.time as UTCTimestamp,
      value: p.value,
    }));
    rsiRef.current.setData(data);
    // Both gradient fills plot the same series; only their base value and
    // which half is coloured differ. See where they are created for why
    // neither uses `relativeGradient`.
    rsiSpikeUpRef.current?.setData(data);
    rsiSpikeDownRef.current?.setData(data);
    rsiMaRef.current?.setData(
      smaOf(pts, cfg.rsiMaLength).map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.value,
      })),
    );

    if (data.length > 0) {
      const first = data[0].time;
      const last = data[data.length - 1].time;
      const rail = (series: ISeriesApi<"Line"> | null, value: number) =>
        series?.setData([
          { time: first, value },
          { time: last, value },
        ]);
      rail(rsi30Ref.current, 30);
      rail(rsi50Ref.current, 50);
      rail(rsi70Ref.current, 70);

      // Flat backdrops. Each is a two-point constant series filled to its
      // baseline, which draws as a rectangle spanning the pane.
      const slab = (
        series: ISeriesApi<"Baseline"> | null,
        value: number,
        base: number,
      ) => {
        series?.applyOptions({ baseValue: { type: "price", price: base } });
        series?.setData([
          { time: first, value },
          { time: last, value },
        ]);
      };
      slab(rsiBandRef.current, 70, 30);
      slab(rsiZoneUpRef.current, 100, cfg.rsiUpperZone);
      slab(rsiZoneDownRef.current, 0, cfg.rsiLowerZone);
    }
    setLastValues((prev) => ({ ...prev, rsi: data.at(-1)?.value }));
  }

  function updateStochRsi() {
    const c = candlesRef.current;
    if (c.length === 0 || !stochRsiKRef.current || !stochRsiDRef.current) return;
    const cfg = configRef.current;
    const pts = stochRsi(
      c,
      cfg.stochRsiLength,
      cfg.stochRsiStochLength,
      cfg.stochRsiK,
      cfg.stochRsiD,
    );
    stochRsiKRef.current.setData(
      pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.k })),
    );
    stochRsiDRef.current.setData(
      pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.d })),
    );
    if (pts.length > 0) {
      const first = pts[0].time as UTCTimestamp;
      const last = pts[pts.length - 1].time as UTCTimestamp;
      stochRsi20Ref.current?.setData([
        { time: first, value: STOCH_RSI_OVERSOLD },
        { time: last, value: STOCH_RSI_OVERSOLD },
      ]);
      stochRsi80Ref.current?.setData([
        { time: first, value: STOCH_RSI_OVERBOUGHT },
        { time: last, value: STOCH_RSI_OVERBOUGHT },
      ]);
      stochRsi50Ref.current?.setData([
        { time: first, value: 50 },
        { time: last, value: 50 },
      ]);
      stochRsiBandRef.current?.setData([
        { time: first, value: STOCH_RSI_OVERBOUGHT },
        { time: last, value: STOCH_RSI_OVERBOUGHT },
      ]);
    }
    const last = pts.at(-1);
    setLastValues((prev) => ({
      ...prev,
      stochRsiK: last?.k,
      stochRsiD: last?.d,
    }));
  }

  function updateMACD() {
    const c = candlesRef.current;
    if (c.length === 0 || !macdRef.current) return;
    const cfg = configRef.current;
    const m = macd(c, cfg.macdFast, cfg.macdSlow, cfg.macdSignal);
    macdRef.current.setData(
      m.map((p) => ({ time: p.time as UTCTimestamp, value: p.macd })),
    );
    macdSignalRef.current?.setData(
      m.map((p) => ({ time: p.time as UTCTimestamp, value: p.signal })),
    );
    macdHistRef.current?.setData(
      m.map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.histogram,
        color: p.histogram >= 0 ? `${TV_COLORS.green}80` : `${TV_COLORS.red}80`,
      })),
    );
    const last = m.at(-1);
    setLastValues((prev) => ({
      ...prev,
      macd: last?.macd,
      macdSignal: last?.signal,
      macdHist: last?.histogram,
    }));
  }

  function updateADX() {
    const c = candlesRef.current;
    if (c.length === 0 || !adxRef.current) return;
    const cfg = configRef.current;
    const style = useChartStore.getState().adxStyle;
    const data = adxCalc(c, { diLen: cfg.adxDiLen, adxLen: cfg.adx });
    adxRef.current.setData(data.map((p) => ({ time: p.time as UTCTimestamp, value: p.adx })));
    const adxEnabled = indicators.adx && !hidden.adx;
    adxRef.current.applyOptions({ color: style.adxColor, lineWidth: style.adxLineWidth ?? 2, visible: style.showAdx && adxEnabled });
    adxPlusDIRef.current?.setData(
      data.map((p) => ({ time: p.time as UTCTimestamp, value: p.plusDI })),
    );
    adxPlusDIRef.current?.applyOptions({ color: style.plusDiColor, lineWidth: style.diLineWidth ?? 1, visible: style.showPlusDi && adxEnabled });
    adxMinusDIRef.current?.setData(
      data.map((p) => ({ time: p.time as UTCTimestamp, value: p.minusDI })),
    );
    adxMinusDIRef.current?.applyOptions({ color: style.minusDiColor, lineWidth: style.diLineWidth ?? 1, visible: style.showMinusDi && adxEnabled });
    if (adxKeyLevelRef.current && data.length > 0) {
      const keyLevelValue = cfg.adxKeyLevel ?? 23;
      adxKeyLevelRef.current.setData(
        data.map((p) => ({ time: p.time as UTCTimestamp, value: keyLevelValue })),
      );
      adxKeyLevelRef.current.applyOptions({ color: style.keyLevelColor, lineWidth: style.keyLevelLineWidth ?? 1, visible: (style.showKeyLevel ?? true) && adxEnabled });
    }
  }

  function updateSqueeze() {
    const c = candlesRef.current;
    if (c.length === 0 || !squeezeHistRef.current) return;
    const cfg = configRef.current;
    const style = useChartStore.getState().squeezeStyle;
    const pts = squeezeMomentum(c, {
      bbLength: cfg.squeezeBB,
      bbMult: cfg.squeezeBBMult,
      kcLength: cfg.squeezeKC,
      kcMult: cfg.squeezeKCMult,
    });
    const COLORS: Record<string, string> = {
      lime: style.momentumIncPos,
      green: style.momentumDecPos,
      red: style.momentumDecNeg,
      maroon: style.momentumIncNeg,
    };
    // Histogram series stays in place (provides the price-scale anchor and
    // coordinate-to-price mapping for the SVG overlay) but its bars are
    // transparent — the visible rendering happens in <SqueezeOverlay/>,
    // which draws Pine plot.style_area exactly: linear segments between
    // bars, filled to baseline, colors per bar from bcolor logic.
    squeezeHistRef.current.setData(
      pts.map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.momentum,
        color: "rgba(0,0,0,0)",
      })),
    );
    // Keep the histogram visible so its price scale stays valid for priceToCoordinate.
    // The SVG overlay controls what's actually shown to the user.
    squeezeHistRef.current.applyOptions({ visible: true });
    setSqueezePts(pts);
    void COLORS;
    // Zero-line dots: invisible line at 0 + colored markers for squeeze state
    squeezeDotsRef.current?.setData(
      pts.map((p) => ({ time: p.time as UTCTimestamp, value: 0 })),
    );
    if (squeezeDotsMarkersRef.current) {
      const markers: SeriesMarker<Time>[] = !style.showSqueezeDots ? [] : pts.map((p) => ({
        time: p.time as UTCTimestamp,
        position: "inBar",
        shape: "circle",
        size: 0.5,
        color:
          p.state === "on"
            ? style.squeezeOn
            : p.state === "off"
              ? style.squeezeOff
              : style.noSqueeze,
      }));
      squeezeDotsMarkersRef.current.setMarkers(markers);
    }
  }

  function updateVumanchu() {
    const c = candlesRef.current;
    if (c.length === 0 || !vmcWt2Ref.current) return;
    const cfg = configRef.current;
    const pts = vumanchuCalc(c, {
      wtChannelLen: cfg.vumanchuChannelLen,
      wtAverageLen: cfg.vumanchuAvgLen,
      wtMALen: cfg.vumanchuMaLen,
      mfiPeriod: cfg.vumanchuMfiPeriod,
      mfiMult: cfg.vumanchuMfiMult,
      mfiPosY: cfg.vumanchuMfiPosY,
    });
    if (pts.length === 0) return;
    const t0 = pts[0].time as UTCTimestamp;
    const tN = pts[pts.length - 1].time as UTCTimestamp;
    vmcWt1Ref.current?.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.wt1 })));
    vmcWt2Ref.current.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.wt2 })));
    vmcVwapRef.current?.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.vwap })));
    vmcMfiRef.current?.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.mfi })));
    vmcMfiBarRef.current?.setData(
      pts.map((p) => ({ time: p.time as UTCTimestamp, value: -97, color: p.mfi > 0 ? "#3ee145" : "#ff3d2e" })),
    );
    const finite = (v: number) => Number.isFinite(v);
    const showRsi = !!cfg.vumanchuShowRsi;
    const showStoch = cfg.vumanchuShowStoch !== false;
    vmcRsiRef.current?.applyOptions({ visible: showRsi && !useChartStore.getState().hidden.vumanchu });
    vmcStochKRef.current?.applyOptions({ visible: showStoch && !useChartStore.getState().hidden.vumanchu });
    vmcStochDRef.current?.applyOptions({ visible: showStoch && !useChartStore.getState().hidden.vumanchu });
    vmcRsiRef.current?.setData(
      pts.map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.rsi,
        color: p.rsi <= 30 ? "#3fff00" : p.rsi >= 60 ? "#ff0000" : "rgba(230, 0, 230, 0.75)",
      })),
    );
    vmcStochKRef.current?.setData(
      pts.map((p) => (finite(p.stochK) ? { time: p.time as UTCTimestamp, value: p.stochK } : { time: p.time as UTCTimestamp })),
    );
    vmcStochDRef.current?.setData(
      pts.map((p) => (finite(p.stochD) ? { time: p.time as UTCTimestamp, value: p.stochD } : { time: p.time as UTCTimestamp })),
    );
    vmcObRef.current?.setData([
      { time: t0, value: 100 },
      { time: tN, value: 100 },
    ]);
    vmcZeroRef.current?.setData([
      { time: t0, value: 0 },
      { time: tN, value: 0 },
    ]);
    /*
     * Markers as the original places them: a circle on wt2 at every cross
     * (red when wt2 is above wt1, green otherwise), and small dots at fixed
     * levels — buy at -107, sell at 105, gold and bullish divergence at -106,
     * bearish divergence at 106, the divergence ones two bars back where the
     * fractal is. No letters.
     */
    if (vmcMarkersRef.current) {
      const markers: SeriesMarker<Time>[] = [];
      const at = (i: number, price: number, color: string, size: number) => {
        if (i < 0 || i >= pts.length) return;
        markers.push({ time: pts[i].time as UTCTimestamp, position: "atPriceMiddle", price, shape: "circle", size, color });
      };
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (p.cross) at(i, p.wt2, p.wt2 - p.wt1 > 0 ? "#ff0000" : "#3fff00", 0.5);
        if (p.buySignal) at(i, -107, "rgba(63, 255, 0, 0.5)", 0.35);
        if (p.sellSignal) at(i, 105, "rgba(255, 0, 0, 0.5)", 0.35);
        if (p.goldBuy) at(i - 2, -106, "#e2a400", 0.5);
        else if (p.wtBullDiv || p.rsiBullDiv) at(i - 2, -106, "#3fff00", 0.5);
        if (p.wtBearDiv || p.rsiBearDiv) at(i - 2, 106, "#ff0000", 0.5);
      }
      vmcMarkersRef.current.setMarkers(markers);
    }
  }

  /*
   * Arming a tool on a touch device puts the cursor on screen straight away.
   *
   * It used to show nothing until a finger touched the glass, so there was no
   * cursor to position and no sign the tool was live — and because the point
   * then landed where the finger lifted, the first touch *was* the placement.
   * TradingView's mobile app arms with the crosshair already on the chart and
   * a confirm button under it; this is that. The aim starts in the middle of
   * the plot, a little above centre so it is clear of the confirm bar.
   *
   * `brush` and `highlighter` are freehand and have their own drag handler,
   * so they are not point-click tools and get none of this.
   */
  useEffect(() => {
    const armed =
      tool !== "cursor" && tool !== "eraser" && tool !== "brush" && tool !== "highlighter";
    const coarse =
      typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    if (!armed || !coarse) {
      if (touchAimRef.current) {
        touchAimRef.current = null;
        chartRef.current?.clearCrosshairPosition();
      }
      return;
    }
    // Keep an aim that is already placed — the second point of a two-point
    // drawing must not throw the cursor back to the middle.
    if (touchAimRef.current) return;
    const el = containerRef.current;
    const chart = chartRef.current;
    if (!el || !chart) return;
    const rect = el.getBoundingClientRect();
    const plotW = Math.min(rect.width, chart.timeScale().width());
    /*
     * Against the PRICE pane's height, not the container's.
     * The container also holds the indicator sub-panes, so a fraction of its
     * height lands below the candles — and the crosshair belongs to the
     * candle series' pane, so a position outside that pane is clipped away
     * and nothing is drawn at all. Measured: 42% of a 740px container put the
     * aim at y=311 in a 296px price pane, and the cursor never appeared.
     */
    const paneH = paneOffsetsRef.current[0]?.height ?? rect.height;
    /*
     * On the next frame, not in this commit.
     *
     * Seeding it synchronously here set the crosshair and drew nothing — the
     * call reported success, the model held the position, nothing cleared it,
     * and it stayed invisible for as long as the tool was armed, while the
     * identical call a frame later drew it every time. Whatever React's
     * commit sets off in lightweight-charts (an option apply, the autoSize
     * observer) lands between the set and the first paint and takes the
     * crosshair with it. One frame is enough and is not perceptible.
     */
    const frame = requestAnimationFrame(() => {
      setAimRef.current?.(rect.left + plotW * 0.5, rect.top + paneH * 0.45, false);
    });
    return () => cancelAnimationFrame(frame);

  }, [tool, isMobile]);

  // Load historical data + subscribe live
  useEffect(() => {
    let unsub: (() => void) | null = null;
    let cancelled = false;

    async function load() {
      try {
        // The current view shape (span + right offset) is tracked continuously in
        // viewShapeRef, so it survives the data wipe below and lets us keep the
        // same zoom + scroll position on the new symbol.
        const shape = viewShapeRef.current;

        // A `feedNonce` bump re-runs this effect to rebuild a subscription
        // that went quiet, with the same symbol and timeframe as before.
        // Nothing on screen is stale then, so wiping every series, re-setting
        // them all from the fetched array and re-applying the saved viewport
        // is not just wasted work, it is *visible* work: the chart blanks for
        // as long as the fetch takes and then snaps back into place. That is
        // the "the chart reloaded itself" flicker, and on a quiet feed it
        // happened once a minute. Only a real symbol/timeframe change needs
        // the wipe-and-rebuild; a resubscribe reconciles instead.
        //
        // "Same key" is not enough on its own: React runs this effect twice on
        // mount in development, and the first run is cancelled mid-fetch after
        // it has already wiped the series. The second run would then see a
        // matching key over an empty chart and skip the viewport restore that
        // only the full path does. The series actually holding data is the
        // condition that matters.
        const loadKey = `${symbol}|${timeframe}`;
        const resubscribeOnly =
          loadedKeyRef.current === loadKey && candlesRef.current.length > 0;
        // Same symbol, another timeframe: the view on screen carries over
        // (see `carryViewAcrossTimeframe`), read here while the old candles
        // are still loaded. A symbol change keeps restoring where that chart
        // was last left.
        const prevKey = loadedKeyRef.current;
        const timeframeSwitch =
          !resubscribeOnly &&
          prevKey !== null &&
          prevKey !== loadKey &&
          prevKey.slice(0, prevKey.lastIndexOf("|")) === symbol;
        let carried: CarriedView | null = null;
        if (timeframeSwitch && shape) {
          const old = candlesRef.current;
          const range = chartRef.current?.timeScale().getVisibleLogicalRange();
          let rightTime: number | null = null;
          if (range && old.length > 0) {
            const idx = Math.min(old.length - 1, Math.floor(range.to));
            if (idx >= 0) rightTime = old[idx].time;
          }
          carried = { span: shape.span, rightOffset: shape.rightOffset, rightTime };
        }
        loadedKeyRef.current = loadKey;

        if (!resubscribeOnly) {
          // A new symbol or timeframe is fitted to the screen once, but the
          // "A" keeps whatever the user chose. A range set by hand on BTC
          // (60k) left HYPE (64) far below the visible prices, so the new
          // chart drew nothing at all; turning auto scale back on for good
          // fixed that but overrode the user's choice. So: auto scale on for
          // the load, then off again (keeping the fitted range) for every
          // scale that was off. `manualScalesRef` survives a load cancelled
          // mid-flight, which would otherwise read the temporary "on".
          for (const s of [
            candleSeriesRef.current,
            rsiRef.current,
            stochRsiKRef.current,
            macdRef.current,
            adxRef.current,
            squeezeHistRef.current,
            vmcWt2Ref.current,
          ]) {
            if (!s) continue;
            if (s.priceScale().options().autoScale === false) manualScalesRef.current.add(s);
            s.priceScale().applyOptions({ autoScale: true });
          }
          // Immediately wipe previous symbol's data so stale candles never linger.
          publishCandles([]);
          candleSeriesRef.current?.setData([]);
          lineSeriesRef.current?.setData([]);
          areaSeriesRef.current?.setData([]);
          volumeSeriesRef.current?.setData([]);
          setLastPrice(null);
        }
        // Before any new data goes in: the tick weights are computed as the
        // points arrive, and intraday reads local time while daily reads UTC.
        localTimeRef.current?.setIntraday(timeframeToSeconds(timeframe) < 86_400);

        const source = resolveSource(symbol);
        const synthetic = source.kind === "synthetic";
        const klines = await fetchCandles(symbol, timeframe, 1000);
        if (cancelled) return;
        // A day session switching timeframe loads its own history; live data
        // landing after it would paint over the replay. (Replay exit refetches.)
        const replaying = useReplayStore.getState().active;
        if (replaying) {
          // Subscriptions below still run; every handler is frozen in replay.
        } else if (resubscribeOnly) {
          // No-ops when the refetch brought back what is already drawn, and
          // holds the view when it did not.
          applyCandlesKeepingView(klines);
        } else {
          releaseCrosshairOnJump(klines);
          publishCandles(klines);
          // A new market is fitted at once, not eased from the old one.
          snapSmoothAutoscale(chartRef.current);
          if (candleSeriesRef.current) {
            candleSeriesRef.current.setData(
              klines.map((k) => ({
                time: k.time as UTCTimestamp,
                open: k.open,
                high: k.high,
                low: k.low,
                close: k.close,
              })),
            );
          }
        }
        // Scale the price scale's decimal places to this symbol's price —
        // start from the magnitude-based guess so a sub-cent altcoin doesn't
        // flatten to "0.00" under the library's flat 2-decimal default while
        // the real precision loads, then refine to the exchange's actual
        // tick size once known. That's what makes decimals match TradingView
        // per symbol (e.g. BTC at 1 decimal, ETH at 2, NEAR/AVAX at 3)
        // instead of every symbol ≥$1 flattening to the same 2 decimals.
        if (klines.length > 0) {
          const lastClose = klines[klines.length - 1].close;
          const applyPrecision = (precision: number, minMove: number) => {
            // `custom` rather than `price`, only to add the thousands
            // separator; `minMove` still drives the scale's own step, so the
            // levels drawn are unchanged — just written the way the rest of
            // the app writes a price.
            const priceFormat = {
              type: "custom" as const,
              formatter: axisPriceFormatter(precision),
              minMove,
            };
            candleSeriesRef.current?.applyOptions({ priceFormat });
            lineSeriesRef.current?.applyOptions({ priceFormat });
            areaSeriesRef.current?.applyOptions({ priceFormat });
          };
          const guess = priceFormatFor(lastClose);
          applyPrecision(guess.precision, guess.minMove);
          if (source.kind === "binance" || source.kind === "bybit" || source.kind === "bitget") {
            try {
              const info = await getSymbolInfo(symbol, false, source.kind);
              if (!cancelled && info.tickSize > 0) {
                applyPrecision(info.pricePrecision, info.tickSize);
              }
            } catch {
              // keep the magnitude-based guess
            }
          }
        }
        if (!resubscribeOnly && !replaying) {
          const closeData = klines.map((k) => ({ time: k.time as UTCTimestamp, value: k.close }));
          lineSeriesRef.current?.setData(closeData);
          areaSeriesRef.current?.setData(closeData);
          if (volumeSeriesRef.current) {
            volumeSeriesRef.current.setData(
              klines.map((k) => ({
                time: k.time as UTCTimestamp,
                value: k.volume,
                color: volColor(k),
              })),
            );
          }
          updateEMAs();
          updateVWAP();
          updateRSI();
          updateStochRsi();
          updateMACD();
          updateADX();
          updateSqueeze();
          updateVumanchu();
          updateOBV();
        }
        if (!resubscribeOnly && !replaying && chartRef.current && klines.length > 0) {
          const lastIdx = klines.length - 1;
          // A timeframe switch keeps the view being looked at: from the live
          // edge it stays on the live edge, rather than reopening that
          // timeframe wherever it was last left (hours back, at times).
          const switched = carryViewAcrossTimeframe(
            carried,
            klines.map((k) => k.time),
            4,
          );
          // Otherwise where this exact chart was last left wins: it is the
          // place the user chose, and after a restart it is the only record
          // of it. `shape` below only carries the zoom across from the symbol
          // being left, which is the right answer for a chart never seen
          // before.
          const remembered = switched
            ? null
            : restoreViewport(loadViewport(symbol, timeframe), klines.map((k) => k.time));
          if (switched) {
            chartRef.current.timeScale().setVisibleLogicalRange(switched);
          } else if (remembered) {
            chartRef.current.timeScale().setVisibleLogicalRange(remembered);
          } else if (shape) {
            // Preserve the previous zoom (span) and right-edge offset so the new
            // symbol shows at the same scale/position the user was looking at.
            const to = lastIdx + shape.rightOffset;
            chartRef.current.timeScale().setVisibleLogicalRange({ from: to - shape.span, to });
          } else {
            // First load: show the user's preferred number of recent bars.
            // Bypasses lightweight-charts' default "fit all" which zooms out too far.
            const bars = useChartStore.getState().visibleBars;
            chartRef.current.timeScale().setVisibleLogicalRange({
              from: Math.max(0, lastIdx - bars + 1),
              to: lastIdx + 4,
            });
          }
        }
        if (!resubscribeOnly && manualScalesRef.current.size > 0) {
          // Two frames: the fitted range is computed when the chart renders
          // the new data and viewport.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (cancelled) return;
              for (const s of manualScalesRef.current) {
                try {
                  s.priceScale().applyOptions({ autoScale: false });
                } catch {
                  // series removed since
                }
              }
              manualScalesRef.current.clear();
              resyncAutoScaleStates();
            }),
          );
        }
        // Recompute pane offsets in multiple frames: lightweight-charts needs
        // at least two render cycles after setData() to settle pane heights.
        // The setTimeout backup catches cases where the first frames are still early.
        requestAnimationFrame(() => {
          recomputePaneOffsets();
          requestAnimationFrame(() => recomputePaneOffsets());
        });
        setTimeout(() => recomputePaneOffsets(), 200);

        if (klines.length > 0 && !replaying) {
          const last = klines[klines.length - 1];
          const prev = klines[klines.length - 2] ?? last;
          const lp = {
            value: last.close,
            pct: prev.close === 0 ? 0 : ((last.close - prev.close) / prev.close) * 100,
          };
          setLastPrice(lp);
          setCurrentLivePrice(lp.value);
        }

        // Non-Binance sources: poll for fresh data periodically.
        if (source.kind === "yahoo" || source.kind === "fred" || source.kind === "coingecko") {
          const intervalMs =
            source.kind === "yahoo" ? 5000
            : source.kind === "coingecko" ? 60_000
            : 3_600_000; // FRED updates at most daily
          let poll = async () => {
            try {
              const fresh = await fetchCandles(symbol, timeframe, 1000);
              if (cancelled || !candleSeriesRef.current || fresh.length === 0) return;
              // A poll almost always brings back the same history with only
              // the live bar moved. Re-`setData`ing every series and
              // recomputing every study from 1000 bars for that, every five
              // seconds, is the chart visibly rebuilding itself; splice the
              // bars from the one we hold onwards instead, and fall back to a
              // view-keeping replace only when the poll does not overlap.
              const held = candlesRef.current[candlesRef.current.length - 1];
              const from = held ? fresh.findIndex((k) => k.time === held.time) : -1;
              if (from >= 0) {
                const tail = fresh.slice(from);
                if (!tailIsNoop(candlesRef.current, tail)) mergeLiveCandles(tail);
              } else {
                applyCandlesKeepingView(fresh);
              }
            } catch (e) {
              console.error("Polling refresh failed:", e);
            }
          };
          // These sources go through our own /api/* proxies (real Vercel
          // Functions), so keep the timer off while the tab is backgrounded
          // and catch up with one immediate poll on the way back — same
          // treatment as the account poll in useTradingSync.
          let timer: ReturnType<typeof setInterval> | null = null;
          const startPoll = () => {
            if (timer === null) timer = setInterval(() => void poll(), intervalMs);
          };
          const stopPoll = () => {
            if (timer !== null) { clearInterval(timer); timer = null; }
          };
          const onVisibility = () => {
            if (document.hidden) stopPoll();
            else { void poll(); startPoll(); }
          };
          if (!document.hidden) startPoll();
          document.addEventListener("visibilitychange", onVisibility);
          // Real-time stock prices (Finnhub trades, when the user has a key):
          // like a crypto trade, one moves the last price and stretches the
          // live bar, and nothing else. Yahoo keeps supplying the bars.
          let unsubFinnhub = () => {};
          if (source.kind === "yahoo") {
            let lastTradePrice = 0;
            let lastTradeAt = 0;
            let renderedAt = 0;
            let pollingForBar = 0;
            const paint = (price: number, time: number) => {
              const series = candleSeriesRef.current;
              const arr = candlesRef.current;
              const bar = arr[arr.length - 1];
              if (!series || !bar || time < bar.time * 1000) return;
              bar.close = price;
              if (price > bar.high) bar.high = price;
              if (price < bar.low) bar.low = price;
              series.update({
                time: bar.time as UTCTimestamp,
                open: bar.open, high: bar.high, low: bar.low, close: bar.close,
              });
              lineSeriesRef.current?.update({ time: bar.time as UTCTimestamp, value: price });
              areaSeriesRef.current?.update({ time: bar.time as UTCTimestamp, value: price });
              const now = Date.now();
              if (now - renderedAt < PRICE_RENDER_MS) return;
              renderedAt = now;
              const prev = arr[arr.length - 2] ?? bar;
              setLastPrice({
                value: price,
                pct: prev.close === 0 ? 0 : ((price - prev.close) / prev.close) * 100,
              });
              setCurrentLivePrice(price);
            };
            unsubFinnhub = subscribeFinnhubTrades(symbol, (t) => {
              if (cancelled || useReplayStore.getState().active) return;
              const bar = candlesRef.current[candlesRef.current.length - 1];
              if (!bar) return;
              lastTradePrice = t.price;
              lastTradeAt = Date.now();
              // Past the bar's close a new bar is due, and only Yahoo knows
              // its open: ask for it (at most every 3s) and paint on top.
              if (t.time >= barCloseTime(bar.time, timeframe) * 1000) {
                if (Date.now() - pollingForBar > 3000) {
                  pollingForBar = Date.now();
                  void poll().then(() => {
                    if (lastTradePrice) paint(lastTradePrice, Date.now());
                  });
                }
                return;
              }
              paint(t.price, t.time);
            });
            // A poll brings back Yahoo's (slightly older) live bar and would
            // snap the price back to it; put the last trade on top again.
            const basePoll = poll;
            poll = async () => {
              await basePoll();
              if (lastTradePrice && Date.now() - lastTradeAt < 30_000) paint(lastTradePrice, Date.now());
            };
          }
          unsub = () => {
            stopPoll();
            unsubFinnhub();
            document.removeEventListener("visibilitychange", onVisibility);
          };
          return;
        }

        const ws =
          source.kind === "bybit" ? getBybitWS() : source.kind === "bitget" ? getBitgetWS() : getBinanceWS();
        if (synthetic) {
          // Subscribe to each component, recompute synthetic candle on update
          const symbols = extractSymbols(symbol);
          const lastBySym = new Map<string, Candle>();
          const unsubs = symbols.map((s) =>
            ws.subscribeKline({
              symbol: s,
              interval: timeframe,
              onCandle: (k) => {
                if (useReplayStore.getState().active) return; // frozen during replay
                lastTickAtRef.current = lastKlineAtRef.current = Date.now();
                if (activeRef.current) markChartTick();
                lastBySym.set(s, k);
                if (lastBySym.size !== symbols.length) return;
                const synth = evaluateCandleAt(symbol, lastBySym);
                if (!synth) return;
                if (!candleSeriesRef.current) return;
                const arr = candlesRef.current;
                const lastCandle = arr[arr.length - 1];
                if (lastCandle && lastCandle.time === synth.time) {
                  arr[arr.length - 1] = synth;
                } else if (!lastCandle || synth.time > lastCandle.time) {
                  arr.push(synth);
                  if (arr.length > 2000) arr.shift();
                } else {
                  return;
                }
                candleSeriesRef.current.update({
                  time: synth.time as UTCTimestamp,
                  open: synth.open,
                  high: synth.high,
                  low: synth.low,
                  close: synth.close,
                });
                lineSeriesRef.current?.update({ time: synth.time as UTCTimestamp, value: synth.close });
                areaSeriesRef.current?.update({ time: synth.time as UTCTimestamp, value: synth.close });
                if (volumeSeriesRef.current) {
                  volumeSeriesRef.current.update({
                    time: synth.time as UTCTimestamp,
                    value: synth.volume,
                    color: volColor(synth),
                  });
                }
                updateEMAs();
                updateVWAP();
                updateRSI();
                updateStochRsi();
                updateMACD();
                updateADX();
                updateSqueeze();
                updateVumanchu();
              updateOBV();
                const prev = arr[arr.length - 2] ?? lastCandle;
                const lp3 = {
                  value: synth.close,
                  pct:
                    prev && prev.close !== 0
                      ? ((synth.close - prev.close) / prev.close) * 100
                      : 0,
                };
                setLastPrice(lp3);
                setCurrentLivePrice(lp3.value);
              },
            }),
          );
          unsub = () => unsubs.forEach((u) => u());
          return;
        }
        /*
         * The price comes off the trade feed; the bar comes off the kline
         * feed.
         *
         * Both exchanges publish klines on a fixed interval — 250ms on
         * Binance futures, 1s on spot — however busy the market is, so a
         * chart driven by klines alone cannot show a price moving faster
         * than that. TradingView's last price comes from the trade stream,
         * which pushes per execution, and that is the difference you see
         * between the two numbers on a liquid perp.
         *
         * So trades move the last price and stretch the live bar, and that
         * is all they do: the kline frame right behind them carries the
         * exchange's authoritative open/high/low/volume and is what
         * recomputes the studies. Recomputing every study per trade would
         * cost 5.4ms over 2000 candles on a desktop and several times that
         * on a phone, dozens of times a second, for a number that the next
         * kline frame was about to correct anyway.
         *
         * Two rates, for two different costs. The series update is
         * imperative and cheap, so it runs once per animation frame — a
         * burst of trades inside one frame collapses into the last price,
         * which is the only one that would have been drawn. `setLastPrice`
         * re-renders this component, which is not cheap, so it is held to
         * PRICE_RENDER_MS; the eye cannot read a number changing faster.
         */
        // A handler that outlived its symbol must not touch the chart: it
        // writes into the live bar this component holds, whatever symbol that
        // bar now belongs to. An ETH price (~1,470) was seen painted into a BTC
        // (~47,600) candle on a phone, cause not found; this and the symbol
        // check in the socket's dispatch drop such a frame and report it to
        // `client_errors`. Checked against the prop, not the closure.
        const stale = (what: string) => {
          if (!cancelled && symbolRef.current === symbol) return false;
          reportError(new Error("Stale chart feed handler"), "price-chart", {
            what,
            handlerSymbol: symbol,
            chartSymbol: symbolRef.current,
            cancelled,
          });
          return true;
        };
        let pendingTrade: number | null = null;
        let pendingTradeTime = 0;
        let tradeFrame = 0;
        let lastPriceRenderAt = 0;
        const applyTrade = () => {
          tradeFrame = 0;
          const price = pendingTrade;
          pendingTrade = null;
          if (price === null || stale("trade-frame")) return;
          if (useReplayStore.getState().active) return;
          const series = candleSeriesRef.current;
          const arr = candlesRef.current;
          const bar = arr[arr.length - 1];
          if (!series || !bar) return;
          // Past the bar's close there is a new bar to open, and only the
          // kline stream knows when: leave it to the frame behind this one.
          // Judged by the trade's own exchange timestamp, not `Date.now()`:
          // against a system clock running a minute fast, every trade in a
          // 1m bar's last minute was dropped.
          if (pendingTradeTime >= barCloseTime(bar.time, timeframe)) return;
          bar.close = price;
          if (price > bar.high) bar.high = price;
          if (price < bar.low) bar.low = price;
          series.update({
            time: bar.time as UTCTimestamp,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
          });
          lineSeriesRef.current?.update({ time: bar.time as UTCTimestamp, value: price });
          areaSeriesRef.current?.update({ time: bar.time as UTCTimestamp, value: price });
          const now = Date.now();
          if (now - lastPriceRenderAt < PRICE_RENDER_MS) return;
          lastPriceRenderAt = now;
          const prev = arr[arr.length - 2] ?? bar;
          const lp = {
            value: price,
            pct: prev.close === 0 ? 0 : ((price - prev.close) / prev.close) * 100,
          };
          setLastPrice(lp);
          setCurrentLivePrice(price);
        };
        const unsubTrades = ws.subscribeTrades(symbol, (t) => {
          if (stale("trade")) return;
          if (useReplayStore.getState().active) return;
          // A trade is proof this symbol's stream is alive, which is what
          // keeps the REST repair loop from treating a quiet kline interval
          // as a dead subscription.
          lastTickAtRef.current = Date.now();
          if (activeRef.current) markChartTick();
          pendingTrade = t.price;
          pendingTradeTime = t.time;
          if (tradeFrame === 0) tradeFrame = requestAnimationFrame(applyTrade);
        });

        const unsubKline = ws.subscribeKline({
          symbol,
          interval: timeframe,
          onCandle: (k) => {
            if (stale("kline")) return;
            if (useReplayStore.getState().active) return; // frozen during replay
            lastTickAtRef.current = lastKlineAtRef.current = Date.now();
            if (activeRef.current) markChartTick();
            if (!candleSeriesRef.current) return;
            const arr = candlesRef.current;
            const lastCandle = arr[arr.length - 1];
            if (lastCandle && lastCandle.time === k.time) {
              arr[arr.length - 1] = k;
            } else if (!lastCandle || k.time > lastCandle.time) {
              arr.push(k);
              if (arr.length > 2000) arr.shift();
            } else {
              return;
            }
            candleSeriesRef.current.update({
              time: k.time as UTCTimestamp,
              open: k.open,
              high: k.high,
              low: k.low,
              close: k.close,
            });
            lineSeriesRef.current?.update({ time: k.time as UTCTimestamp, value: k.close });
            areaSeriesRef.current?.update({ time: k.time as UTCTimestamp, value: k.close });
            if (volumeSeriesRef.current) {
              volumeSeriesRef.current.update({
                time: k.time as UTCTimestamp,
                value: k.volume,
                color: volColor(k),
              });
            }
            updateEMAs();
            updateVWAP();
            updateRSI();
            updateStochRsi();
            updateMACD();
            updateADX();
            updateSqueeze();
            updateVumanchu();
            updateOBV();
            const prev = arr[arr.length - 2] ?? lastCandle;
            const lp4 = {
              value: k.close,
              pct: prev && prev.close !== 0 ? ((k.close - prev.close) / prev.close) * 100 : 0,
            };
            setLastPrice(lp4);
            setCurrentLivePrice(lp4.value);
            lastPriceRenderAt = Date.now();
          },
        });
        unsub = () => {
          if (tradeFrame !== 0) cancelAnimationFrame(tradeFrame);
          unsubTrades();
          unsubKline();
        };
      } catch (e) {
        console.error("Failed to load chart data:", e);
      }
    }

    load();

    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
    // `feedNonce` is not data — bumping it rebuilds the subscription when the
    // socket looks healthy but this symbol's stream has gone quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe, feedNonce]);

  // ── Bar replay ─────────────────────────────────────────────────────────────
  // Push a candle slice through every series + indicator. Indicators read
  // candlesRef, so pointing it at the slice truncates them for free.
  /**
   * Splice a short tail of freshly fetched bars into the live array.
   *
   * Used by the REST fallback below, which runs when the socket is open but
   * delivering nothing. Deliberately not `applyReplayCandles`: that re-sets
   * every series from a 1000-bar array, which is far too much to repeat every
   * few seconds just to move the last candle.
   */
  function mergeLiveCandles(tail: Candle[]) {
    if (tail.length === 0 || !candleSeriesRef.current) return;
    const arr = candlesRef.current;
    for (const k of tail) {
      const last = arr[arr.length - 1];
      if (last && last.time === k.time) arr[arr.length - 1] = k;
      else if (!last || k.time > last.time) {
        arr.push(k);
        if (arr.length > 2000) arr.shift();
      } else continue;
      const t = k.time as UTCTimestamp;
      candleSeriesRef.current.update({ time: t, open: k.open, high: k.high, low: k.low, close: k.close });
      lineSeriesRef.current?.update({ time: t, value: k.close });
      areaSeriesRef.current?.update({ time: t, value: k.close });
      volumeSeriesRef.current?.update({
        time: t,
        value: k.volume,
        color: volColor(k),
      });
    }
    updateEMAs();
    updateVWAP();
    updateRSI();
    updateStochRsi();
    updateMACD();
    updateADX();
    updateSqueeze();
    updateVumanchu();
    updateOBV();
    const last = arr[arr.length - 1];
    const prev = arr[arr.length - 2] ?? last;
    if (last) {
      const lp = {
        value: last.close,
        pct: prev.close === 0 ? 0 : ((last.close - prev.close) / prev.close) * 100,
      };
      setLastPrice(lp);
      setCurrentLivePrice(lp.value);
    }
  }

  /**
   * Replace the whole candle array without moving the chart.
   *
   * Every refetch path — coming back to a live feed, filling a hole left by a
   * sleeping socket — goes through `applyReplayCandles`, which `setData`s
   * every series. The logical range survives that call, but it points at
   * positions in an array whose contents have shifted, so the chart jumped
   * each time; coming back to the app read as the chart rebuilding itself.
   * Capturing the view in terms the new array can be measured against, and
   * reapplying it, keeps the same bars on screen.
   *
   * The identical-data case skips the work altogether: a refetch a few
   * seconds after leaving usually brings back exactly what is already drawn,
   * and re-setting every series and recomputing every indicator for that is
   * pure churn.
   */
  /*
   * "Back to now", animated here rather than by lightweight-charts. Its own
   * `scrollToRealTime` (5.2) never applies its last step: the frame that
   * finishes the animation is skipped, so the scroll stops on the frame
   * before, a few percent short of the live edge. From far back that is
   * dozens or hundreds of bars, which left the button on screen and took a
   * second click. This eases to the same offset (the time scale's
   * `rightOffset`) and always ends exactly on it. A press or wheel on the
   * chart while it runs hands control back to the user.
   */
  function scrollToLive() {
    const chart = chartRef.current;
    if (!chart) return;
    liveScrollStopRef.current?.();
    const ts = chart.timeScale();
    const target = ts.options().rightOffset;
    const start = ts.scrollPosition();
    const root = outerRef.current;
    const t0 = performance.now();
    let raf = 0;
    const stop = () => {
      cancelAnimationFrame(raf);
      root?.removeEventListener("pointerdown", stop, true);
      root?.removeEventListener("wheel", stop, true);
      if (liveScrollStopRef.current === stop) liveScrollStopRef.current = null;
    };
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / LIVE_SCROLL_MS));
      const eased = 1 - (1 - p) ** 3;
      try {
        ts.scrollToPosition(start + (target - start) * eased, false);
      } catch {
        // chart removed mid-scroll
        stop();
        return;
      }
      if (p < 1) raf = requestAnimationFrame(step);
      else stop();
    };
    liveScrollStopRef.current = stop;
    raf = requestAnimationFrame(step);
    // After this click's own pointerdown, so only a later press cancels.
    root?.addEventListener("pointerdown", stop, true);
    root?.addEventListener("wheel", stop, true);
  }

  function applyCandlesKeepingView(fetched: Candle[]) {
    // A refetch of the newest bars must not drop the older pages loaded by
    // panning left (`history-paging.ts`).
    const arr = useReplayStore.getState().active ? fetched : keepOlderHistory(candlesRef.current, fetched);
    if (sameCandles(candlesRef.current, arr)) return;
    const ts = chartRef.current?.timeScale();
    const before = ts
      ? captureViewport(ts.getVisibleLogicalRange(), candlesRef.current.map((c) => c.time))
      : null;
    applyReplayCandles(arr);
    if (ts && before) {
      const next = restoreViewport(before, arr.map((c) => c.time));
      if (next) ts.setVisibleLogicalRange(next);
    }
  }

  /*
   * Older history, a page at a time, as the view nears the first bar — the
   * way TradingView loads it. The first load is one request of 1000 bars;
   * without this a daily chart ended about three years back with nothing to
   * scroll into. Klines go browser → exchange, so a page costs no Vercel
   * invocation. Prepending shifts every logical index by the bars added, so
   * the visible range is shifted by the same amount and the view does not
   * move. Not in replay, which runs on its own slices, and not for sources
   * that cannot page (`fetchOlderCandles` returns [] for them, which also
   * marks this symbol exhausted).
   */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const ts = chart.timeScale();
    const key = `${symbol}|${timeframe}`;
    let loading = false;
    let exhausted = false;
    let cancelled = false;

    const maybePage = async () => {
      if (loading || exhausted || cancelled) return;
      if (useReplayStore.getState().active) return;
      const range = ts.getVisibleLogicalRange();
      const candles = candlesRef.current;
      if (!range || !shouldPage(range.from, candles.length)) return;
      if (loadedKeyRef.current !== key) return;
      const first = candles[0].time;
      loading = true;
      try {
        const older = await fetchOlderCandles(symbol, timeframe, first, PAGE_BARS);
        if (cancelled || loadedKeyRef.current !== key || useReplayStore.getState().active) return;
        const now = candlesRef.current;
        if (!now.length || now[0].time !== first) return;
        const next = prependOlder(now, older);
        const added = next.length - now.length;
        if (added <= 0) {
          exhausted = true;
          return;
        }
        if (older.length < PAGE_BARS) exhausted = true;
        const before = ts.getVisibleLogicalRange();
        applyReplayCandles(next);
        if (before) ts.setVisibleLogicalRange({ from: before.from + added, to: before.to + added });
      } catch {
        // A failed page is retried on the next pan.
      } finally {
        loading = false;
      }
    };

    const onRange = () => void maybePage();
    ts.subscribeVisibleLogicalRangeChange(onRange);
    return () => {
      cancelled = true;
      ts.unsubscribeVisibleLogicalRangeChange(onRange);
    };
  }, [symbol, timeframe]);

  function applyReplayCandles(arr: Candle[]) {
    releaseCrosshairOnJump(arr);
    publishCandles(arr);
    if (candleSeriesRef.current) {
      candleSeriesRef.current.setData(
        arr.map((k) => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })),
      );
    }
    const closeData = arr.map((k) => ({ time: k.time as UTCTimestamp, value: k.close }));
    lineSeriesRef.current?.setData(closeData);
    areaSeriesRef.current?.setData(closeData);
    if (volumeSeriesRef.current) {
      volumeSeriesRef.current.setData(
        arr.map((k) => ({
          time: k.time as UTCTimestamp,
          value: k.volume,
          color: volColor(k),
        })),
      );
    }
    updateEMAs();
    updateVWAP();
    updateRSI();
    updateStochRsi();
    updateMACD();
    updateADX();
    updateSqueeze();
    updateVumanchu();
    updateOBV();
    setFutureAxis(useReplayStore.getState().active ? arr : []);
    if (arr.length) {
      const last = arr[arr.length - 1];
      const prev = arr[arr.length - 2] ?? last;
      setLastPrice({ value: last.close, pct: prev.close === 0 ? 0 : ((last.close - prev.close) / prev.close) * 100 });
      setCurrentLivePrice(last.close);
    }
  }

  /**
   * Drop the crosshair before the series move to bars of another date.
   *
   * Each `setData` makes the library hit-test the crosshair against every
   * series, and the ones not replaced yet still hold the old bars. When those
   * are all left of the new view, a histogram (MACD, Squeeze) throws "Value is
   * null" there, the rest of the series never get their data and the chart
   * stays black. It comes back on the next pointer move.
   */
  function releaseCrosshairOnJump(arr: Candle[]) {
    const step = timeframeToSeconds(timeframeRef.current);
    if (isDataJump(candlesRef.current, arr, step)) chartRef.current?.clearCrosshairPosition();
  }

  /** Whitespace for `FUTURE_AXIS_BARS` bars after the last of `arr` (none when empty). */
  function setFutureAxis(arr: Candle[]) {
    const s = futureAxisRef.current;
    if (!s) return;
    if (!arr.length) {
      s.setData([]);
      return;
    }
    const step = timeframeToSeconds(timeframeRef.current);
    const last = arr[arr.length - 1].time;
    const pts = [];
    for (let i = 1; i <= FUTURE_AXIS_BARS; i++) pts.push({ time: (last + i * step) as UTCTimestamp });
    s.setData(pts);
  }

  // Leaving replay drops the future whitespace, whichever path refetches.
  useEffect(() => {
    if (!replayActive) futureAxisRef.current?.setData([]);
  }, [replayActive]);

  // The native last-value label stays on, under the last-price block.
  //
  // `BarCountdown` draws price, change and countdown as one plate over it, so
  // it is never seen — but it is what lightweight-charts' label alignment
  // treats as the anchor: it never moves, wins a tie with any other label at
  // the same price, and every other label on the axis is stacked away from it.
  // With it off, a drawing's label or the High/Low tag at the last price slid
  // under the plate. The plate's extra lines get their room the same way
  // (`BarCountdown`'s reserved labels). In bar replay the plate is not mounted
  // and this label is simply the last price.
  useEffect(() => {
    for (const ref of [candleSeriesRef, lineSeriesRef, areaSeriesRef]) {
      ref.current?.applyOptions({ lastValueVisible: true });
    }
  }, [replayActive, chartType]);

  // Re-apply the price pane's share whenever it changes.
  //
  // The sub-pane effects set it when they create their pane, but `useIsMobile`
  // is false on the first render by design (it is SSR-safe and only learns the
  // real width after mount), so those effects had already run with the desktop
  // value. Without this the phone layout silently kept the 3:1:1 split.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      chart.panes()[0]?.setStretchFactor(mainPaneStretch);
    } catch {
      // Pane 0 always exists once the chart is built; ignore a teardown race.
    }
  }, [mainPaneStretch, indicators]);

  // Pane heights dragged by hand survive a reload (see the hook). Declared
  // here on purpose: after the sub-pane builders, before the maximize effect.
  const paneOwners: (IndicatorKey | null)[] = [null];
  for (const k of ["rsi", "stochrsi", "macd", "adx", "squeeze", "vumanchu", "obv"] as const) {
    if (!indicators[k]) continue;
    const i = panelIndexFor(k);
    if (paneOwners[i] === undefined || paneOwners[i] === null) paneOwners[i] = k;
  }
  usePaneStretchPersistence(
    { containerRef, chartRef },
    { paneOwners, subPanesHidden, maximizedPane, mainPaneStretch, indicators, indicatorOverlays },
    recomputePaneOffsets,
  );

  // Maximize / restore a sub-pane. Declared after every effect that sets a
  // pane's stretch (the sub-pane builders and the price pane's share above),
  // so toggling a study while maximized cannot pop the other panes back open.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const panes = chart.panes();
    const idx = maximizedPane ? indicatorPaneIdxRef.current[maximizedPane as keyof typeof indicatorPaneIdxRef.current] : -1;
    const valid = !!maximizedPane && indicators[maximizedPane] && idx > 0 && idx < panes.length;
    if (maximizedPane && !valid) {
      // Its study was removed (or moved into another pane): restore.
      setMaximizedPane(null);
      return;
    }
    try {
      if (valid) {
        if (!preMaxStretchRef.current) preMaxStretchRef.current = panes.map((p) => p.getStretchFactor());
        panes.forEach((p, i) => p.setStretchFactor(i === idx ? 1 : 0));
      } else if (preMaxStretchRef.current) {
        const saved = preMaxStretchRef.current;
        preMaxStretchRef.current = null;
        panes.forEach((p, i) => {
          if (i === 0) p.setStretchFactor(mainPaneStretch);
          else if (subPanesHidden) p.setStretchFactor(0);
          else p.setStretchFactor(saved[i] && saved[i] > 0 ? saved[i] : 1);
        });
      } else {
        return;
      }
    } catch {
      return;
    }
    requestAnimationFrame(() => recomputePaneOffsets());
     
  }, [maximizedPane, indicators, indicatorOverlays, mainPaneStretch, subPanesHidden]);

  // A new symbol or timeframe starts with no tick of its own.
  useEffect(() => {
    resetChartTick();
    lastTickAtRef.current = 0;
    lastKlineAtRef.current = 0;
  }, [symbol, timeframe]);

  // Repair stale data, whatever caused it.
  //
  // The socket watchdog in the WS clients catches a feed that has gone silent,
  // and the status-transition effect below refetches once it comes back. Both
  // reason about the *connection*. This one reasons about the **data**, which
  // is what the user actually sees: if the newest bar's close time is already
  // in the past and no successor has arrived, the chart is frozen — and it
  // does not matter whether that was a half-open socket, a laptop waking from
  // sleep, a dropped subscription, a reconnect that raced, or something not
  // thought of yet. Checking the symptom covers every cause at once, so this
  // is the backstop that makes "the chart is stuck" self-healing rather than
  // something to diagnose.
  //
  // Restricted to the streaming sources on purpose: a REST-poll series (FRED
  // updates at most daily) is *legitimately* older than its last bar's close,
  // and would refetch forever.
  useEffect(() => {
    const kind = resolveSource(symbol).kind;
    if (kind !== "binance" && kind !== "bybit" && kind !== "bitget") return;

    let cancelled = false;
    let inFlight = false;
    const startedAt = Date.now();

    const isStale = () => {
      const arr = candlesRef.current;
      const last = arr[arr.length - 1];
      if (!last) return false;
      return Date.now() / 1000 > barCloseTime(last.time, timeframe) + STALE_BAR_GRACE_SEC;
    };

    const repair = async () => {
      if (cancelled || inFlight || document.hidden) return;
      if (useReplayStore.getState().active) return;

      // Two different silences, with two different repairs.
      //
      // A quiet *stream* means this symbol stopped delivering while the socket
      // is otherwise fine — the shared Binance connection also carries the
      // watchlist's miniTickers, so it keeps looking alive and its own
      // watchdog never fires. Refetching would paper over that until the next
      // bar; what it needs is the subscription rebuilt.
      // Two different questions, and conflating them breaks one or the other.
      //
      // "Is the stream quiet?" must count from mount when no tick has *ever*
      // arrived — a socket that opens and never delivers is the whole reason
      // the REST fallback exists, and keying it on tick age alone (Infinity
      // forever) silently disabled the fallback in exactly that case.
      //
      // "May I rebuild the subscription?" is stricter: before the first tick
      // the initial fetch may still be in flight and the subscription may not
      // exist yet, so tearing it down cancels the load. Give it a fair chance
      // first.
      const now = Date.now();
      const tickAge = lastTickAtRef.current ? now - lastTickAtRef.current : Infinity;
      const klineAge = lastKlineAtRef.current ? now - lastKlineAtRef.current : Infinity;
      const quietFor = tickAge === Infinity ? now - startedAt : tickAge;
      const streamQuiet = quietFor > CHART_TICK_STALE_MS;
      const mayResubscribe =
        tickAge !== Infinity || now - startedAt > RESUBSCRIBE_MIN_GAP_MS;
      // "The newest bar is past its close" compares the exchange's bar times
      // with this machine's clock, so a clock running fast reads a perfectly
      // live bar as frozen — 45s fast was enough to splice a REST tail over
      // the live candle every five seconds for a quarter of every minute,
      // and the tail lags the socket, so the candle snapped back and every
      // study was recomputed: the chart "reloading itself". A kline stream
      // that is still delivering opens each new bar itself, so trailing bars
      // can only be missing once it has gone quiet; asking that first makes
      // the check immune to the clock without giving up any case it covers.
      const barsStale = klineAge > KLINE_QUIET_MS && isStale();
      if (!streamQuiet && !barsStale) return;

      if (
        streamQuiet &&
        mayResubscribe &&
        Date.now() - lastResubAtRef.current > RESUBSCRIBE_MIN_GAP_MS
      ) {
        lastResubAtRef.current = Date.now();
        setFeedNonce((n) => n + 1);
        // The rebuild refetches on its own; don't also pull here.
        return;
      }

      inFlight = true;
      try {
        if (barsStale) {
          // A hole where closed bars should be — but a *bounded* one. Candle
          // history never changes, so the only bars that can be missing are
          // the ones that closed since the newest one held, and a tail that
          // size fills exactly the same hole as a 1000-bar reload for a
          // fraction of the work.
          //
          // The reload is what made this the flicker the user sees. The check
          // above cannot tell "a newer bar is missing" from "no newer bar
          // exists", so on a thin symbol — or any symbol between trades on a
          // low timeframe — it stays true however many times it is repaired,
          // and the repair ran every five seconds: a full `setData` on every
          // series plus every indicator recomputed, forever. The reload is
          // kept only for a gap too wide to splice or a tail that does not
          // reach back to what we hold, and then at most once a minute.
          const arr = candlesRef.current;
          const last = arr[arr.length - 1] ?? null;
          const tfSec = timeframeToSeconds(timeframe);
          const gap = last ? missingBars(last.time, tfSec, Date.now() / 1000) : Infinity;
          const spliceable = last !== null && gap <= MAX_SPLICE_BARS;

          let tail: Candle[] | null = null;
          if (spliceable) {
            tail = await fetchCandles(symbol, timeframe, Math.max(3, Math.min(MAX_SPLICE_BARS, gap + 2)));
            if (cancelled || useReplayStore.getState().active) return;
          }

          if (tail && tail.length > 0 && tailConnects(last!.time, tail[0].time, tfSec)) {
            // Splicing an unchanged tail would still recompute every study,
            // which on a symbol the exchange has nothing new for is the whole
            // cost for no change at all.
            if (!tailIsNoop(arr, tail)) mergeLiveCandles(tail);
          } else if (Date.now() - lastFullFetchAtRef.current > FULL_REFETCH_MIN_GAP_MS) {
            lastFullFetchAtRef.current = Date.now();
            const fresh = await fetchCandles(symbol, timeframe, 1000);
            if (cancelled || useReplayStore.getState().active || fresh.length === 0) return;
            applyCandlesKeepingView(fresh);
          }
        } else {
          // Socket open but mute, and the bars are still current: keep the
          // chart live over REST instead of standing still until the bar
          // rolls. A short tail is all that can have changed.
          const tail = await fetchCandles(symbol, timeframe, 3);
          if (cancelled || useReplayStore.getState().active) return;
          mergeLiveCandles(tail);
        }
      } catch (e) {
        console.error("Feed fallback fetch failed:", e);
      } finally {
        inFlight = false;
      }
    };

    const id = setInterval(() => void repair(), STALE_BAR_CHECK_MS);
    // Coming back to the tab is the single most likely moment to be stale —
    // a sleeping machine delivers no WS frames and fires no timers.
    const onWake = () => void repair();
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    window.addEventListener("online", onWake);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
      window.removeEventListener("online", onWake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe]);

  // Recover the bars missed while the socket was gone.
  //
  // A kline stream only sends updates from the moment of subscription, so a
  // reconnect resumes the live bar but leaves a hole where every bar that
  // closed during the outage should be: the chart looks current while the last
  // few minutes are quietly missing, and the bar-close countdown counts down
  // against a stale bar. Refetching on the way back up is the only way to
  // close that gap.
  useEffect(() => {
    const src = resolveSource(symbol);
    if (src.kind !== "binance" && src.kind !== "bybit" && src.kind !== "bitget") return;
    const emitter =
      src.kind === "bybit"
        ? getBybitWS().status
        : src.kind === "bitget"
          ? getBitgetWS().status
          : getBinanceWS().statusFor(symbol);

    // Read before subscribing: `subscribe` replays the current value, and an
    // already-live feed must not be mistaken for a recovery.
    //
    // `seenFirst` covers the other end of the same mistake: on a cold load the
    // emitter starts at "down" and the socket's first connect flips it to
    // "live", which is not a recovery from anything — treating it as one made
    // every page load fetch 1000 bars twice.
    let wasLive = emitter.get() === "live";
    let seenFirst = false;
    let cancelled = false;
    const unsub = emitter.subscribe((st) => {
      const live = st === "live";
      const recovered = live && !wasLive && seenFirst;
      wasLive = live;
      seenFirst = true;
      // Only on the way back up, and never before the initial fetch has put
      // something on the chart — that path already loads fresh data itself.
      if (!recovered || candlesRef.current.length === 0) return;
      if (useReplayStore.getState().active) return;
      void (async () => {
        try {
          const fresh = await fetchCandles(symbol, timeframe, 1000);
          if (cancelled || useReplayStore.getState().active || fresh.length === 0) return;
          applyCandlesKeepingView(fresh);
        } catch (e) {
          console.error("Reconnect refetch failed:", e);
        }
      })();
    });
    return () => {
      cancelled = true;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe]);

  // Enter: snapshot the full array. Exit: refetch fresh (also catches bars that
  // closed while replay was frozen) and let the live WS resume.
  useEffect(() => {
    if (replayActive) {
      const full = candlesRef.current.slice();
      replayFullRef.current = full;
      useReplayStore.getState().setTotal(full.length);
      useBacktestStore.getState().setCandles(full);
    } else if (replayFullRef.current.length) {
      replayFullRef.current = [];
      let cancelled = false;
      (async () => {
        try {
          const fresh = await fetchCandles(symbol, timeframe, 1000);
          if (cancelled || useReplayStore.getState().active) return;
          applyCandlesKeepingView(fresh);
        } catch (e) {
          console.error("Replay exit refetch failed:", e);
        }
      })();
      return () => {
        cancelled = true;
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayActive]);

  // Render the truncated slice as the playhead moves. We subscribe to the replay
  // store imperatively and coalesce work to a single animation frame: holding the
  // step key (or a fast play speed) advances the cursor faster than the chart can
  // redraw, so we always render only the LATEST cursor once per frame — bounding
  // the work regardless of input rate (fixes the renderer OOM crash).
  useEffect(() => {
    if (!replayActive) return;
    let raf = 0;
    let lastRendered = -1;
    let lastFull: Candle[] | null = null;

    const apply = () => {
      raf = 0;
      const { cursorIndex, picking, active, loading } = useReplayStore.getState();
      // A session load swaps the whole array; render nothing from the old one
      // in the meantime.
      if (!active || picking || loading) return;
      const full = replayFullRef.current;
      if (!full.length || (cursorIndex === lastRendered && full === lastFull)) return;
      // The initial placement render — also after a session swapped the array,
      // which positions its own viewport.
      const isFirst = lastRendered === -1 || full !== lastFull;
      lastRendered = cursorIndex;
      lastFull = full;
      applyReplayCandles(full.slice(0, Math.min(cursorIndex + 1, full.length)));
      // A new session's own frame, right after its candles are drawn, and once
      // more on the next frames in case anything settles the view after them.
      const frame = replayFrameRef.current;
      if (frame && frame.full === full) {
        replayFrameRef.current = null;
        const ts = chartRef.current?.timeScale();
        ts?.setVisibleLogicalRange(frame.range);
        requestAnimationFrame(() => {
          chartRef.current?.timeScale().setVisibleLogicalRange(frame.range);
          requestAnimationFrame(() => chartRef.current?.timeScale().setVisibleLogicalRange(frame.range));
        });
        return;
      }
      // Never move the viewport on the initial pick — later candles just vanish
      // in place. Once advancing, follow the right edge only when the cursor
      // scrolls off (so panning back to inspect stays free).
      if (isFirst) return;
      const ts = chartRef.current?.timeScale();
      const vr = ts?.getVisibleLogicalRange();
      if (ts && vr && cursorIndex > vr.to - 1) {
        const width = vr.to - vr.from;
        ts.setVisibleLogicalRange({ from: cursorIndex - width + 4, to: cursorIndex + 4 });
      }
    };

    const schedule = () => {
      if (raf) return; // one apply per frame — coalesce rapid ticks
      raf = requestAnimationFrame(apply);
    };

    schedule(); // render the starting slice
    const unsub = useReplayStore.subscribe(schedule);
    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayActive]);

  // Auto-advance while playing (speed = bars per second).
  useEffect(() => {
    if (!replayActive || replayPicking || !replayPlaying) return;
    const id = setInterval(
      () => useReplayStore.getState().stepForward(),
      Math.max(50, Math.round(1000 / replaySpeed)),
    );
    return () => clearInterval(id);
  }, [replayActive, replayPicking, replayPlaying, replaySpeed]);

  // Day-by-day backtesting: load the chosen day's history and put the playhead
  // on the last bar before the window opens (08:30 New York), with the days
  // before it on screen as context and nothing after the window loaded at all.
  const replaySessionNonce = useReplayStore((s) => s.sessionNonce);
  useEffect(() => {
    const st = useReplayStore.getState();
    const date = st.sessionDate;
    if (!replayActive || !date || !active) return;
    let cancelled = false;
    (async () => {
      const win = sessionWindow(date);
      const tfSec = timeframeToSeconds(timeframe);
      try {
        // History ending at the UTC close of the day, not the window's 17:00
        // New York, so a trade still open at the cash close can play out:
        // 1000 bars is still ~3 days of context on 5m and ~10 on 15m.
        // A backtest trade still open at 00:00 UTC asks to reveal past the day's
        // close: then the history runs half a day beyond that point instead.
        const reveal = useReplayStore.getState().sessionRevealedUntil;
        const dataEnd =
          reveal !== null && reveal > sessionDataEnd(date)
            ? Math.min(Math.floor(Date.now() / 1000) + tfSec, reveal + 12 * 3600)
            : sessionDataEnd(date);
        const arr = await fetchOlderCandles(symbol, timeframe, dataEnd, 1000);
        if (cancelled || useReplayStore.getState().sessionNonce !== replaySessionNonce) return;
        const keep = useReplayStore.getState().sessionRevealedUntil;
        const idx =
          keep !== null
            ? Math.max(indexForRevealedUntil(arr, tfSec, keep), sessionStartIndex(arr, win.start))
            : sessionStartIndex(arr, win.start);
        if (arr.length === 0) {
          useReplayStore.getState().sessionFailed(
            "Day replay needs a Binance, Bybit or Bitget symbol",
          );
          return;
        }
        if (idx < 0) {
          useReplayStore.getState().sessionFailed("No data before this day's window");
          return;
        }
        replayFullRef.current = arr;
        useBacktestStore.getState().setCandles(arr);
        const rs = useReplayStore.getState();
        rs.setTotal(arr.length);
        rs.setStart(sessionStartIndex(arr, win.start));
        rs.setCursor(idx);
        rs.sessionLoaded();
        // After the slice is drawn (the render effect runs next frame): show
        // the run-up to the window with the window's own width to the right.
        const barsInWindow = Math.ceil((win.end - win.start) / tfSec);
        // A strategy trade asks for its own frame: the signal's run-up, the
        // trade, and a little after it.
        const focus = useReplayStore.getState().sessionFocus;
        const fA = focus ? indexForRevealedUntil(arr, tfSec, focus.from) : -1;
        const fB = focus ? indexForRevealedUntil(arr, tfSec, focus.to) : -1;
        const range =
          fA >= 0 && fB >= fA
            ? { from: fA - 40, to: fB + Math.max(12, Math.round((fB - fA) * 0.3)) }
            : { from: idx - Math.max(60, barsInWindow), to: idx + barsInWindow + 4 };
        // The slice render applies it once this array is on the chart.
        replayFrameRef.current = { full: arr, range };
      } catch (e) {
        if (cancelled) return;
        console.error("Session load failed:", e);
        useReplayStore.getState().sessionFailed("Could not load this day");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayActive, replaySessionNonce, active]);

  // A day session loads history only up to that day's UTC close. When the
  // playhead gets near the last loaded bar, fetch the bars after it, so a
  // replay (or a backtest trade) can keep going into the next days.
  useEffect(() => {
    if (!replayActive || !active) return;
    let busy = false;
    let cancelled = false;
    const tfSec = timeframeToSeconds(timeframe);
    const check = () => {
      const st = useReplayStore.getState();
      if (busy || !st.sessionDate || st.loading || st.picking) return;
      const full = replayFullRef.current;
      if (!full.length || st.cursorIndex < full.length - 60) return;
      const lastT = full[full.length - 1].time as number;
      const now = Math.floor(Date.now() / 1000);
      if (lastT + 2 * tfSec > now) return; // already at the present
      busy = true;
      const nonce = st.sessionNonce;
      const end = Math.min(now + tfSec, lastT + 1001 * tfSec);
      fetchOlderCandles(symbol, timeframe, end, 1000)
        .then((more) => {
          if (cancelled || useReplayStore.getState().sessionNonce !== nonce || replayFullRef.current !== full) return;
          const extra = more.filter((c) => (c.time as number) > lastT);
          if (!extra.length) return;
          const next = full.concat(extra);
          replayFullRef.current = next;
          useBacktestStore.getState().setCandles(next);
          useReplayStore.getState().setTotal(next.length);
        })
        .catch((e) => console.error("Replay forward fetch failed:", e))
        .finally(() => {
          busy = false;
        });
    };
    check();
    const unsub = useReplayStore.subscribe(check);
    return () => {
      cancelled = true;
      unsub();
    };
  }, [replayActive, active, symbol, timeframe]);

  // Changing symbol cancels replay (the load effect reloads fresh data). So
  // does changing timeframe — except in a day session, which reloads the same
  // day on the new timeframe without revealing anything the old one had not.
  const replayKeyRef = useRef({ symbol, timeframe });
  useEffect(() => {
    const prev = replayKeyRef.current;
    replayKeyRef.current = { symbol, timeframe };
    const st = useReplayStore.getState();
    if (!st.active) return;
    if (prev.symbol === symbol && st.sessionDate && !st.loading) {
      const full = replayFullRef.current;
      const bar = full[Math.min(st.cursorIndex, full.length - 1)];
      const revealedUntil = bar ? bar.time + timeframeToSeconds(prev.timeframe) : undefined;
      const date = st.sessionDate;
      // Deferred out of this commit, so the session starts after the
      // timeframe's own load effect has wiped the series, not during it.
      queueMicrotask(() => useReplayStore.getState().startSession(date, revealedUntil));
      return;
    }
    st.exit();
  }, [symbol, timeframe]);

  // A strategy backtest trade picked in its panel: bring this chart to the
  // strategy's symbol on 5m, then open the trade's day in replay with the
  // whole trade revealed and framed. Runs after the effect above, so a
  // session it restarts on a timeframe change is replaced by this one.
  const strategyJump = useStrategyStore((s) => s.jump);
  useEffect(() => {
    if (!active || !strategyJump) return;
    const cs = useChartStore.getState();
    if (symbol !== strategyJump.symbol) {
      cs.setSymbol(strategyJump.symbol);
      return;
    }
    if (timeframe !== "5m") {
      cs.setTimeframe("5m");
      return;
    }
    const t = strategyJump.trade;
    useStrategyStore.getState().clearJump();
    const date = new Date(t.entryTime * 1000).toISOString().slice(0, 10);
    queueMicrotask(() =>
      useReplayStore
        .getState()
        .startSession(date, t.exitTime + 3600, { from: t.episodeStart, to: t.exitTime }),
    );
  }, [active, strategyJump, symbol, timeframe]);

  const greenOrRed = (n: number) =>
    n >= 0 ? "text-tv-green" : "text-tv-red";

  // Helpers for pill rendering
  const isShown = (key: IndicatorKey) =>
    indicators[key] && (key === "volume" || true); // always renderable if enabled
  void isShown;

  // Determine which pane each indicator lives in (based on current layout)
  // Order: RSI > MACD > ADX > Squeeze > VuManChu. Overlaid indicators reuse
  // the target's index instead of taking their own.
  const indicatorPaneIdx: Record<
    "rsi" | "stochrsi" | "macd" | "adx" | "squeeze" | "vumanchu",
    number
  > = (() => {
    const order: Array<"rsi" | "stochrsi" | "macd" | "adx" | "squeeze" | "vumanchu"> = [
      "rsi",
      "stochrsi",
      "macd",
      "adx",
      "squeeze",
      "vumanchu",
    ];
    const out: Record<string, number> = {};
    let idx = 1;
    for (const k of order) {
      const target = indicatorOverlays[k];
      if (target && target !== "own" && indicators[target]) {
        // Shares the target's pane (computed earlier in the loop)
        out[k] = out[target] ?? idx;
      } else {
        out[k] = idx;
        if (indicators[k]) idx++;
      }
    }
    return out as Record<"rsi" | "stochrsi" | "macd" | "adx" | "squeeze" | "vumanchu", number>;
  })();
  indicatorPaneIdxRef.current = indicatorPaneIdx;
  const rsiPaneIdx = indicatorPaneIdx.rsi;
  const stochRsiPaneIdx = indicatorPaneIdx.stochrsi;
  const macdPaneIdx = indicatorPaneIdx.macd;
  const adxPaneIdx = indicatorPaneIdx.adx;
  const squeezePaneIdx = indicatorPaneIdx.squeeze;
  const vumanchuPaneIdx = indicatorPaneIdx.vumanchu;

  // ── Overlay drag state — computed at component scope so pointer drag effect can read it ──
  type PaneEntry = { key: IndicatorKey; paneIdx: number; name: string; value?: string };
  const subPaneEntries: PaneEntry[] = (
    [
      { key: "rsi" as IndicatorKey, paneIdx: rsiPaneIdx, name: `RSI ${config.rsi}`, value: lastValues.rsi !== undefined ? lastValues.rsi.toFixed(2) : undefined },
      {
        key: "stochrsi" as IndicatorKey,
        paneIdx: stochRsiPaneIdx,
        name: `Stoch RSI ${config.stochRsiK}, ${config.stochRsiD}, ${config.stochRsiStochLength}, ${config.stochRsiLength}`,
        value:
          lastValues.stochRsiK !== undefined
            ? `${lastValues.stochRsiK.toFixed(2)} / ${(lastValues.stochRsiD ?? 0).toFixed(2)}`
            : undefined,
      },
      { key: "macd" as IndicatorKey, paneIdx: macdPaneIdx, name: `MACD ${config.macdFast}, ${config.macdSlow}, ${config.macdSignal}`, value: lastValues.macd !== undefined ? `${lastValues.macd.toFixed(2)} / ${(lastValues.macdSignal ?? 0).toFixed(2)}` : undefined },
      { key: "adx" as IndicatorKey, paneIdx: adxPaneIdx, name: `ADX ${config.adx}` },
      { key: "squeeze" as IndicatorKey, paneIdx: squeezePaneIdx, name: "Squeeze Momentum" },
      { key: "vumanchu" as IndicatorKey, paneIdx: vumanchuPaneIdx, name: "VuManChu Cipher B" },
    ] as PaneEntry[]
  ).filter((p) => indicators[p.key]);

  const subPaneActiveKeys = new Set(subPaneEntries.map((p) => p.key));
  const ownedSubPanes = subPaneEntries.filter((p) => {
    const target = indicatorOverlays[p.key];
    if (!target || target === "own") return true;
    if (!subPaneActiveKeys.has(target as IndicatorKey)) return true;
    if (indicatorOverlays[target as IndicatorKey] === p.key) return true;
    return false;
  });
  const ownedSubPaneKeySet = new Set(ownedSubPanes.map((p) => p.key));

  // Main-pane pill row (EMAs, Volume, Key Levels) — ordered by mainPaneOrder,
  // with new/unlisted pills appended at the end in their natural order.
  const mainPaneEntries: { key: string; node: React.ReactNode }[] = [
    ...userEMAs.map((e) => ({
      key: `ema:${e.id}`,
      node: (
        <IndicatorPill
          name={`EMA ${e.period}`}
          color={e.color}
          hidden={e.hidden}
          onToggleHide={() => toggleUserEMAHidden(e.id)}
          onSettings={() => setSettingsTarget({ kind: "ema", id: e.id })}
          onRemove={() => removeUserEMA(e.id)}
        />
      ),
    })),
    ...(indicators.volume
      ? [
          {
            key: "volume",
            node: (
              <IndicatorPill
                name="Vol"
                value={lastValues.volume !== undefined ? formatVolume(lastValues.volume) : undefined}
                color={INDICATOR_COLORS.volume}
                hidden={hidden.volume}
                onToggleHide={() => toggleHidden("volume")}
                onSettings={() => setSettingsTarget("volume")}
                onRemove={() => removeIndicator("volume")}
              />
            ),
          },
        ]
      : []),
    ...(vwapShown
      ? [
          {
            key: "vwap",
            node: (
              <IndicatorPill
                name={`VWAP ${vwapStyle.anchor.toUpperCase()}`}
                color={vwapStyle.color}
                hidden={hidden.vwap}
                onToggleHide={() => toggleHidden("vwap")}
                onSettings={() => setSettingsTarget("vwap")}
                onRemove={() => removeIndicator("vwap")}
              />
            ),
          },
        ]
      : []),
    ...(indicators.vrvp
      ? [
          {
            key: "vrvp",
            node: (
              <IndicatorPill
                name={`VRVP ${vrvpStyle.rows} ${vrvpStyle.valueAreaPct}`}
                color={vrvpStyle.upColor || chartColors.borderUp}
                hidden={hidden.vrvp}
                onToggleHide={() => toggleHidden("vrvp")}
                onSettings={() => setSettingsTarget("vrvp")}
                onRemove={() => removeIndicator("vrvp")}
              />
            ),
          },
        ]
      : []),
    ...(indicators.walls
      ? [
          {
            key: "walls",
            node: (
              <IndicatorPill
                name={`Walls ${config.wallsMinQty}`}
                value={!wallsBook ? "BTC only" : wallsStatus === "live" ? undefined : wallsStatus === "down" ? "no feed" : "connecting…"}
                color="#28eb82"
                hidden={hidden.walls}
                onToggleHide={() => toggleHidden("walls")}
                onSettings={() => setSettingsTarget("walls")}
                onRemove={() => removeIndicator("walls")}
              />
            ),
          },
        ]
      : []),
    ...(indicators.keylevels
      ? [
          {
            key: "keylevels",
            node: (
              <IndicatorPill
                name="Key Levels"
                color={INDICATOR_COLORS.keylevels}
                hidden={hidden.keylevels}
                onToggleHide={() => toggleHidden("keylevels")}
                onSettings={() => setSettingsTarget("keylevels")}
                onRemove={() => removeIndicator("keylevels")}
              />
            ),
          },
        ]
      : []),
  ].sort((a, b) => {
    const ia = mainPaneOrder.indexOf(a.key);
    const ib = mainPaneOrder.indexOf(b.key);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  // Pointer-based drag — more reliable than HTML5 DnD which breaks on React re-renders
  useEffect(() => {
    if (!dragKey) return;
    function onPointerUp(e: PointerEvent) {
      const dk = pointerDragRef.current?.key;
      if (!dk) { setDragKey(null); return; }
      const containerRect = containerRef.current?.getBoundingClientRect();
      if (containerRect) {
        const relY = e.clientY - containerRect.top;
        for (const p of ownedSubPanes) {
          const offset = paneOffsets[p.paneIdx];
          if (!offset) continue;
          if (relY >= offset.top && relY <= offset.top + offset.height) {
            if (dk !== p.key) {
              if (indicatorOverlays[p.key] === dk) setIndicatorOverlay(p.key, "own");
              setIndicatorOverlay(dk, p.key);
            } else if (indicatorOverlays[dk] && indicatorOverlays[dk] !== "own") {
              setIndicatorOverlay(dk, "own");
            }
            break;
          }
        }
      }
      pointerDragRef.current = null;
      setDragKey(null);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        pointerDragRef.current = null;
        setDragKey(null);
        setMeasure(INITIAL_MEASURE);
      }
    }
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragKey]);

  // Capture-phase mousedown: handles shift+click for measure regardless of SVG overlay
  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    function onShiftCapture(e: MouseEvent) {
      const isPlacing = measureRef.current.phase === "placing";
      if (!e.shiftKey && !isPlacing) return;
      // Don't hijack shift+click while a drawing tool is active — there Shift
      // means "constrain the line to horizontal/vertical", handled by the chart
      // click handler. The quick-measure shortcut only applies from the cursor.
      if (!isPlacing && toolRef.current !== "cursor") return;
      if (!containerRef.current || !chartRef.current || !candleSeriesRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const rawPrice = candleSeriesRef.current.coordinateToPrice(y);
      if (rawPrice === null || !isFinite(rawPrice as number)) return;
      const price = rawPrice as number;
      const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
      const time = xToTime(chartRef.current, x, candlesRef.current, intervalSec);
      if (time === null) return;
      if (isPlacing) {
        setMeasure({ phase: "done", a: measureRef.current.a, b: { time, price } });
      } else {
        setMeasure({ phase: "placing", a: { time, price }, b: { time, price } });
      }
      e.stopPropagation();
    }
    outer.addEventListener("mousedown", onShiftCapture, { capture: true });
    return () => outer.removeEventListener("mousedown", onShiftCapture, { capture: true });
  }, []);

  // OHLC/Vol legend + native crosshair fallback: chart.subscribeCrosshairMove
  // (and the crosshair lines it drives) only fire for mousemoves whose real
  // DOM target lands on the chart's own canvas, but drawing overlays are a
  // sibling that paints on top and becomes the actual target whenever the
  // cursor is over one (e.g. inside a Long/Rectangle/Fib box) — so hovering a
  // candle "under" a drawing would otherwise show neither the legend nor the
  // dotted crosshair. This computes/positions both independently, deferring
  // to the native path (skipping) whenever the canvas itself got the event.
  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    function onHoverCapture(e: MouseEvent) {
      if (!containerRef.current || !chartRef.current || !candleSeriesRef.current) return;
      if (containerRef.current.contains(e.target as Node)) return; // native path handles it
      // The A/L scale buttons: a crosshair here put its price label over them.
      if ((e.target as Element | null)?.closest?.("[data-no-crosshair]")) {
        chartRef.current.clearCrosshairPosition();
        return;
      }
      const rect = containerRef.current.getBoundingClientRect();
      if (
        e.clientX < rect.left || e.clientX > rect.right ||
        e.clientY < rect.top || e.clientY > rect.bottom
      ) {
        return;
      }
      const y = e.clientY - rect.top;
      const rawPrice = candleSeriesRef.current.coordinateToPrice(y);
      if (rawPrice === null) return;
      const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
      const x = e.clientX - rect.left;
      const time = xToTime(chartRef.current, x, candlesRef.current, intervalSec);
      const candles = candlesRef.current;
      if (time === null || candles.length === 0) return;
      const candle = candles.reduce((best, c) =>
        Math.abs(c.time - time) < Math.abs(best.time - time) ? c : best,
      );
      setHover({
        o: candle.open,
        h: candle.high,
        l: candle.low,
        c: candle.close,
        v: candle.volume,
        time: candle.time,
        pct: candle.open === 0 ? 0 : ((candle.close - candle.open) / candle.open) * 100,
      });
      // Draws the dotted guide lines + axis labels via the library's own
      // public API, since we can't dispatch a real DOM event onto its canvas.
      // Uses the exact extrapolated cursor time (not the snapped `candle`
      // used for the legend above) — CrosshairMode.Normal follows the cursor
      // exactly rather than snapping to bars, and snapping here pinned the
      // crosshair to the last candle whenever the cursor was past it (e.g.
      // over a drawing that extends into the right-offset margin).
      chartRef.current.setCrosshairPosition(
        rawPrice as number,
        time as UTCTimestamp,
        candleSeriesRef.current,
      );
    }
    function onLeave() {
      setHover(null);
      chartRef.current?.clearCrosshairPosition();
    }
    outer.addEventListener("mousemove", onHoverCapture, { capture: true });
    outer.addEventListener("mouseleave", onLeave);
    return () => {
      outer.removeEventListener("mousemove", onHoverCapture, { capture: true });
      outer.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  /*
   * The puck belongs to the finger, so it goes when the finger does —
   * wherever that happens. A drawing drag takes pointer capture on the SVG
   * overlay, so the chart container never hears that gesture's `pointerup`;
   * listening on the window is the only place that sees every ending,
   * including a cancel from a second finger or an incoming call.
   */
  useEffect(() => {
    const end = () => hidePuckRef.current?.();
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  // Pressing/releasing Shift snaps the placement preview to horizontal/vertical
  // instantly (no mouse move needed), matching TradingView.
  useEffect(() => {
    function onShiftToggle(e: KeyboardEvent) {
      if (e.key !== "Shift") return;
      shiftHeldRef.current = e.shiftKey; // keydown → true, keyup → false
      const first = firstPointRef.current;
      const last = lastCursorRef.current;
      if (
        !first ||
        !last ||
        !AXIS_CONSTRAIN_TOOLS.has(toolRef.current) ||
        !chartRef.current ||
        !candleSeriesRef.current
      ) {
        return;
      }
      const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
      const pc = e.shiftKey
        ? constrainToAxis(chartRef.current, candleSeriesRef.current, candlesRef.current, intervalSec, first, last)
        : last;
      setPreviewState((prev) => (prev ? { ...prev, cursor: pc } : prev));
    }
    window.addEventListener("keydown", onShiftToggle);
    window.addEventListener("keyup", onShiftToggle);
    return () => {
      window.removeEventListener("keydown", onShiftToggle);
      window.removeEventListener("keyup", onShiftToggle);
    };
  }, []);

  let measureRender: React.ReactNode = null;
  if (
    measure.a &&
    measure.b &&
    chartRef.current &&
    candleSeriesRef.current
  ) {
    const intervalSec = timeframeToSeconds(useChartStore.getState().timeframe);
    const aX = timeToX(chartRef.current, measure.a.time, candlesRef.current, intervalSec);
    const bX = timeToX(chartRef.current, measure.b.time, candlesRef.current, intervalSec);
    const aY = candleSeriesRef.current.priceToCoordinate(measure.a.price);
    const bY = candleSeriesRef.current.priceToCoordinate(measure.b.price);

    if (aX !== null && bX !== null && aY !== null && bY !== null) {
      const priceDiff = measure.b.price - measure.a.price;
      const pctChange =
        measure.a.price === 0 ? 0 : (priceDiff / measure.a.price) * 100;
      const isUp = priceDiff >= 0;
      const start = Math.min(measure.a.time, measure.b.time);
      const end = Math.max(measure.a.time, measure.b.time);
      const inRange = candlesRef.current.filter(
        (c) => c.time >= start && c.time <= end,
      );
      const bars = inRange.length;
      const volume = inRange.reduce((s, c) => s + c.volume, 0);
      const dur = durationLabel(measure.a.time, measure.b.time);

      measureRender = (
        <MeasureOverlay
          aX={aX}
          aY={aY}
          bX={bX}
          bY={bY}
          priceDiff={priceDiff}
          pctChange={pctChange}
          bars={bars}
          volume={volume}
          durationText={dur}
          isUp={isUp}
          isPreview={measure.phase === "placing"}
        />
      );
    }
  }
  void renderTick;
  // The legend's room: the plot, not the axis beside it (see the legend).
  const legendPlotW = chartRef.current?.timeScale().width() ?? 0;
  const legendMaxW = legendPlotW > 48 ? legendPlotW - 24 : 0;

  return (
    <div ref={outerRef} className="relative h-full w-full">
      {/* In desktop replay the toolbar gets a strip of its own under the
          chart: floating over the chart it covered the time axis. */}
      <div
        ref={containerRef}
        className="w-full"
        style={{ height: replayActive && !isMobile ? `calc(100% - ${REPLAY_STRIP_PX}px)` : "100%" }}
      />
      {/* The touch cursor puck. Hidden until a finger moves it (see
          `movePuck`), centred on the touch point by the -50% translate, and
          inert so it never takes a gesture of its own. */}
      <div
        ref={puckRef}
        aria-hidden
        className="pointer-events-none absolute left-0 top-0 z-30 -ml-[11px] -mt-[11px] h-[22px] w-[22px] rounded-full border-2 border-white bg-white/50 opacity-0 shadow-[0_1px_4px_rgba(0,0,0,0.55)]"
      />
      <DrawingsLayer
        symbol={symbol}
        chart={chartRef.current}
        candleSeries={candleSeriesRef.current}
        container={containerRef.current}
        width={containerSize.width}
        height={containerSize.height}
        mainPaneHeight={paneOffsets[0]?.height ?? containerSize.height}
        chartAreaWidth={chartRef.current ? chartRef.current.timeScale().width() : containerSize.width}
        renderTick={renderTick}
      />
      {replayActive && active && (
        <BacktestOverlay
          chart={chartRef.current}
          series={candleSeriesRef.current}
          container={containerRef.current}
          plotWidth={chartRef.current ? chartRef.current.timeScale().width() : containerSize.width}
          paneHeight={paneOffsets[0]?.height ?? containerSize.height}
          renderTick={renderTick}
          symbol={symbol}
          timeframe={timeframe}
        />
      )}
      {active && (
        <StrategyTradeOverlay
          chart={chartRef.current}
          series={candleSeriesRef.current}
          plotWidth={chartRef.current ? chartRef.current.timeScale().width() : containerSize.width}
          paneHeight={paneOffsets[0]?.height ?? containerSize.height}
          renderTick={renderTick}
          symbol={symbol}
          timeframe={timeframe}
          mobile={isMobile}
        />
      )}
      <OrderLinesLayer
        chart={chartRef.current}
        candleSeries={candleSeriesRef.current}
        container={containerRef.current}
        width={containerSize.width}
        mainPaneHeight={paneOffsets[0]?.height ?? containerSize.height}
        renderTick={renderTick}
        livePrice={active ? (lastPrice?.value ?? null) : null}
      />

      {indicators.vrvp && (
        <VolumeProfileOverlay
          chart={chartRef.current}
          series={candleSeriesRef.current}
          candlesRef={candlesRef}
          style={vrvpStyle}
          upFallback={chartColors.borderUp}
          downFallback={chartColors.borderDown}
          hidden={hidden.vrvp}
        />
      )}

      {indicators.walls && wallsBook && (
        <OrderWallsOverlay
          series={candleSeriesRef.current}
          candlesRef={candlesRef}
          bookSymbol={wallsBook}
          tfSec={timeframeToSeconds(timeframe)}
          minAgeSec={config.wallsMinAge}
          coinbase={config.wallsCoinbase}
          options={wallsOptions}
          onStatus={setWallsStatus}
        />
      )}

      {indicators.keylevels && !hidden.keylevels && (
        <KeyLevelsOverlay
          chart={chartRef.current}
          candleSeries={candleSeriesRef.current}
          levels={computeKeyLevels(candlesRef.current, keyLevelsCfg, keyLevelSources, timeframeToSeconds(timeframe))}
          chartAreaWidth={chartRef.current ? chartRef.current.timeScale().width() : containerSize.width}
          chartHeight={containerSize.height}
          mainPaneHeight={paneOffsets[0]?.height ?? containerSize.height}
          textSize={keyLevelsCfg.textSize}
          lineWidth={keyLevelsCfg.lineWidth}
          rightMargin={keyLevelsCfg.distance}
        />
      )}

      {indicators.squeeze && !subPanesHidden && paneOffsets[squeezePaneIdx] && paneOffsets[squeezePaneIdx].height > 0 && (
        <SqueezeOverlay
          chart={chartRef.current}
          squeezeSeries={squeezeHistRef.current}
          width={containerSize.width}
          height={containerSize.height}
          paneTop={paneOffsets[squeezePaneIdx].top}
          paneHeight={paneOffsets[squeezePaneIdx].height}
          pts={squeezePts}
          visible={squeezeStyle.showMomentum && !hidden.squeeze}
          colorMap={{
            lime: squeezeStyle.momentumIncPos,
            green: squeezeStyle.momentumDecPos,
            red: squeezeStyle.momentumDecNeg,
            maroon: squeezeStyle.momentumIncNeg,
          }}
          chartAreaWidth={chartRef.current ? chartRef.current.timeScale().width() : containerSize.width}
          screenBlend={
            indicators.adx &&
            (indicatorOverlays.adx === "squeeze" || indicatorOverlays.squeeze === "adx") &&
            (() => {
              const hostKey: IndicatorKey =
                indicatorOverlays.squeeze === "adx" ? "adx" : "squeeze";
              const zOrder = paneZOrder[hostKey];
              return (
                !zOrder ||
                !zOrder.includes("adx") ||
                !zOrder.includes("squeeze") ||
                zOrder.indexOf("adx") > zOrder.indexOf("squeeze")
              );
            })()
          }
        />
      )}
      {previewState && (
        <PlacementPreview
          tool={tool}
          first={previewState.first}
          extra={previewState.extra}
          cursor={previewState.cursor}
          chart={chartRef.current}
          candleSeries={candleSeriesRef.current}
          candles={candlesRef.current}
          intervalSec={timeframeToSeconds(timeframe)}
          width={containerSize.width}
          height={containerSize.height}
        />
      )}
      {/*
        `magnetTarget` is only ever set while the magnet is engaged, so it is
        the whole condition on desktop. It used to be gated on `ctrlHeld` as
        well, which meant the one group of users who turn the magnet *on* and
        leave it on never saw where it was about to snap.

        On touch it is not drawn at all. There the crosshair itself already
        sits on the snapped point (`placeCrosshair`), which is what
        TradingView's mobile app does — the dashed lines move to where the
        drawing will go — so a second marker beside it says nothing new and,
        being two separate paths to the same answer, could disagree with the
        line that eventually lands. The mouse keeps it, because there the
        crosshair follows the pointer rather than the snap.
      */}
      {magnetTarget && !isMobile && (
        <MagnetIndicator
          target={magnetTarget}
          chart={chartRef.current}
          candleSeries={candleSeriesRef.current}
          candles={candlesRef.current}
          intervalSec={timeframeToSeconds(timeframe)}
          width={containerSize.width}
          height={containerSize.height}
        />
      )}
      {measureRender}

      {/*
        Mounted whenever there is a live price, not only when the countdown is
        on. The plate is what stands in for lightweight-charts' own last-value
        label, and it is the only one of the two that can step aside for the
        crosshair's label — the library draws both of those itself, one over
        the other, with no API to move either. Turning the countdown off in
        chart settings now drops the countdown line and keeps the plate.
      */}
      {/* High/Low tags beside the plate (see the High/Low effect). Moved
          imperatively from that effect's frame loop, never by a render. */}
      {(["hi", "lo"] as const).map((k) => (
        <div
          key={k}
          ref={k === "hi" ? hiTagRef : loTagRef}
          data-testid={k === "hi" ? "high-tag" : "low-tag"}
          className="pointer-events-none absolute z-10 items-center justify-center rounded-sm tabular-nums leading-none"
          style={{ display: "none", height: TAG_H, fontSize: 12, backgroundColor: "#2a3550", color: "#d1d4dc" }}
        />
      ))}
      {!replayActive && (
        <BarCountdown
          chart={chartRef.current}
          candleSeries={candleSeriesRef.current}
          timeframe={timeframe}
          lastPrice={lastPrice?.value ?? null}
          lastPct={lastPrice?.pct ?? null}
          containerWidth={containerSize.width}
          mainPaneHeight={paneOffsets[0]?.height ?? containerSize.height}
          renderTick={renderTick}
          showCountdown={showBarCountdown}
        />
      )}

      {/*
        "Back to now": appears once the newest bar has been scrolled off the
        right edge, and animates back to the live edge, keeping the zoom. It
        sits in the bottom-right corner of the price pane, against the price
        axis and above the time axis, where TradingView puts the same button.
      */}
      {awayFromLive && !replayActive && chartRef.current && (
        <button
          type="button"
          aria-label="Scroll to the most recent bar"
          title="Scroll to the most recent bar"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            scrollToLive();
          }}
          className="pointer-events-auto absolute z-20 flex items-center justify-center rounded-full border border-tv-border bg-tv-panel/95 text-tv-text shadow-md hover:bg-tv-panel-hover active:bg-tv-panel-hover"
          style={{
            width: isMobile ? 36 : 28,
            height: isMobile ? 36 : 28,
            left: chartRef.current.timeScale().width() - (isMobile ? 36 : 28) - 8,
            top: (paneOffsets[0]?.height ?? containerSize.height) - (isMobile ? 36 : 28) - 8,
          }}
        >
          <ChevronsRight className={isMobile ? "h-5 w-5" : "h-4 w-4"} />
        </button>
      )}

      {/*
        Touch-only "+" on the price axis — the way in to everything a
        right-click at a price offers on desktop, which a phone has no gesture
        for. It owns its own crosshair subscription so that following the
        finger costs a style write rather than a re-render of this component.
      */}
      {isMobile && !replayActive && (
        <AxisPlusButton
          chart={chartRef.current}
          candleSeries={candleSeriesRef.current}
          containerWidth={containerSize.width}
          mainPaneHeight={paneOffsets[0]?.height ?? containerSize.height}
          gestureAt={() => canvasGestureAtRef.current}
          onPick={(price) => setQuickActionsPrice(price)}
        />
      )}
      {quickActionsPrice !== null && (
        <ChartQuickActionsSheet
          price={quickActionsPrice}
          time={candlesRef.current[candlesRef.current.length - 1]?.time ?? null}
          onClose={() => setQuickActionsPrice(null)}
        />
      )}

      {/* Horizontal drawings write their price on the scale, not over the
          candles. */}
      <DrawingAxisLabels candleSeries={candleSeriesRef.current} symbol={symbol} />

      {/* Standalone price alerts, drawn the moment one is created. */}
      <AlertPriceLines
        chart={chartRef.current}
        candleSeries={candleSeriesRef.current}
        symbol={symbol}
        color="#ffb74d"
      />

      <FloatingContextToolbar
        containerSize={containerSize}
        onOpenSettings={() => {
          const id = useDrawingsStore.getState().selectedId;
          if (id) useDrawingsStore.getState().setEditing(id);
        }}
      />

      <PaneScaleButtons
        paneOffsets={paneOffsets}
        indicators={indicators}
        indicatorPaneIdx={indicatorPaneIdx}
        logScale={logScale}
        indicatorLogScale={indicatorLogScale}
        autoScaleOn={autoScaleOn}
        setAutoScaleOn={setAutoScaleOn}
        getChart={() => chartRef.current}
        seriesFor={(key) =>
          ({
            main: candleSeriesRef.current,
            rsi: rsiRef.current,
            stochrsi: stochRsiKRef.current,
            macd: macdRef.current,
            adx: adxRef.current,
            squeeze: squeezeHistRef.current,
            vumanchu: vmcWt2Ref.current,
          } as Record<string, ISeriesApi<SeriesType> | null>)[key]
        }
      />

      {/* Top-left of main pane: symbol info + OHLC + Volume pill + EMA pills */}
      <div
        style={{ top: (paneOffsets[0]?.top ?? 0) + 12, left: 12 }}
        className="pointer-events-none absolute z-10 flex flex-col gap-1 text-xs tabular-nums"
      >
        {/* Row 1: symbol · timeframe · Binance + live price inline; OHLC on hover */}
        <div
          // Never past the plot into the price axis. A fixed share of the
          // viewport (it was 88vw) ignores how wide the axis is, and a symbol
          // whose labels need four decimals gets a wide one: the change
          // figure ran over the axis labels. 12px of inset each side.
          style={legendMaxW ? { maxWidth: legendMaxW } : undefined}
          className={
            // On a phone the whole line — symbol, timeframe, venue, then four
            // OHLC figures and a volume — is far wider than the screen, and
            // `nowrap` + `overflow-hidden` silently cut it off mid-number.
            // Wrapping is better than truncating a price.
            isMobile
              ? "flex flex-wrap items-center gap-x-2 text-[12px]"
              : "flex flex-nowrap items-center gap-x-2 overflow-hidden whitespace-nowrap text-[12px]"
          }
        >
          <span className="font-semibold text-tv-text">{symbol}</span>
          {/* While a candle is being read, the timeframe and venue are the
              least useful things on the line; on a phone they give way. */}
          {!(isMobile && hover) && (
            <>
          <span className="text-tv-text-muted">·</span>
          <span className="font-semibold text-tv-text-muted">{timeframeLabel(timeframe)}</span>
          <span className="text-tv-text-muted">·</span>
          <span className="font-semibold text-tv-text-muted">
            {(() => {
              const k = resolveSource(symbol).kind;
              if (k === "fred") return "FRED";
              if (k === "coingecko") return "CoinGecko";
              if (k === "yahoo") return "Yahoo";
              if (k === "synthetic") return "Synthetic";
              if (k === "bybit") return "Bybit";
              if (k === "bitget") return "Bitget";
              return "Binance";
            })()}
          </span>
            </>
          )}
          {/* Feed indicator: tells a live chart from a frozen one. The only
              place it is shown (desktop had a bottom status bar for it, removed
              to give the chart that height). */}
          {(feed.streaming || !isMobile) && (
            <span
              title={
                !feed.streaming
                  ? "Delayed"
                  : feed.stale
                    ? "No ticks"
                    : feed.status === "live"
                      ? "Live"
                      : feed.status === "connecting"
                        ? "Reconnecting"
                        : "Offline"
              }
              data-testid="feed-status"
              className={cn(
                "h-1.5 w-1.5 shrink-0 rounded-full",
                !feed.streaming
                  ? "bg-tv-text-dim"
                  : feed.stale
                  ? "bg-tv-yellow"
                  : feed.status === "live"
                    ? "animate-pulse bg-tv-green"
                    : feed.status === "connecting"
                      ? "animate-pulse bg-tv-yellow"
                      : "bg-tv-red",
              )}
            />
          )}
          {!hover && lastPrice && (
            <>
              <span className={`font-semibold tabular-nums ${greenOrRed(lastPrice.pct)}`}>
                {formatPrice(lastPrice.value)}
              </span>
              <span className={`text-[10px] ${greenOrRed(lastPrice.pct)}`}>
                {lastPrice.pct >= 0 ? "+" : ""}{lastPrice.pct.toFixed(2)}%
              </span>
            </>
          )}
          {!hover && !lastPrice && (
            <span className="text-[10px] text-tv-text-muted">Loading…</span>
          )}
          {hover && (
            <div className={isMobile
              ? "flex flex-wrap items-center gap-x-1.5 text-[10px]"
              : "flex items-center gap-x-2 text-[11px]"}>
              <span className="text-tv-text-muted">
                O <span className={greenOrRed(hover.c - hover.o)}>{formatPrice(hover.o)}</span>
              </span>
              <span className="text-tv-text-muted">
                H <span className={greenOrRed(hover.c - hover.o)}>{formatPrice(hover.h)}</span>
              </span>
              <span className="text-tv-text-muted">
                L <span className={greenOrRed(hover.c - hover.o)}>{formatPrice(hover.l)}</span>
              </span>
              <span className="text-tv-text-muted">
                C <span className={greenOrRed(hover.c - hover.o)}>{formatPrice(hover.c)}</span>
              </span>
              <span className={greenOrRed(hover.pct)}>
                {hover.pct >= 0 ? "+" : ""}{hover.pct.toFixed(2)}%
              </span>
              {/* Volume is already on its own pill; on a phone that repeat
                  is what pushes OHLC onto a second line. */}
              {!isMobile && (
                <span className="text-tv-text-muted">
                  Vol <span className="text-tv-text">{formatVolume(hover.v)}</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Row 2: quick-trade buttons (only when exchange is connected) */}
        <BuySellOverlay />

        {/* Indicator pills for the main pane (collapsible) */}
        <div
          className={
            // Wrap into rows on a phone instead of one chip per line: three
            // compact chips fit across a 400px plot, and stacking them pushed
            // the legend a third of the way down the candles.
            isMobile
              ? "mt-1 flex max-w-[82%] flex-row flex-wrap items-start gap-1"
              : "mt-1 flex flex-col items-start gap-1"
          }
        >
          {!pillsCollapsed && (
            <>
              {mainPaneEntries.map((entry, i) => (
                <div key={entry.key} className="pointer-events-auto flex items-center gap-0.5">
                  {/* Reordering by 10px arrows is not a touch affordance; on a
                      phone the order is managed from the indicators sheet. */}
                  {!isMobile && mainPaneEntries.length > 1 && (
                    <div className="flex flex-col">
                      <button
                        title="Move up"
                        disabled={i === 0}
                        onClick={() => {
                          const order = mainPaneEntries.map((e) => e.key);
                          [order[i - 1], order[i]] = [order[i], order[i - 1]];
                          setMainPaneOrder(order);
                        }}
                        className={`flex h-2.5 w-3.5 items-center justify-center rounded text-[8px] leading-none ${i === 0 ? "cursor-default text-tv-text-dim/30" : "text-tv-text-dim hover:bg-tv-panel-hover hover:text-tv-text"}`}
                      >
                        ▲
                      </button>
                      <button
                        title="Move down"
                        disabled={i === mainPaneEntries.length - 1}
                        onClick={() => {
                          const order = mainPaneEntries.map((e) => e.key);
                          [order[i], order[i + 1]] = [order[i + 1], order[i]];
                          setMainPaneOrder(order);
                        }}
                        className={`flex h-2.5 w-3.5 items-center justify-center rounded text-[8px] leading-none ${i === mainPaneEntries.length - 1 ? "cursor-default text-tv-text-dim/30" : "text-tv-text-dim hover:bg-tv-panel-hover hover:text-tv-text"}`}
                      >
                        ▼
                      </button>
                    </div>
                  )}
                  {entry.node}
                </div>
              ))}
            </>
          )}
          {(userEMAs.length > 0 || indicators.volume || indicators.keylevels || indicators.vrvp || indicators.walls || ownedSubPanes.length > 0) && (
            <button
              onClick={() =>
                useChartStore.getState().setPillsCollapsed(!pillsCollapsed)
              }
              title={pillsCollapsed ? "Show indicators" : "Hide indicators"}
              aria-label={pillsCollapsed ? "Show indicators" : "Hide indicators"}
              className="pointer-events-auto flex h-5 w-5 [@media(hover:none)]:h-7 [@media(hover:none)]:w-7 items-center justify-center rounded bg-tv-panel/95 text-tv-text-muted ring-1 ring-tv-border hover:bg-tv-panel-hover hover:text-tv-text"
            >
              <ChevronUp
                className={`h-3.5 w-3.5 transition-transform ${
                  pillsCollapsed ? "rotate-180" : ""
                }`}
              />
            </button>
          )}
        </div>
      </div>

      {/* ── Sub-pane indicator pills with drag-to-overlay ─────────────────── */}
      {/* Drop zones — always in the DOM. Visible/active only while dragging.
          Skipped entirely while collapsed: a hidden pane is still ~2px tall,
          so its zone would sit as an invisible sliver over the price pane and
          swallow drops meant for the chart. */}
      {!subPanesHidden && ownedSubPanes.map((p) => {
        const offset = paneOffsets[p.paneIdx];
        if (!offset) return null;
        const isSource = !!dragKey && (dragKey === p.key || indicatorOverlays[dragKey] === p.key);
        const active = dragKey !== null;
        return (
          <div
            key={`drop-${p.key}`}
            style={{ top: offset.top, height: offset.height, left: 0, right: 0 }}
            className={`absolute z-20 border-2 transition-all duration-150 ${
              active
                ? isSource
                  ? "border-yellow-400/60 bg-yellow-400/5"
                  : "border-blue-400/60 bg-blue-400/10"
                : "pointer-events-none border-transparent bg-transparent"
            }`}
          >
            {active && (
              <span className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded bg-black/60 px-2 py-0.5 text-xs text-white/70">
                {isSource ? "Release to detach" : `Drop to overlay on ${p.name}`}
              </span>
            )}
          </div>
        );
      })}

      {/* Pills for each owned pane. Collapsed sub-panes are ~2px tall, so
          their pills would otherwise pile up as orphaned labels floating over
          the price pane instead of disappearing with the pane they name. */}
      {!pillsCollapsed && !subPanesHidden && ownedSubPanes.map((p) => {
        const offset = paneOffsets[p.paneIdx];
        if (!offset) return null;
        const guests = subPaneEntries.filter(
          (e) => indicatorOverlays[e.key] === p.key && !ownedSubPaneKeySet.has(e.key),
        );
        const allPaneEntries = [p, ...guests];
        const allPaneKeys = allPaneEntries.map((e) => e.key);
        const hasMultiple = allPaneKeys.length > 1;
        const savedOrder = paneZOrder[p.key];
        const effectiveZOrder =
          savedOrder && allPaneKeys.every((k) => savedOrder.includes(k))
            ? savedOrder
            : allPaneKeys; // default: host first, guests on top
        return (
          <div
            key={p.key}
            style={{ top: offset.top + 6, left: 12 }}
            className="pointer-events-none absolute z-10 flex flex-col items-start gap-1"
          >
            {allPaneEntries.map((entry) => {
              const isGuest = indicatorOverlays[entry.key] && indicatorOverlays[entry.key] !== "own";
              const posInOrder = effectiveZOrder.indexOf(entry.key);
              const isOnTop = posInOrder === effectiveZOrder.length - 1;
              const isOnBottom = posInOrder === 0;
              return (
                <div key={entry.key} className="pointer-events-auto flex items-center gap-0.5">
                  {/* Drag handle — uses pointer events (not HTML5 DnD) for reliability */}
                  <div
                    className={`cursor-grab select-none px-0.5 text-xs hover:text-white/60 active:cursor-grabbing ${dragKey === entry.key ? "text-white/80" : "text-white/30"}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      pointerDragRef.current = { key: entry.key };
                      setDragKey(entry.key);
                    }}
                  >
                    ⠿
                  </div>
                  {isGuest && (
                    <button
                      title="Detach to own pane"
                      className="flex h-5 w-5 items-center justify-center rounded text-[10px] text-white/40 hover:bg-white/10 hover:text-white/80"
                      onClick={() => setIndicatorOverlay(entry.key, "own")}
                    >
                      ⊞
                    </button>
                  )}
                  {/* Visual order buttons — only when pane has multiple indicators */}
                  {hasMultiple && (
                    <div className="flex flex-col">
                      <button
                        title="Bring to front"
                        disabled={isOnTop}
                        onClick={() => {
                          const newOrder = [...effectiveZOrder.filter((k) => k !== entry.key), entry.key];
                          setPaneZOrder(p.key, newOrder);
                        }}
                        className={`flex h-2.5 w-3.5 items-center justify-center rounded text-[8px] leading-none ${isOnTop ? "cursor-default text-white/15" : "text-white/40 hover:bg-white/10 hover:text-white/80"}`}
                      >
                        ▲
                      </button>
                      <button
                        title="Send to back"
                        disabled={isOnBottom}
                        onClick={() => {
                          const newOrder = [entry.key, ...effectiveZOrder.filter((k) => k !== entry.key)];
                          setPaneZOrder(p.key, newOrder);
                        }}
                        className={`flex h-2.5 w-3.5 items-center justify-center rounded text-[8px] leading-none ${isOnBottom ? "cursor-default text-white/15" : "text-white/40 hover:bg-white/10 hover:text-white/80"}`}
                      >
                        ▼
                      </button>
                    </div>
                  )}
                  <IndicatorPill
                    name={entry.name}
                    value={entry.value}
                    color={INDICATOR_COLORS[entry.key]}
                    hidden={hidden[entry.key]}
                    onToggleHide={() => toggleHidden(entry.key)}
                    onSettings={() => setSettingsTarget(entry.key)}
                    onRemove={() => removeIndicator(entry.key)}
                  />
                </div>
              );
            })}
          </div>
        );
      })}

      {/* Bar-replay transport controls (only rendered once active — the entry
          trigger lives in the Header, next to Alert) */}
      {/* On a phone both live in a strip under the chart (ChartScreen), where
          they cover neither the sub-panes nor the time axis. */}
      {!isMobile && replayActive && (
        <div
          className="absolute inset-x-0 bottom-0 z-30 flex items-center justify-center border-t border-tv-border bg-tv-bg"
          style={{ height: REPLAY_STRIP_PX }}
        >
          <ReplayToolbar />
        </div>
      )}
      {replayActive && active && !isMobile && (
        <div className="pointer-events-none absolute left-3 top-12 z-30">
          <BacktestPanel symbol={symbol} timeframe={timeframe} />
        </div>
      )}

      {/* Chart right-click context menu */}
      {chartContextMenu && (
        <>
          {/* Backdrop to close on outside click */}
          <div
            className="absolute inset-0 z-40"
            onMouseDown={() => setChartContextMenu(null)}
          />
          <div
            style={{
              top: Math.max(
                8,
                Math.min(
                  chartContextMenu.y,
                  containerSize.height - (chartContextMenu.region === "scale" ? 260 : 300),
                ),
              ),
              left: Math.max(8, Math.min(chartContextMenu.x, containerSize.width - 232)),
            }}
            className="absolute z-50 min-w-56 overflow-hidden rounded border border-tv-border bg-tv-panel py-1 shadow-2xl"
          >
            {chartContextMenu.region === "chart" && (
              <>
                <button
                  onMouseDown={() => {
                    openAlertDialog(chartContextMenu.price);
                    setChartContextMenu(null);
                  }}
                  className={MENU_ITEM_CLS}
                >
                  <Bell className="h-3.5 w-3.5 shrink-0 text-tv-yellow" />
                  <span>
                    Add alert on{" "}
                    <span className="font-medium">{symbol}</span> at{" "}
                    <span className="font-medium">{formatPrice(chartContextMenu.price)}</span>
                  </span>
                </button>
                <div className="my-1 h-px bg-tv-border" />
              </>
            )}

            <button
              onMouseDown={() => {
                snapSmoothAutoscale(chartRef.current);
                if (chartContextMenu.region === "scale") {
                  // Price-scale-only auto-fit — rescales the Y axis to the
                  // currently visible candles without touching pan/zoom.
                  candleSeriesRef.current?.priceScale().applyOptions({ autoScale: true });
                } else {
                  chartRef.current?.timeScale().fitContent();
                  candleSeriesRef.current?.priceScale().applyOptions({ autoScale: true });
                }
                setChartContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              <Maximize2 className="h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
              <span>{chartContextMenu.region === "scale" ? "Auto (fit data)" : "Fit chart to data"}</span>
            </button>
            <button
              onMouseDown={() => {
                useChartStore.getState().setLogScale(!logScale);
                setChartContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[10px] font-bold text-tv-text-muted">
                L
              </span>
              <span>{logScale ? "Logarithmic scale: on" : "Logarithmic scale: off"}</span>
            </button>

            {chartContextMenu.region === "scale" && (
              <>
                <button
                  onMouseDown={() => {
                    useChartStore
                      .getState()
                      .setMainPriceScaleMode(
                        mainPriceScaleMode === "percentage" ? "normal" : "percentage",
                      );
                    setChartContextMenu(null);
                  }}
                  className={MENU_ITEM_CLS}
                >
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[10px] font-bold text-tv-text-muted">
                    %
                  </span>
                  <span>{mainPriceScaleMode === "percentage" ? "Switch to regular scale" : "Percentage scale"}</span>
                </button>
                <button
                  onMouseDown={() => {
                    useChartStore
                      .getState()
                      .setMainPriceScaleMode(
                        mainPriceScaleMode === "indexed100" ? "normal" : "indexed100",
                      );
                    setChartContextMenu(null);
                  }}
                  className={MENU_ITEM_CLS}
                >
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[9px] font-bold text-tv-text-muted">
                    100
                  </span>
                  <span>{mainPriceScaleMode === "indexed100" ? "Switch to regular scale" : "Indexed to 100"}</span>
                </button>
                <button
                  onMouseDown={() => {
                    useChartStore.getState().toggleMainPriceScaleInverted();
                    setChartContextMenu(null);
                  }}
                  className={MENU_ITEM_CLS}
                >
                  <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
                  <span>{mainPriceScaleInverted ? "Un-invert scale" : "Invert scale"}</span>
                </button>
              </>
            )}

            {chartContextMenu.region === "chart" && (() => {
              const drawingCount = useDrawingsStore
                .getState()
                .drawings.filter((d) => inChartScope(d, symbol)).length;
              const st = useChartStore.getState();
              const studies = (Object.keys(st.indicators) as IndicatorKey[]).filter((k) => st.indicators[k]);
              return (
                <>
                  <div className="my-1 h-px bg-tv-border" />
                  <button
                    onMouseDown={() => {
                      void navigator.clipboard?.writeText(formatPrice(chartContextMenu.price)).catch(() => {});
                      setChartContextMenu(null);
                    }}
                    className={MENU_ITEM_CLS}
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
                    <span>
                      Copy price <span className="font-medium">{formatPrice(chartContextMenu.price)}</span>
                    </span>
                  </button>
                  <div className="my-1 h-px bg-tv-border" />
                  <button
                    disabled={drawingCount === 0}
                    onMouseDown={() => {
                      if (drawingCount === 0) return;
                      setChartContextMenu(null);
                      // Clearing is not undoable (it also clears the drawing
                      // history and deletes the rows), so it asks first.
                      const msg = `Remove all ${drawingCount} drawing${drawingCount === 1 ? "" : "s"} on ${symbol}?`;
                      if (window.confirm(msg)) void drawingsApi.clear(symbol);
                    }}
                    className={cn(MENU_ITEM_CLS, drawingCount === 0 && "pointer-events-none opacity-40")}
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
                    <span>
                      Remove drawings{drawingCount > 0 ? ` (${drawingCount})` : ""}
                    </span>
                  </button>
                  <button
                    disabled={studies.length === 0}
                    onMouseDown={() => {
                      // Undoable: each removal is a history entry.
                      for (const k of studies) useChartStore.getState().removeIndicator(k);
                      setChartContextMenu(null);
                    }}
                    className={cn(MENU_ITEM_CLS, studies.length === 0 && "pointer-events-none opacity-40")}
                  >
                    <Eraser className="h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
                    <span>
                      Remove indicators{studies.length > 0 ? ` (${studies.length})` : ""}
                    </span>
                  </button>
                  <div className="my-1 h-px bg-tv-border" />
                  <button
                    onMouseDown={() => {
                      useChartStore.getState().setChartSettingsOpen(true);
                    setChartContextMenu(null);
                  }}
                  className={MENU_ITEM_CLS}
                >
                  <Settings2 className="h-3.5 w-3.5 shrink-0 text-tv-text-muted" />
                  <span>Chart settings…</span>
                </button>
                </>
              );
            })()}
          </div>
        </>
      )}
    </div>
  );
}
