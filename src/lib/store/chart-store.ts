"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  DEFAULT_CANDLE_PALETTE,
  applyCandlePalette,
} from "@/lib/chart/candle-palette";
import type { Timeframe } from "@/lib/binance/types";
import type { MagnetStrength } from "@/lib/chart/snap";
import { DEFAULT_FLAG_COLOR } from "@/lib/watchlist/flags";
import {
  DEFAULT_LAYOUT,
  reconcilePanes,
  resolveActivePane,
  type ChartPane,
  type LayoutKind,
} from "@/lib/chart/layouts";
import { unifiedHistory, isApplyingHistory, withoutHistory } from "@/lib/history";
import type { ChartStateSnapshot } from "@/lib/history";
import type { WatchSort } from "@/lib/watchlist/sort";
import { stampChangedLists } from "@/lib/watchlist/sync";
import type { IndicatorPreset } from "@/lib/indicators/presets";
import {
  MAIN_LAYOUT_ID,
  captureLayoutState,
  uniqueLayoutName,
  type LayoutState,
  type SavedLayout,
} from "@/lib/chart/saved-layouts";

export type IndicatorKey =
  | "rsi"
  | "stochrsi"
  | "macd"
  | "volume"
  | "adx"
  | "squeeze"
  | "vumanchu"
  | "obv"
  | "keylevels"
  | "vwap"
  | "vrvp"
  | "walls";

export type DrawingTool =
  | "cursor"
  | "measure"
  | "eraser"
  | "hline"
  | "vline"
  | "trendline"
  | "ray"
  | "hray"
  | "parallel-channel"
  | "fib-retracement"
  | "price-range"
  | "date-range"
  | "long"
  | "short"
  | "brush"
  | "highlighter"
  | "rectangle"
  | "arrow"
  | "text"
  | "fib-extension"
  | "pitchfork"
  | "callout"
  | "xabcd";

export interface IndicatorConfig {
  rsi: number;
  /** SMA of the RSI series drawn over it (TradingView's "MA Length"). */
  rsiMaLength: number;
  /** Where the solid extreme zones start, measured from 100 and from 0. */
  rsiUpperZone: number;
  rsiLowerZone: number;
  /** Stochastic RSI: RSI length, stochastic window, then the K and D smoothing. */
  stochRsiLength: number;
  stochRsiStochLength: number;
  stochRsiK: number;
  stochRsiD: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  adx: number;
  adxDiLen: number;
  adxKeyLevel: number;
  squeezeBB: number;
  squeezeBBMult: number;
  squeezeKC: number;
  squeezeKCMult: number;
  vumanchuChannelLen: number;
  vumanchuAvgLen: number;
  vumanchuMaLen: number;
  vumanchuMfiPeriod: number;
  /** MFI area multiplier (the script's "MFI Area multiplier"; 150 in the original). */
  vumanchuMfiMult: number;
  /** MFI area Y offset ("MFI Area Y Pos"), subtracted from the area. */
  vumanchuMfiPosY: number;
  /** The Cipher's own RSI line (off by default, as in the original). */
  vumanchuShowRsi: boolean;
  /** The Cipher's Stochastic RSI (on by default, as in the original). */
  vumanchuShowStoch: boolean;
  /** Order walls: a bucket of the spot book counts as a wall from this size (base asset). */
  wallsMinQty: number;
  /** Top of the range: the green ramp ends here and walls this size or bigger are blue. */
  wallsMaxQty: number;
  /** Seconds an order must have rested before it counts (anti-spoof). */
  wallsMinAge: number;
  /** Heatmap of where walls stood over time. */
  wallsHistory: boolean;
  /** The book as it is now, pinned to the plot's right edge. */
  wallsProfile: boolean;
  /** Sizes written in the cells and bars. */
  wallsLabels: boolean;
  /** Sum Coinbase's spot book (BTC-USD) into Binance's. */
  wallsCoinbase: boolean;
  /** The green ramp tops out at the biggest (non-blue) wall in view instead of `wallsMaxQty`. */
  wallsMaxAuto: boolean;
}

export const DEFAULT_CONFIG: IndicatorConfig = {
  rsi: 14,
  rsiMaLength: 14,
  rsiUpperZone: 85,
  rsiLowerZone: 15,
  stochRsiLength: 14,
  stochRsiStochLength: 14,
  stochRsiK: 3,
  stochRsiD: 3,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  adx: 14,
  adxDiLen: 14,
  adxKeyLevel: 23,
  squeezeBB: 20,
  squeezeBBMult: 2,
  squeezeKC: 20,
  squeezeKCMult: 1.5,
  vumanchuChannelLen: 9,
  vumanchuAvgLen: 12,
  vumanchuMaLen: 3,
  vumanchuMfiPeriod: 60,
  vumanchuMfiMult: 150,
  vumanchuMfiPosY: 2.5,
  vumanchuShowRsi: false,
  vumanchuShowStoch: true,
  wallsMinQty: 200,
  wallsMaxQty: 1000,
  wallsMinAge: 20,
  wallsHistory: true,
  wallsProfile: true,
  wallsLabels: true,
  wallsCoinbase: true,
  wallsMaxAuto: true,
};

export interface KeyLevelsConfig {
  distance: number;          // bars to extend lines to the right
  textSize: "Small" | "Medium" | "Large";
  lineWidth: "Small" | "Medium" | "Large";
  alwaysShow: boolean;

  /** currHL: today's high and low since 00:00 UTC (the VWAP reset), still forming. */
  daily:     { open: boolean; currHL: boolean; prevOpen: boolean; prevHL: boolean; prevMid: boolean; color: string };
  monday:    { range: boolean; mid: boolean; color: string };
  weekly:    { open: boolean; prevOpen: boolean; prevHL: boolean; prevMid: boolean; color: string };
  monthly:   { open: boolean; prevOpen: boolean; prevHL: boolean; prevMid: boolean; color: string };
  quarterly: { open: boolean; prevOpen: boolean; prevHL: boolean; prevMid: boolean; color: string };
  yearly:    { open: boolean; prevOpen: boolean; currHL: boolean; currMid: boolean; color: string };
  fourHour:  { open: boolean; prevHL: boolean; prevMid: boolean; color: string };
  /** Trading-session highs and lows, in New York time (follows US daylight saving). */
  sessions:  KeyLevelSessions;
}

export interface SessionLevelConfig {
  /** High/low of the latest instance of the session (still forming while it runs). */
  curr: boolean;
  /** High/low of the instance before it. */
  prev: boolean;
  /** "HH:MM" New York time. An end at or before the start crosses midnight. */
  start: string;
  end: string;
  color: string;
}

export interface KeyLevelSessions {
  asia: SessionLevelConfig;
  london: SessionLevelConfig;
  newYork: SessionLevelConfig;
}

export const DEFAULT_KEY_LEVEL_SESSIONS: KeyLevelSessions = {
  asia:    { curr: false, prev: false, start: "20:00", end: "03:00", color: "#ce93d8" },
  london:  { curr: false, prev: false, start: "03:00", end: "08:00", color: "#4fc3f7" },
  newYork: { curr: false, prev: false, start: "08:00", end: "16:00", color: "#ffb74d" },
};

/**
 * A key-levels config with every section filled in. Configs saved before a
 * section existed (persisted, cloud-synced or in a saved layout) lack it, and
 * the store hands them over whole, so every reader goes through this.
 */
export function withKeyLevelDefaults(cfg: Partial<KeyLevelsConfig> | undefined): KeyLevelsConfig {
  let c = (cfg ?? {}) as Partial<KeyLevelsConfig>;
  let s = (c.sessions ?? {}) as Partial<KeyLevelSessions>;
  // Saved before "today's high/low" existed (19-Dec-2026): turn it on and the
  // session highs/lows off, which it replaced as the default.
  if (c.daily && (c.daily as Partial<KeyLevelsConfig["daily"]>).currHL === undefined) {
    c = { ...c, daily: { ...c.daily, currHL: true } };
    const off = <T extends object>(x: T | undefined) => (x ? { ...x, curr: false } : x);
    s = { asia: off(s.asia), london: off(s.london), newYork: off(s.newYork) } as Partial<KeyLevelSessions>;
  }
  return {
    ...DEFAULT_KEY_LEVELS,
    ...c,
    daily:     { ...DEFAULT_KEY_LEVELS.daily,     ...(c.daily     ?? {}) },
    monday:    { ...DEFAULT_KEY_LEVELS.monday,    ...(c.monday    ?? {}) },
    weekly:    { ...DEFAULT_KEY_LEVELS.weekly,    ...(c.weekly    ?? {}) },
    monthly:   { ...DEFAULT_KEY_LEVELS.monthly,   ...(c.monthly   ?? {}) },
    quarterly: { ...DEFAULT_KEY_LEVELS.quarterly, ...(c.quarterly ?? {}) },
    yearly:    { ...DEFAULT_KEY_LEVELS.yearly,    ...(c.yearly    ?? {}) },
    fourHour:  { ...DEFAULT_KEY_LEVELS.fourHour,  ...(c.fourHour  ?? {}) },
    sessions: {
      asia:    { ...DEFAULT_KEY_LEVEL_SESSIONS.asia,    ...(s.asia    ?? {}) },
      london:  { ...DEFAULT_KEY_LEVEL_SESSIONS.london,  ...(s.london  ?? {}) },
      newYork: { ...DEFAULT_KEY_LEVEL_SESSIONS.newYork, ...(s.newYork ?? {}) },
    },
  };
}

export const DEFAULT_KEY_LEVELS: KeyLevelsConfig = {
  distance: 20,
  textSize: "Medium",
  lineWidth: "Small",
  alwaysShow: false,
  daily:     { open: true,  currHL: true, prevOpen: false, prevHL: false, prevMid: false, color: "#08bcd4" },
  monday:    { range: true,  mid: true,                                     color: "#ffffff" },
  weekly:    { open: true,  prevOpen: true,  prevHL: true,  prevMid: true,  color: "#ffeb3b" },
  monthly:   { open: true,  prevOpen: true,  prevHL: true,  prevMid: true,  color: "#26a69a" },
  quarterly: { open: true,  prevOpen: false, prevHL: false, prevMid: false, color: "#ffa726" },
  yearly:    { open: true,  prevOpen: false, currHL: false, currMid: false, color: "#ef5350" },
  fourHour:  { open: false,                  prevHL: false, prevMid: false, color: "#ab47bc" },
  sessions:  DEFAULT_KEY_LEVEL_SESSIONS,
};

export interface AdxStyle {
  adxColor: string;
  plusDiColor: string;
  minusDiColor: string;
  keyLevelColor: string;
  showAdx: boolean;
  showPlusDi: boolean;
  showMinusDi: boolean;
  showKeyLevel: boolean;
  adxLineWidth: 1 | 2 | 3 | 4;
  diLineWidth: 1 | 2 | 3 | 4;
  keyLevelLineWidth: 1 | 2 | 3 | 4;
}

/**
 * Anchored VWAP styling. Defaults are the trade journal's exact palette, so a
 * symbol looks the same in both apps: blue mean, then green / yellow / red as
 * the bands widen.
 */
export interface VwapStyle {
  /** Where each session restarts. See `anchorKeyFor` in indicators/vwap.ts. */
  anchor: "utc" | "ny";
  color: string;
  /** 1σ, 2σ and 3σ, in that order. */
  bandColors: [string, string, string];
  /** Per-band visibility, same order. */
  showBands: [boolean, boolean, boolean];
  lineWidth: 1 | 2 | 3 | 4;
  /**
   * Let the VWAP and its bands widen the price scale's auto range. Off by
   * default: the outer bands stretched the scale far past the candles. Left
   * out of styles saved before it existed, which reads as off.
   */
  affectScale?: boolean;
}

export const DEFAULT_VWAP_STYLE: VwapStyle = {
  anchor: "utc",
  color: "#3b6cf6",
  bandColors: ["#2fa84f", "#e3c430", "#e5484d"],
  showBands: [true, true, true],
  lineWidth: 1,
  affectScale: false,
};

/**
 * Visible Range Volume Profile styling. Empty colours follow the candle
 * palette's borders (up / down), so the profile matches the candles after a
 * recolour, as the volume bars do.
 */
export interface VrvpStyle {
  /** Number of price rows the visible range is split into. */
  rows: number;
  /** Width of the longest row, as a percentage of the plot width. */
  widthPct: number;
  placement: "right" | "left";
  /** Share of the volume the value area holds (TradingView's 70%). */
  valueAreaPct: number;
  /** Up/down stacked, or one bar per row. */
  volume: "updown" | "total";
  upColor: string;
  downColor: string;
  /** Opacity of the rows inside / outside the value area. */
  vaOpacity: number;
  outsideOpacity: number;
  showPoc: boolean;
  pocColor: string;
  pocWidth: 1 | 2 | 3 | 4;
}

export const DEFAULT_VRVP_STYLE: VrvpStyle = {
  rows: 150,
  widthPct: 30,
  placement: "right",
  valueAreaPct: 70,
  volume: "updown",
  upColor: "",
  downColor: "",
  vaOpacity: 0.75,
  outsideOpacity: 0.45,
  showPoc: true,
  pocColor: "#ffffff",
  pocWidth: 2,
};

export const DEFAULT_ADX_STYLE: AdxStyle = {
  adxColor: "#787b86",
  plusDiColor: "#26a69a",
  minusDiColor: "#ef5350",
  keyLevelColor: "#ffffff",
  showAdx: true,
  showPlusDi: true,
  showMinusDi: true,
  showKeyLevel: true,
  adxLineWidth: 2,
  diLineWidth: 1,
  keyLevelLineWidth: 1,
};

export const INDICATOR_COLORS: Record<IndicatorKey, string> = {
  rsi: "#ab47bc",
  stochrsi: "#2962ff",
  macd: "#2962ff",
  volume: "#787b86",
  adx: "#ffb74d",
  squeeze: "#2962ff",
  vumanchu: "#4994ec",
  obv: "#ffb74d",
  keylevels: "#08bcd4",
  vwap: DEFAULT_VWAP_STYLE.color,
  vrvp: "#b39ed7",
  walls: "#28eb82",
};

/** A user-added EMA instance. Multiple can coexist. */
export interface UserEMA {
  id: string;
  period: number;
  color: string;
  lineWidth: number;
  hidden: boolean;
}

const EMA_PALETTE = [
  "#ffb74d",
  "#2962ff",
  "#ab47bc",
  "#26a69a",
  "#ef5350",
  "#42a5f5",
  "#ec407a",
  "#ffee58",
];

export interface ChartColors {
  bg: string;
  gridLines: string;
  /** Candle body (filled rectangle) */
  bodyUp: string;
  bodyDown: string;
  /** Candle border (outline of the body) */
  borderUp: string;
  borderDown: string;
  /** Candle wick (high/low extension lines) */
  wickUp: string;
  wickDown: string;
}

export const DEFAULT_CHART_COLORS: ChartColors = {
  bg: "#000000",
  gridLines: "#0e0e0e",
  ...DEFAULT_CANDLE_PALETTE,
};

/** Per-indicator style overrides (colors, visibility) */
export interface SqueezeStyle {
  /** Momentum histogram colors (Pine: lime/green/red/maroon) */
  momentumIncPos: string;
  momentumDecPos: string;
  momentumIncNeg: string;
  momentumDecNeg: string;
  /** Squeeze state dots (on/off/no-squeeze) */
  squeezeOn: string;
  squeezeOff: string;
  noSqueeze: string;
  /** Visibility toggles */
  showMomentum: boolean;
  showSqueezeDots: boolean;
}

export const DEFAULT_SQUEEZE_STYLE: SqueezeStyle = {
  // Pine-exact colors from the Rolgui Squeeze indicator:
  //   color.rgb(46, 245, 39)   → lime  (val>0 and val>prev)
  //   color.rgb(16, 120, 13)   → green (val>0 and val<=prev)
  //   color.rgb(217, 6, 6)     → red   (val<0 and val<prev)
  //   color.rgb(98, 0, 0)      → maroon(val<0 and val>=prev)
  momentumIncPos: "#2ef527",
  momentumDecPos: "#10780d",
  momentumIncNeg: "#620000",
  momentumDecNeg: "#d90606",
  squeezeOn: "#000000",
  squeezeOff: "#787b86",
  noSqueeze: "#2962ff",
  showMomentum: true,
  showSqueezeDots: true,
};

export const DEFAULT_WATCHLIST = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "BNBUSDT",
  "XRPUSDT",
  "DOGEUSDT",
  "ADAUSDT",
  "AVAXUSDT",
  "LINKUSDT",
  "MATICUSDT",
];

/** Either a symbol entry or a section label inside a watchlist. */
/** A named, saveable style preset for a drawing kind (see `drawingTemplates`). */
export interface DrawingTemplate {
  id: string;
  name: string;
  style: { color?: string; lineWidth?: number; lineStyle?: 0 | 1 | 2; [key: string]: unknown };
}

export type WatchlistItem =
  | { id: string; type: "symbol"; value: string; flagColor?: string }
  | { id: string; type: "label"; value: string };

export interface Watchlist {
  id: string;
  name: string;
  items: WatchlistItem[];
  /** Emoji shown on the list's quick-switch button (first letter of the name when unset). */
  icon?: string;
  /**
   * Epoch ms of the last edit, on whichever device made it. Stamped by the
   * subscriber at the bottom of this file; the sync keeps the newer copy.
   */
  updatedAt?: number;
}

/** Tabs available in the right sidebar. */
export type RightSidebarTab =
  | "watchlist"
  | "objects"
  | "trade"
  | "alerts"
  | "journal"
  | "strategy";

/** Tagged settings target — either a builtin indicator key or an EMA instance id. */
export type SettingsTarget = IndicatorKey | { kind: "ema"; id: string };

export type ChartType =
  | "candles"
  | "line"
  | "area"
  | "bars"
  | "hollow-candles"
  | "line-with-markers"
  | "step-line";

/** Overrides applied automatically when the user selects a given symbol. */
const SYMBOL_DEFAULTS: Partial<Record<string, { timeframe?: Timeframe; chartType?: ChartType }>> = {
  USBCOI:   { timeframe: "1M", chartType: "line" },
  USM2:     { timeframe: "1M", chartType: "line" },
  USM1:     { timeframe: "1M", chartType: "line" },
  WALCL:    { timeframe: "1w", chartType: "line" },
  CIVPART:  { timeframe: "1M", chartType: "line" },
  UNRATE:   { timeframe: "1M", chartType: "line" },
  CPIAUCSL: { timeframe: "1M", chartType: "line" },
  GDP:      { timeframe: "1M", chartType: "line" },
  DGS10:    { chartType: "line" },
  DGS2:     { chartType: "line" },
  T10Y2Y:   { chartType: "line" },
  DFF:      { chartType: "line" },
  RRPONTSYD:{ chartType: "line" },
  USEPU:    { chartType: "line" },
  // Dominance / market-cap series
  "BTC.D":  { timeframe: "1d", chartType: "line" },
  "ETH.D":  { timeframe: "1d", chartType: "line" },
  TOTAL:    { timeframe: "1d", chartType: "line" },
  TOTAL2:   { timeframe: "1d", chartType: "line" },
  TOTAL3:   { timeframe: "1d", chartType: "line" },
};

export type { ChartPane };

export interface ChartState {
  /**
   * The **active pane's** symbol and timeframe.
   *
   * Kept as plain top-level fields, and mirrored from `panes[activePaneId]`,
   * because everything else in the app — the watchlist, the trading panels,
   * the alert monitor, the drawings filter — asks "which symbol is charted?"
   * and there is exactly one answer at a time: the pane you last clicked.
   * Making every one of those pane-aware would be a far larger change for no
   * gain, and the mirror keeps a single-chart layout behaving exactly as it
   * did before layouts existed.
   */
  symbol: string;
  timeframe: Timeframe;
  /** The chart grid, and one entry per cell in reading order. */
  layout: LayoutKind;
  panes: ChartPane[];
  activePaneId: string;
  /** Main pane price series rendering style. */
  chartType: ChartType;
  /** Indicator is added to the chart (appears in pill + renders unless hidden) */
  indicators: Record<IndicatorKey, boolean>;
  /** Indicator is hidden (eye icon off) — kept in pill list, just not rendered */
  hidden: Record<IndicatorKey, boolean>;
  /** Periods and parameters for each indicator */
  config: IndicatorConfig;
  /** User-added EMA instances (multi-instance) */
  userEMAs: UserEMA[];
  /** ADX indicator style overrides */
  adxStyle: AdxStyle;
  keyLevels: KeyLevelsConfig;
  /** Squeeze indicator style overrides */
  squeezeStyle: SqueezeStyle;
  /** Anchored VWAP style overrides */
  vwapStyle: VwapStyle;
  vrvpStyle: VrvpStyle;
  /** Logarithmic price scale (main pane only) */
  logScale: boolean;
  /** Per-indicator log scale toggle (sub-panes) */
  indicatorLogScale: Partial<Record<IndicatorKey, boolean>>;
  /** Main pane price-scale mode — mutually exclusive with `logScale` */
  mainPriceScaleMode: "normal" | "percentage" | "indexed100";
  /** Main pane price-scale inversion (high/low flipped) */
  mainPriceScaleInverted: boolean;
  /** How many recent bars to show when (re)loading a chart */
  visibleBars: number;
  /** Whether the indicator pill list on the main pane is collapsed */
  pillsCollapsed: boolean;
  /** When true, all sub-pane indicators (RSI/MACD/ADX/Squeeze/VuManChu/OBV) are hidden. */
  subPanesHidden: boolean;
  /** Persistent OHLC snap — same effect as holding Ctrl/Cmd while dragging */
  magnetMode: boolean;
  /**
   * How hard the magnet pulls when it is on, with TradingView's two settings.
   * `strong` snaps to the bar under the cursor whatever the distance; `weak`
   * only when the aim is near it. Defaults to strong, which is the one people
   * mean when they ask why a line did not stick to the wick.
   */
  magnetStrength: MagnetStrength;
  /**
   * Whether the magnet also snaps to the price pane's indicator lines — an
   * EMA, a VWAP band — and not only to the candles and the other drawings.
   * TradingView's "Snap to indicators", on by default here because a line
   * drawn off an EMA is the case it was added for.
   */
  magnetIndicators: boolean;
  /** Show the countdown to the current bar's close on the price axis. */
  showBarCountdown: boolean;
  /** Dotted lines at the highest high and lowest low of the visible bars. */
  showHighLowLines: boolean;
  /**
   * Maps an indicator to the indicator whose pane it shares ("own" = its own
   * pane). E.g. { adx: "squeeze" } overlays ADX on the Squeeze pane.
   */
  indicatorOverlays: Partial<Record<IndicatorKey, IndicatorKey | "own">>;
  /**
   * Per-pane visual render order. Key = the pane host's IndicatorKey.
   * Value = array of all indicator keys in that pane ordered bottom-to-top
   * (last element renders on top). Unset = default [host, ...guests].
   */
  paneZOrder: Partial<Record<IndicatorKey, IndicatorKey[]>>;
  /**
   * The height a sub-pane was dragged to, keyed by the study that owns the
   * pane and stored as its stretch factor over the price pane's. Keyed by
   * study rather than by index, since the index shifts as studies come and
   * go; relative to the price pane, since that one's own factor differs
   * between phone and desktop. Unset = the pane's default height.
   */
  paneStretch: Partial<Record<IndicatorKey, number>>;
  /**
   * Display order of the main-pane pill row (EMAs, Volume, Key Levels).
   * Entries are `ema:<id>` for user EMAs, or the bare indicator key
   * otherwise. Unlisted/unknown keys render after listed ones, in their
   * natural order — so new pills just show up at the end.
   */
  mainPaneOrder: string[];
  /** Timeframes shown in the quick-access bar. User-configurable. */
  pinnedTimeframes: Timeframe[];

  /**
   * Drawing tools the user starred. Rendered in the floating favorites bar.
   */
  favoriteTools: DrawingTool[];
  /** Persisted position (px, relative to the chart area) of the floating
   *  favorites bar. Null = not placed yet (defaults to top-centered). */
  favoritesBarPos: { x: number; y: number } | null;

  /** Persisted width (px) of the right sidebar (watchlist/objects/trade tabs),
   *  resized by dragging its left edge. */
  rightSidebarWidth: number;
  /** Active right-sidebar tab. In the store (not local state) so the chart's
   *  Trade/Buy/Sell overlay can bring the order panel up. */
  rightSidebarTab: RightSidebarTab;

  /**
   * Per-drawing-kind defaults (color, lineWidth, lineStyle). Applied to new
   * drawings. Updated when the user edits a drawing's style — so next time
   * they use the same tool, the same style is pre-selected.
   */
  toolDefaults: Partial<
    Record<
      string,
      { color?: string; lineWidth?: number; lineStyle?: 0 | 1 | 2; [key: string]: unknown }
    >
  >;
  /**
   * Named, saveable style presets per drawing kind — unlike `toolDefaults`
   * (the single "last style used" applied automatically to new drawings),
   * these are explicit ("Save as template…") and applied on demand to the
   * selected drawing from the floating toolbar.
   */
  drawingTemplates: Partial<Record<string, DrawingTemplate[]>>;
  /**
   * Named parameter profiles per indicator ("RSI 6"), picked from the study's
   * settings dialog. See `src/lib/indicators/presets.ts`.
   */
  indicatorPresets: Partial<Record<IndicatorKey, IndicatorPreset[]>>;
  /**
   * Named workspaces (TradingView's saved layouts). The live fields above are
   * the open layout's; `savedLayouts` holds each layout's stored copy. See
   * `src/lib/chart/saved-layouts.ts`.
   */
  savedLayouts: SavedLayout[];
  activeLayoutId: string;
  deletedLayoutIds: string[];
  /** Save the open layout on every change (TradingView's "Autosave"). */
  layoutAutosave: boolean;
  /** User watchlists with sections/labels */
  watchlists: Watchlist[];
  activeWatchlistId: string;
  /** Ids of watchlists deleted on this device, synced so another device's
   *  copy cannot bring them back (see `lib/watchlist/sync.ts`). */
  deletedWatchlistIds: string[];
  /** Active column sort for the watchlist (persisted so it survives reload) */
  watchlistSort: WatchSort;
  /** Ids of collapsed watchlist section labels (persisted so it survives reload) */
  watchlistCollapsedLabels: string[];
  /**
   * Last flag colour the user picked. A plain click on a row's flag strip
   * reuses it, so flagging a run of symbols the same colour is one click each
   * instead of a trip through the picker every time.
   */
  lastFlagColor: string;

  /** Chart color customization */
  chartColors: ChartColors;

  // Ephemeral UI state (not persisted)
  tool: DrawingTool;
  symbolDialogOpen: boolean;
  symbolDialogInitialQuery: string;
  /** Watchlist item id a symbol picked from the dialog should land right after (null = append at the end). */
  symbolDialogInsertAfterId: string | null;
  /** Which indicator/EMA's settings dialog is open (null = closed) */
  settingsTarget: SettingsTarget | null;
  chartSettingsOpen: boolean;
  /** Create-alert dialog state */
  alertDialogOpen: boolean;
  alertDialogPrice: number | null;
  /** Id of the alert being edited, or null when the dialog is creating a new one */
  alertDialogEditId: string | null;
  /** Latest live price for the current symbol (updated on each WS tick) */
  currentLivePrice: number | null;

  // Actions
  setSymbol: (s: string) => void;
  setTimeframe: (t: Timeframe) => void;
  setLayout: (kind: LayoutKind) => void;
  setActivePane: (id: string) => void;
  setPaneSymbol: (id: string, symbol: string) => void;
  setPaneTimeframe: (id: string, timeframe: Timeframe) => void;
  setChartType: (t: ChartType) => void;
  setChartColors: (patch: Partial<ChartColors>) => void;
  toggleIndicator: (key: IndicatorKey) => void;
  removeIndicator: (key: IndicatorKey) => void;
  toggleHidden: (key: IndicatorKey) => void;
  setConfig: (patch: Partial<IndicatorConfig>) => void;
  addUserEMA: () => void;
  removeUserEMA: (id: string) => void;
  updateUserEMA: (id: string, patch: Partial<UserEMA>) => void;
  toggleUserEMAHidden: (id: string) => void;
  setAdxStyle: (patch: Partial<AdxStyle>) => void;
  setKeyLevels: (patch: Partial<KeyLevelsConfig>) => void;
  setSqueezeStyle: (patch: Partial<SqueezeStyle>) => void;
  setVwapStyle: (patch: Partial<VwapStyle>) => void;
  setVrvpStyle: (patch: Partial<VrvpStyle>) => void;
  setLogScale: (v: boolean) => void;
  setIndicatorLogScale: (key: IndicatorKey, v: boolean) => void;
  setMainPriceScaleMode: (mode: "normal" | "percentage" | "indexed100") => void;
  toggleMainPriceScaleInverted: () => void;
  setVisibleBars: (n: number) => void;
  setPillsCollapsed: (v: boolean) => void;
  setSubPanesHidden: (v: boolean) => void;
  toggleSubPanesHidden: () => void;
  toggleMagnetMode: () => void;
  setMagnetStrength: (s: MagnetStrength) => void;
  toggleMagnetIndicators: () => void;
  setShowBarCountdown: (v: boolean) => void;
  setShowHighLowLines: (v: boolean) => void;
  setIndicatorOverlay: (key: IndicatorKey, target: IndicatorKey | "own") => void;
  setPaneZOrder: (host: IndicatorKey, order: IndicatorKey[]) => void;
  setPaneStretch: (paneStretch: Partial<Record<IndicatorKey, number>>) => void;
  setMainPaneOrder: (order: string[]) => void;
  setPinnedTimeframes: (tfs: Timeframe[]) => void;
  toggleFavoriteTool: (t: DrawingTool) => void;
  /** Replace the favorites order (drag-to-reorder in the favorites bar). */
  setFavoriteTools: (tools: DrawingTool[]) => void;
  setFavoritesBarPos: (pos: { x: number; y: number } | null) => void;
  setRightSidebarWidth: (width: number) => void;
  setRightSidebarTab: (tab: RightSidebarTab) => void;
  setToolDefault: (
    kind: string,
    patch: { color?: string; lineWidth?: number; lineStyle?: 0 | 1 | 2; [key: string]: unknown },
  ) => void;
  /** Drop a kind's saved defaults so new drawings fall back to the built-ins. */
  clearToolDefault: (kind: string) => void;
  saveDrawingTemplate: (kind: string, name: string, style: DrawingTemplate["style"]) => void;
  deleteDrawingTemplate: (kind: string, templateId: string) => void;
  saveIndicatorPreset: (key: IndicatorKey, name: string, values: Partial<IndicatorConfig>) => void;
  deleteIndicatorPreset: (key: IndicatorKey, presetId: string) => void;
  /** Seed the first layout from the live state when there is none yet. */
  ensureLayouts: () => void;
  /** Store the live state into the open layout. */
  saveLayout: () => void;
  /** Replace the live state with the open layout's stored copy (after a sync). */
  applyOpenLayout: () => void;
  /** Open another layout: the live chart state becomes its stored copy. */
  switchLayout: (id: string, opts?: { saveCurrent?: boolean }) => void;
  /** New layout with default studies on the current symbol; opens it. */
  createLayout: (name: string, opts?: { saveCurrent?: boolean }) => string;
  /** Copy of the open layout (drawings are copied by the caller); opens it. */
  copyLayout: (name: string) => string;
  renameLayout: (id: string, name: string) => void;
  deleteLayout: (id: string) => void;
  toggleLayoutStar: (id: string) => void;
  /** Set (or clear, with undefined) the layout's quick-switch emoji. */
  setLayoutIcon: (id: string, icon: string | undefined) => void;
  setLayoutAutosave: (v: boolean) => void;
  createWatchlist: (name: string) => string;
  renameWatchlist: (id: string, name: string) => void;
  /** Set (or clear, with undefined) the list's quick-switch emoji. */
  setWatchlistIcon: (id: string, icon: string | undefined) => void;
  deleteWatchlist: (id: string) => void;
  duplicateWatchlist: (id: string) => string | undefined;
  clearWatchlistItems: (id: string) => void;
  setActiveWatchlist: (id: string) => void;
  addSymbolToWatchlist: (watchlistId: string, symbol: string) => void;
  moveWatchlistItemToList: (fromId: string, toId: string, itemId: string) => void;
  removeWatchlistItems: (watchlistId: string, itemIds: string[]) => void;
  setWatchlistItemsFlag: (watchlistId: string, itemIds: string[], color: string | null) => void;
  addLabelToWatchlist: (watchlistId: string, label: string, beforeId?: string) => void;
  removeWatchlistItem: (watchlistId: string, itemId: string) => void;
  setLastFlagColor: (color: string) => void;
  setWatchlistItemFlag: (watchlistId: string, itemId: string, color: string | null) => void;
  reorderWatchlistItems: (watchlistId: string, fromId: string, toId: string) => void;
  renameWatchlistItem: (watchlistId: string, itemId: string, value: string) => void;
  setWatchlistSort: (sort: WatchSort) => void;
  toggleWatchlistLabelCollapsed: (labelId: string) => void;
  setTool: (t: DrawingTool) => void;
  setSymbolDialogOpen: (v: boolean) => void;
  setSymbolDialogInitialQuery: (q: string) => void;
  setSymbolDialogInsertAfterId: (id: string | null) => void;
  setSettingsTarget: (k: SettingsTarget | null) => void;
  setChartSettingsOpen: (v: boolean) => void;
  openAlertDialog: (price?: number) => void;
  openEditAlertDialog: (alertId: string) => void;
  closeAlertDialog: () => void;
  setCurrentLivePrice: (price: number | null) => void;
  /** Apply a partial snapshot from undo/redo — does NOT push to history */
  applySnapshot: (snap: ChartStateSnapshot) => void;
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function initialWatchlists(): {
  watchlists: Watchlist[];
  activeWatchlistId: string;
} {
  const id = randomId();
  return {
    watchlists: [
      {
        id,
        name: "Default",
        items: DEFAULT_WATCHLIST.map((sym) => ({
          id: randomId(),
          type: "symbol" as const,
          value: sym,
        })),
      },
    ],
    activeWatchlistId: id,
  };
}

/**
 * Lay a stored layout over the live state, filling anything the layout was
 * saved without (a field or a study added since) from the store's defaults —
 * the same reasoning as the persist `merge` below.
 */
function applyLayoutState(
  state: LayoutState,
  defaults: ChartState,
): Partial<ChartState> {
  const st = state as Partial<ChartState>;
  const next: Partial<ChartState> = {};
  for (const [k, v] of Object.entries(st)) {
    if (v !== undefined) (next as Record<string, unknown>)[k] = JSON.parse(JSON.stringify(v));
  }
  next.config = { ...DEFAULT_CONFIG, ...(st.config ?? {}) };
  next.indicators = { ...defaults.indicators, ...(st.indicators ?? {}) };
  next.hidden = { ...defaults.hidden, ...(st.hidden ?? {}) };
  next.vrvpStyle = { ...DEFAULT_VRVP_STYLE, ...(st.vrvpStyle ?? {}) };
  const layout: LayoutKind = st.layout ?? DEFAULT_LAYOUT;
  const panes = reconcilePanes(
    layout,
    st.panes,
    st.symbol ?? defaults.symbol,
    st.timeframe ?? defaults.timeframe,
  );
  const activePaneId = resolveActivePane(panes, st.activePaneId);
  const active = panes.find((x) => x.id === activePaneId)!;
  return {
    ...next,
    layout,
    panes,
    activePaneId,
    symbol: active.symbol,
    timeframe: active.timeframe,
  };
}

/** Every layout field missing from `state` reset to the defaults. */
function withLayoutDefaults(state: LayoutState, defaults: ChartState): LayoutState {
  return { ...captureLayoutState(defaults), ...state };
}

export const useChartStore = create<ChartState>()(
  persist(
    (set, get) => ({
      savedLayouts: [],
      activeLayoutId: MAIN_LAYOUT_ID,
      deletedLayoutIds: [],
      layoutAutosave: true,
      symbol: "BTCUSDT",
      chartType: "candles" as ChartType,
      timeframe: "15m" as Timeframe,
      layout: DEFAULT_LAYOUT,
      panes: [{ id: "p1", symbol: "BTCUSDT", timeframe: "15m" as Timeframe }],
      activePaneId: "p1",
      indicators: {
        rsi: true,
        stochrsi: false,
        macd: false,
        volume: true,
        adx: false,
        squeeze: false,
        vumanchu: false,
        obv: false,
        keylevels: false,
        vwap: false,
        vrvp: false,
        walls: false,
      },
      hidden: {
        rsi: false,
        stochrsi: false,
        macd: false,
        volume: false,
        adx: false,
        squeeze: false,
        vumanchu: false,
        obv: false,
        keylevels: false,
        vwap: false,
        vrvp: false,
        walls: false,
      },
      config: { ...DEFAULT_CONFIG },
      userEMAs: [
        { id: randomId(), period: 20, color: EMA_PALETTE[0], lineWidth: 1, hidden: false },
        { id: randomId(), period: 50, color: EMA_PALETTE[1], lineWidth: 1, hidden: false },
      ],
      adxStyle: { ...DEFAULT_ADX_STYLE },
      keyLevels: { ...DEFAULT_KEY_LEVELS },
      squeezeStyle: { ...DEFAULT_SQUEEZE_STYLE },
      vwapStyle: { ...DEFAULT_VWAP_STYLE },
      vrvpStyle: { ...DEFAULT_VRVP_STYLE },
      logScale: false,
      mainPriceScaleMode: "normal",
      mainPriceScaleInverted: false,
      indicatorLogScale: {},
      visibleBars: 150,
      pillsCollapsed: false,
      subPanesHidden: false,
      magnetMode: false,
      magnetStrength: "strong" as MagnetStrength,
      magnetIndicators: true,
      showBarCountdown: true,
      showHighLowLines: true,
      indicatorOverlays: {},
      paneZOrder: {},
      paneStretch: {},
      mainPaneOrder: [],
      pinnedTimeframes: ["1m", "5m", "15m", "1h", "4h", "1d", "1w", "1M"] as Timeframe[],
      favoriteTools: [],
      favoritesBarPos: null,
      rightSidebarWidth: 256,
      rightSidebarTab: "watchlist",
      toolDefaults: {},
      drawingTemplates: {},
      indicatorPresets: {},
      ...initialWatchlists(),
      deletedWatchlistIds: [],
      watchlistSort: { key: "manual", dir: "desc" },
      watchlistCollapsedLabels: [],
      lastFlagColor: DEFAULT_FLAG_COLOR,
      chartColors: { ...DEFAULT_CHART_COLORS },
      tool: "cursor",
      symbolDialogOpen: false,
      symbolDialogInitialQuery: "",
      symbolDialogInsertAfterId: null,
      settingsTarget: null,
      chartSettingsOpen: false,
      alertDialogOpen: false,
      alertDialogPrice: null,
      alertDialogEditId: null,
      currentLivePrice: null,

      setSymbol: (symbol) => {
        const defaults = SYMBOL_DEFAULTS[symbol.toUpperCase()];
        const timeframe = defaults?.timeframe;
        set((st) => ({
          symbol,
          ...(timeframe !== undefined && { timeframe }),
          ...(defaults?.chartType !== undefined && { chartType: defaults.chartType }),
          // The top-level pair is the active pane's, so it moves with it.
          panes: st.panes.map((p) =>
            p.id === st.activePaneId
              ? { ...p, symbol, ...(timeframe !== undefined && { timeframe }) }
              : p,
          ),
        }));
      },
      setTimeframe: (timeframe) =>
        set((st) => ({
          timeframe,
          panes: st.panes.map((p) =>
            p.id === st.activePaneId ? { ...p, timeframe } : p,
          ),
        })),

      /**
       * Switch the grid, growing or shrinking the pane list to fit.
       *
       * New panes are seeded from the active one rather than from the default
       * symbol: splitting a chart to compare two timeframes of what you are
       * already looking at is the common case, and arriving at BTCUSDT when
       * you were on something else is never what was meant. Shrinking keeps
       * the first panes, and the active pane follows if it was cut.
       */
      setLayout: (layout) =>
        set((st) => {
          const active = st.panes.find((p) => p.id === st.activePaneId) ?? st.panes[0];
          // The same reconciliation rehydration uses: keep what fits, top up
          // the rest from the pane you were on.
          const panes = reconcilePanes(
            layout,
            st.panes,
            active?.symbol ?? st.symbol,
            active?.timeframe ?? st.timeframe,
          );
          const activePaneId = resolveActivePane(panes, st.activePaneId);
          const now = panes.find((p) => p.id === activePaneId)!;
          return { layout, panes, activePaneId, symbol: now.symbol, timeframe: now.timeframe };
        }),

      /** Focus a pane: the toolbars, the watchlist and the panels follow it. */
      setActivePane: (id) =>
        set((st) => {
          const pane = st.panes.find((p) => p.id === id);
          if (!pane || id === st.activePaneId) return {};
          return { activePaneId: id, symbol: pane.symbol, timeframe: pane.timeframe };
        }),

      setPaneSymbol: (id, symbol) =>
        set((st) => ({
          panes: st.panes.map((p) => (p.id === id ? { ...p, symbol } : p)),
          ...(id === st.activePaneId && { symbol }),
        })),

      setPaneTimeframe: (id, timeframe) =>
        set((st) => ({
          panes: st.panes.map((p) => (p.id === id ? { ...p, timeframe } : p)),
          ...(id === st.activePaneId && { timeframe }),
        })),
      setChartType: (chartType) => set({ chartType }),

      toggleIndicator: (key) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { indicators: { ...s.indicators }, hidden: { ...s.hidden } };
          set((st) => ({
            indicators: { ...st.indicators, [key]: !st.indicators[key] },
            hidden: !st.indicators[key] ? { ...st.hidden, [key]: false } : st.hidden,
          }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { indicators: { ...after.indicators }, hidden: { ...after.hidden } } });
        } else {
          set((st) => ({
            indicators: { ...st.indicators, [key]: !st.indicators[key] },
            hidden: !st.indicators[key] ? { ...st.hidden, [key]: false } : st.hidden,
          }));
        }
      },

      removeIndicator: (key) => {
        if (!isApplyingHistory) {
          const s = get();
          // Snapshot includes style fields so ONE undo restores the indicator + all its settings.
          const before: ChartStateSnapshot = {
            indicators: { ...s.indicators },
            hidden: { ...s.hidden },
            config: { ...s.config },
            adxStyle: { ...s.adxStyle },
            squeezeStyle: { ...s.squeezeStyle },
            indicatorOverlays: { ...s.indicatorOverlays },
          };
          set((st) => ({ indicators: { ...st.indicators, [key]: false }, hidden: { ...st.hidden, [key]: false } }));
          const after = get();
          unifiedHistory.push({
            kind: "chartState",
            before,
            after: { indicators: { ...after.indicators }, hidden: { ...after.hidden } },
          });
        } else {
          set((st) => ({ indicators: { ...st.indicators, [key]: false }, hidden: { ...st.hidden, [key]: false } }));
        }
      },

      toggleHidden: (key) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { hidden: { ...s.hidden } };
          set((st) => ({ hidden: { ...st.hidden, [key]: !st.hidden[key] } }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { hidden: { ...after.hidden } } });
        } else {
          set((st) => ({ hidden: { ...st.hidden, [key]: !st.hidden[key] } }));
        }
      },

      setConfig: (patch) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { config: { ...s.config } };
          set((st) => ({ config: { ...st.config, ...patch } }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { config: { ...after.config } } });
        } else {
          set((st) => ({ config: { ...st.config, ...patch } }));
        }
      },

      addUserEMA: () => {
        const s = get();
        const before: ChartStateSnapshot = { userEMAs: [...s.userEMAs] };
        set((st) => {
          const usedColors = new Set(st.userEMAs.map((e) => e.color));
          const nextColor = EMA_PALETTE.find((c) => !usedColors.has(c)) ?? EMA_PALETTE[st.userEMAs.length % EMA_PALETTE.length];
          const maxPeriod = st.userEMAs.reduce((m, e) => Math.max(m, e.period), 0);
          const suggested = maxPeriod > 0 ? Math.min(maxPeriod * 2, 500) : 9;
          return { userEMAs: [...st.userEMAs, { id: randomId(), period: suggested, color: nextColor, lineWidth: 1, hidden: false }] };
        });
        if (!isApplyingHistory) {
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { userEMAs: [...after.userEMAs] } });
        }
      },

      removeUserEMA: (id) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { userEMAs: [...s.userEMAs] };
          set((st) => ({ userEMAs: st.userEMAs.filter((e) => e.id !== id) }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { userEMAs: [...after.userEMAs] } });
        } else {
          set((st) => ({ userEMAs: st.userEMAs.filter((e) => e.id !== id) }));
        }
      },

      updateUserEMA: (id, patch) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { userEMAs: [...s.userEMAs] };
          set((st) => ({ userEMAs: st.userEMAs.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { userEMAs: [...after.userEMAs] } });
        } else {
          set((st) => ({ userEMAs: st.userEMAs.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
        }
      },

      toggleUserEMAHidden: (id) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { userEMAs: [...s.userEMAs] };
          set((st) => ({ userEMAs: st.userEMAs.map((e) => (e.id === id ? { ...e, hidden: !e.hidden } : e)) }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { userEMAs: [...after.userEMAs] } });
        } else {
          set((st) => ({ userEMAs: st.userEMAs.map((e) => (e.id === id ? { ...e, hidden: !e.hidden } : e)) }));
        }
      },

      setAdxStyle: (patch) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { adxStyle: { ...s.adxStyle } };
          set((st) => ({ adxStyle: { ...st.adxStyle, ...patch } }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { adxStyle: { ...after.adxStyle } } });
        } else {
          set((st) => ({ adxStyle: { ...st.adxStyle, ...patch } }));
        }
      },

      setKeyLevels: (patch) => set((st) => {
        const cur = withKeyLevelDefaults(st.keyLevels);
        return {
          keyLevels: withKeyLevelDefaults({
            ...cur,
            ...patch,
            daily:     { ...cur.daily,     ...(patch.daily     ?? {}) },
            monday:    { ...cur.monday,    ...(patch.monday    ?? {}) },
            weekly:    { ...cur.weekly,    ...(patch.weekly    ?? {}) },
            monthly:   { ...cur.monthly,   ...(patch.monthly   ?? {}) },
            quarterly: { ...cur.quarterly, ...(patch.quarterly ?? {}) },
            yearly:    { ...cur.yearly,    ...(patch.yearly    ?? {}) },
            fourHour:  { ...cur.fourHour,  ...(patch.fourHour  ?? {}) },
            sessions: {
              asia:    { ...cur.sessions.asia,    ...(patch.sessions?.asia    ?? {}) },
              london:  { ...cur.sessions.london,  ...(patch.sessions?.london  ?? {}) },
              newYork: { ...cur.sessions.newYork, ...(patch.sessions?.newYork ?? {}) },
            },
          }),
        };
      }),

      setSqueezeStyle: (patch) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { squeezeStyle: { ...s.squeezeStyle } };
          set((st) => ({ squeezeStyle: { ...st.squeezeStyle, ...patch } }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { squeezeStyle: { ...after.squeezeStyle } } });
        } else {
          set((st) => ({ squeezeStyle: { ...st.squeezeStyle, ...patch } }));
        }
      },

      setVwapStyle: (patch) => {
        if (!isApplyingHistory) {
          const before: ChartStateSnapshot = { vwapStyle: { ...get().vwapStyle } };
          set((st) => ({ vwapStyle: { ...st.vwapStyle, ...patch } }));
          unifiedHistory.push({
            kind: "chartState",
            before,
            after: { vwapStyle: { ...get().vwapStyle } },
          });
        } else {
          set((st) => ({ vwapStyle: { ...st.vwapStyle, ...patch } }));
        }
      },

      setVrvpStyle: (patch) => {
        if (!isApplyingHistory) {
          const before: ChartStateSnapshot = { vrvpStyle: { ...get().vrvpStyle } };
          set((st) => ({ vrvpStyle: { ...st.vrvpStyle, ...patch } }));
          unifiedHistory.push({
            kind: "chartState",
            before,
            after: { vrvpStyle: { ...get().vrvpStyle } },
          });
        } else {
          set((st) => ({ vrvpStyle: { ...st.vrvpStyle, ...patch } }));
        }
      },

      setLogScale: (logScale) => {
        // Log and percentage/indexed-to-100 are mutually exclusive price-scale
        // modes in lightweight-charts, so enabling one clears the other.
        if (!isApplyingHistory) {
          const before: ChartStateSnapshot = {
            logScale: get().logScale,
            mainPriceScaleMode: get().mainPriceScaleMode,
          };
          const after: ChartStateSnapshot = { logScale, mainPriceScaleMode: "normal" };
          set(after);
          unifiedHistory.push({ kind: "chartState", before, after });
        } else {
          set({ logScale, mainPriceScaleMode: "normal" });
        }
      },
      setMainPriceScaleMode: (mainPriceScaleMode) => {
        if (!isApplyingHistory) {
          const before: ChartStateSnapshot = {
            mainPriceScaleMode: get().mainPriceScaleMode,
            logScale: get().logScale,
          };
          const after: ChartStateSnapshot = { mainPriceScaleMode, logScale: false };
          set(after);
          unifiedHistory.push({ kind: "chartState", before, after });
        } else {
          set({ mainPriceScaleMode, logScale: false });
        }
      },
      toggleMainPriceScaleInverted: () => {
        const mainPriceScaleInverted = !get().mainPriceScaleInverted;
        if (!isApplyingHistory) {
          const before: ChartStateSnapshot = { mainPriceScaleInverted: get().mainPriceScaleInverted };
          set({ mainPriceScaleInverted });
          unifiedHistory.push({
            kind: "chartState",
            before,
            after: { mainPriceScaleInverted },
          });
        } else {
          set({ mainPriceScaleInverted });
        }
      },

      setIndicatorLogScale: (key, v) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { indicatorLogScale: { ...s.indicatorLogScale } };
          set((st) => ({ indicatorLogScale: { ...st.indicatorLogScale, [key]: v } }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { indicatorLogScale: { ...after.indicatorLogScale } } });
        } else {
          set((st) => ({ indicatorLogScale: { ...st.indicatorLogScale, [key]: v } }));
        }
      },

      setVisibleBars: (visibleBars) => set({ visibleBars }),
      setPillsCollapsed: (pillsCollapsed) => set({ pillsCollapsed }),
      setSubPanesHidden: (subPanesHidden) => set({ subPanesHidden }),
      toggleSubPanesHidden: () => set((s) => ({ subPanesHidden: !s.subPanesHidden })),
      toggleMagnetMode: () => set((s) => ({ magnetMode: !s.magnetMode })),
      /** Picking a strength also turns the magnet on — that is what the click meant. */
      setMagnetStrength: (magnetStrength: MagnetStrength) =>
        set({ magnetStrength, magnetMode: true }),
      toggleMagnetIndicators: () =>
        set((s) => ({ magnetIndicators: !s.magnetIndicators })),
      setShowBarCountdown: (showBarCountdown) => set({ showBarCountdown }),
      setShowHighLowLines: (showHighLowLines) => set({ showHighLowLines }),

      setIndicatorOverlay: (key, target) => {
        if (!isApplyingHistory) {
          const s = get();
          const before: ChartStateSnapshot = { indicatorOverlays: { ...s.indicatorOverlays } };
          set((st) => ({ indicatorOverlays: { ...st.indicatorOverlays, [key]: target } }));
          const after = get();
          unifiedHistory.push({ kind: "chartState", before, after: { indicatorOverlays: { ...after.indicatorOverlays } } });
        } else {
          set((st) => ({ indicatorOverlays: { ...st.indicatorOverlays, [key]: target } }));
        }
      },

      setPaneZOrder: (host, order) =>
        set((st) => ({ paneZOrder: { ...st.paneZOrder, [host]: order } })),
      setMainPaneOrder: (mainPaneOrder) => set({ mainPaneOrder }),
      setPaneStretch: (paneStretch) => set({ paneStretch }),

      setPinnedTimeframes: (pinnedTimeframes) => set({ pinnedTimeframes }),
      toggleFavoriteTool: (t) =>
        set((s) => ({
          favoriteTools: s.favoriteTools.includes(t)
            ? s.favoriteTools.filter((x) => x !== t)
            : [...s.favoriteTools, t],
        })),
      setFavoriteTools: (favoriteTools) => set({ favoriteTools }),
      setFavoritesBarPos: (favoritesBarPos) => set({ favoritesBarPos }),
      setRightSidebarWidth: (width) =>
        set({ rightSidebarWidth: Math.min(900, Math.max(200, width)) }),
      setRightSidebarTab: (rightSidebarTab) => set({ rightSidebarTab }),

      applySnapshot: (snap) => {
        withoutHistory(() => {
          const patch: Partial<ChartState> = {};
          if (snap.indicators !== undefined) patch.indicators = snap.indicators;
          if (snap.hidden !== undefined) patch.hidden = snap.hidden;
          if (snap.config !== undefined) patch.config = snap.config;
          if (snap.userEMAs !== undefined) patch.userEMAs = snap.userEMAs;
          if (snap.adxStyle !== undefined) patch.adxStyle = snap.adxStyle;
          if (snap.squeezeStyle !== undefined) patch.squeezeStyle = snap.squeezeStyle;
          if (snap.vwapStyle !== undefined) patch.vwapStyle = snap.vwapStyle;
          if (snap.vrvpStyle !== undefined) patch.vrvpStyle = snap.vrvpStyle;
          if (snap.logScale !== undefined) patch.logScale = snap.logScale;
          if (snap.indicatorLogScale !== undefined) patch.indicatorLogScale = snap.indicatorLogScale;
          if (snap.indicatorOverlays !== undefined) patch.indicatorOverlays = snap.indicatorOverlays;
          set(patch as Partial<ChartState>);
        });
      },
      setToolDefault: (kind, patch) =>
        set((s) => ({
          toolDefaults: {
            ...s.toolDefaults,
            [kind]: { ...(s.toolDefaults[kind] as Record<string, unknown> ?? {}), ...patch },
          },
        })),
      clearToolDefault: (kind) =>
        set((s) => {
          const next = { ...s.toolDefaults };
          delete next[kind];
          return { toolDefaults: next };
        }),
      saveDrawingTemplate: (kind, name, style) =>
        set((s) => ({
          drawingTemplates: {
            ...s.drawingTemplates,
            [kind]: [...(s.drawingTemplates[kind] ?? []), { id: randomId(), name, style }],
          },
        })),
      saveIndicatorPreset: (key, name, values) =>
        set((s) => {
          const list = s.indicatorPresets[key] ?? [];
          // Saving under an existing name overwrites it rather than adding a twin.
          const clash = list.find((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
          const next = clash
            ? list.map((p) => (p === clash ? { ...p, name, values } : p))
            : [...list, { id: randomId(), name, values }];
          return { indicatorPresets: { ...s.indicatorPresets, [key]: next } };
        }),
      deleteIndicatorPreset: (key, presetId) =>
        set((s) => ({
          indicatorPresets: {
            ...s.indicatorPresets,
            [key]: (s.indicatorPresets[key] ?? []).filter((p) => p.id !== presetId),
          },
        })),
      deleteDrawingTemplate: (kind, templateId) =>
        set((s) => ({
          drawingTemplates: {
            ...s.drawingTemplates,
            [kind]: (s.drawingTemplates[kind] ?? []).filter((t) => t.id !== templateId),
          },
        })),
      ensureLayouts: () => {
        const st = get();
        if (st.savedLayouts.some((l) => l.id === st.activeLayoutId)) return;
        const now = Date.now();
        // An active id with no layout behind it (first run, or the open
        // layout deleted on another device): store the live state under it.
        const id = st.savedLayouts.length === 0 ? MAIN_LAYOUT_ID : st.activeLayoutId;
        set({
          activeLayoutId: id,
          savedLayouts: [
            ...st.savedLayouts,
            {
              id,
              name: uniqueLayoutName(st.savedLayouts.length === 0 ? "Main" : "Recovered", st.savedLayouts),
              updatedAt: now,
              lastUsedAt: now,
              state: captureLayoutState(st),
            },
          ],
        });
      },

      saveLayout: () => {
        get().ensureLayouts();
        const st = get();
        const now = Date.now();
        set({
          savedLayouts: st.savedLayouts.map((l) =>
            l.id === st.activeLayoutId
              ? { ...l, state: captureLayoutState(st), updatedAt: now, lastUsedAt: now }
              : l,
          ),
        });
      },

      applyOpenLayout: () => {
        const st = get();
        const open = st.savedLayouts.find((l) => l.id === st.activeLayoutId);
        if (!open) return;
        const defaults = useChartStore.getInitialState();
        withoutHistory(() => {
          set(applyLayoutState(withLayoutDefaults(open.state, defaults), defaults));
          set((cur) => ({
            savedLayouts: cur.savedLayouts.map((l) =>
              l.id === cur.activeLayoutId ? { ...l, state: captureLayoutState(cur) } : l,
            ),
          }));
        });
        unifiedHistory.clear();
      },

      switchLayout: (id, opts) => {
        get().ensureLayouts();
        const st = get();
        const target = st.savedLayouts.find((l) => l.id === id);
        if (!target || id === st.activeLayoutId) return;
        if (opts?.saveCurrent ?? st.layoutAutosave) get().saveLayout();
        const now = Date.now();
        withoutHistory(() => {
          set(() => ({
            ...applyLayoutState(
              withLayoutDefaults(target.state, useChartStore.getInitialState()),
              useChartStore.getInitialState(),
            ),
            activeLayoutId: id,
          }));
          // Store the layout as it was applied (defaults filled in, panes
          // reconciled), or the menu would read that normalisation as an edit.
          set((cur) => ({
            savedLayouts: cur.savedLayouts.map((l) =>
              l.id === id ? { ...l, lastUsedAt: now, state: captureLayoutState(cur) } : l,
            ),
          }));
        });
        // Undo across workspaces would replay one layout's edits onto another.
        unifiedHistory.clear();
      },

      createLayout: (name, opts) => {
        get().ensureLayouts();
        const st = get();
        const defaults = useChartStore.getInitialState();
        const id = randomId();
        const now = Date.now();
        const state = captureLayoutState({
          ...defaults,
          // A blank layout, but on the chart you were looking at.
          symbol: st.symbol,
          timeframe: st.timeframe,
          layout: DEFAULT_LAYOUT,
          panes: [{ id: "p1", symbol: st.symbol, timeframe: st.timeframe }],
          activePaneId: "p1",
          userEMAs: defaults.userEMAs.map((e) => ({ ...e, id: randomId() })),
        });
        set({
          savedLayouts: [
            ...st.savedLayouts,
            { id, name: uniqueLayoutName(name, st.savedLayouts), updatedAt: now, lastUsedAt: now, state },
          ],
        });
        get().switchLayout(id, opts);
        return id;
      },

      copyLayout: (name) => {
        get().ensureLayouts();
        const st = get();
        const id = randomId();
        const now = Date.now();
        set({
          savedLayouts: [
            ...st.savedLayouts,
            {
              id,
              name: uniqueLayoutName(name, st.savedLayouts),
              updatedAt: now,
              lastUsedAt: now,
              state: captureLayoutState(st),
            },
          ],
        });
        // The copy is taken from the live state, so the open layout keeps its
        // own unsaved edits only if autosave would have kept them anyway.
        get().switchLayout(id);
        return id;
      },

      renameLayout: (id, name) => {
        const clean = name.trim();
        if (!clean) return;
        set((st) => ({
          savedLayouts: st.savedLayouts.map((l) =>
            l.id === id ? { ...l, name: clean, updatedAt: Date.now() } : l,
          ),
        }));
      },

      deleteLayout: (id) =>
        set((st) => {
          // The open layout cannot go: the chart has to be showing one.
          if (id === st.activeLayoutId || !st.savedLayouts.some((l) => l.id === id)) return {};
          return {
            savedLayouts: st.savedLayouts.filter((l) => l.id !== id),
            deletedLayoutIds: [...st.deletedLayoutIds, id],
          };
        }),

      setLayoutIcon: (id, icon) =>
        set((st) => ({
          savedLayouts: st.savedLayouts.map((l) =>
            l.id === id ? { ...l, icon, updatedAt: Date.now() } : l,
          ),
        })),

      toggleLayoutStar: (id) =>
        set((st) => ({
          savedLayouts: st.savedLayouts.map((l) =>
            l.id === id ? { ...l, starred: !l.starred, updatedAt: Date.now() } : l,
          ),
        })),

      setLayoutAutosave: (layoutAutosave) => {
        set({ layoutAutosave });
        if (layoutAutosave) get().saveLayout();
      },

      createWatchlist: (name) => {
        const id = randomId();
        set((state) => ({
          watchlists: [...state.watchlists, { id, name, items: [] }],
          activeWatchlistId: id,
        }));
        return id;
      },
      renameWatchlist: (id, name) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) =>
            w.id === id ? { ...w, name } : w,
          ),
        })),
      setWatchlistIcon: (id, icon) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) =>
            w.id === id ? { ...w, icon: icon || undefined } : w,
          ),
        })),
      deleteWatchlist: (id) =>
        set((state) => {
          if (state.watchlists.length <= 1) return state;
          const next = state.watchlists.filter((w) => w.id !== id);
          return {
            watchlists: next,
            deletedWatchlistIds: [...state.deletedWatchlistIds, id].slice(-200),
            activeWatchlistId:
              state.activeWatchlistId === id
                ? next[0].id
                : state.activeWatchlistId,
          };
        }),
      duplicateWatchlist: (id) => {
        const source = get().watchlists.find((w) => w.id === id);
        if (!source) return undefined;
        const newId = randomId();
        set((state) => ({
          watchlists: [
            ...state.watchlists,
            {
              id: newId,
              name: `${source.name} copy`,
              icon: source.icon,
              // Fresh ids so the copy doesn't share item identity with the
              // original (e.g. drag/reorder or the insert-after-this-row
              // cursor could otherwise cross-reference the wrong list).
              items: source.items.map((i) => ({ ...i, id: randomId() })),
            },
          ],
          activeWatchlistId: newId,
        }));
        return newId;
      },
      clearWatchlistItems: (id) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) =>
            w.id === id ? { ...w, items: [] } : w,
          ),
        })),
      setActiveWatchlist: (id) => set({ activeWatchlistId: id }),
      addSymbolToWatchlist: (watchlistId, symbol) =>
        set((state) => {
          // A symbol added right after a right-clicked row lands there instead
          // of at the bottom; picking several in a row keeps chaining off the
          // last one added, so a batch stays together where it was started.
          const afterId = state.symbolDialogInsertAfterId;
          const newId = randomId();
          let inserted = false;
          const watchlists = state.watchlists.map((w) => {
            if (w.id !== watchlistId) return w;
            if (w.items.some((i) => i.type === "symbol" && i.value === symbol)) {
              return w;
            }
            inserted = true;
            const newItem: WatchlistItem = { id: newId, type: "symbol", value: symbol };
            const idx = afterId ? w.items.findIndex((i) => i.id === afterId) : -1;
            if (idx === -1) return { ...w, items: [...w.items, newItem] };
            return {
              ...w,
              items: [...w.items.slice(0, idx + 1), newItem, ...w.items.slice(idx + 1)],
            };
          });
          return {
            watchlists,
            symbolDialogInsertAfterId:
              inserted && afterId ? newId : state.symbolDialogInsertAfterId,
          };
        }),
      addLabelToWatchlist: (watchlistId, label, beforeId) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) => {
            if (w.id !== watchlistId) return w;
            const newItem: WatchlistItem = {
              id: randomId(),
              type: "label",
              value: label,
            };
            if (!beforeId) {
              return { ...w, items: [...w.items, newItem] };
            }
            const idx = w.items.findIndex((i) => i.id === beforeId);
            if (idx === -1) return { ...w, items: [...w.items, newItem] };
            return {
              ...w,
              items: [...w.items.slice(0, idx), newItem, ...w.items.slice(idx)],
            };
          }),
        })),
      removeWatchlistItem: (watchlistId, itemId) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) =>
            w.id === watchlistId
              ? { ...w, items: w.items.filter((i) => i.id !== itemId) }
              : w,
          ),
        })),
      removeWatchlistItems: (watchlistId, itemIds) =>
        set((state) => {
          const ids = new Set(itemIds);
          return {
            watchlists: state.watchlists.map((w) =>
              w.id === watchlistId
                ? { ...w, items: w.items.filter((i) => !ids.has(i.id)) }
                : w,
            ),
          };
        }),
      setWatchlistItemsFlag: (watchlistId, itemIds, color) =>
        set((state) => {
          const ids = new Set(itemIds);
          return {
            watchlists: state.watchlists.map((w) =>
              w.id === watchlistId
                ? {
                    ...w,
                    items: w.items.map((i) =>
                      ids.has(i.id) && i.type === "symbol"
                        ? { ...i, flagColor: color ?? undefined }
                        : i,
                    ),
                  }
                : w,
            ),
          };
        }),
      moveWatchlistItemToList: (fromId, toId, itemId) =>
        set((state) => {
          if (fromId === toId) return state;
          const from = state.watchlists.find((w) => w.id === fromId);
          const item = from?.items.find((i) => i.id === itemId);
          if (!from || !item || item.type !== "symbol") return state;
          return {
            watchlists: state.watchlists.map((w) => {
              if (w.id === fromId) {
                return { ...w, items: w.items.filter((i) => i.id !== itemId) };
              }
              if (w.id === toId) {
                // Skip if already present in the destination list.
                if (w.items.some((i) => i.type === "symbol" && i.value === item.value)) {
                  return w;
                }
                return { ...w, items: [...w.items, item] };
              }
              return w;
            }),
          };
        }),
      setLastFlagColor: (lastFlagColor) => set({ lastFlagColor }),
      setWatchlistItemFlag: (watchlistId, itemId, color) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) =>
            w.id === watchlistId
              ? {
                  ...w,
                  items: w.items.map((i) =>
                    i.id === itemId && i.type === "symbol"
                      ? { ...i, flagColor: color ?? undefined }
                      : i,
                  ),
                }
              : w,
          ),
        })),
      reorderWatchlistItems: (watchlistId, fromId, toId) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) => {
            if (w.id !== watchlistId) return w;
            const from = w.items.findIndex((i) => i.id === fromId);
            const to = w.items.findIndex((i) => i.id === toId);
            if (from === -1 || to === -1 || from === to) return w;

            // A label is the parent of every symbol below it (up to the next
            // label), so dragging the label carries that whole block along
            // instead of leaving its symbols orphaned under the old section.
            const dragged = w.items[from];
            let blockLen = 1;
            if (dragged.type === "label") {
              while (
                from + blockLen < w.items.length &&
                w.items[from + blockLen].type !== "label"
              ) {
                blockLen++;
              }
            }
            if (to >= from && to < from + blockLen) return w; // dropped inside own block

            const block = w.items.slice(from, from + blockLen);
            const rest = [...w.items.slice(0, from), ...w.items.slice(from + blockLen)];
            const insertAt = rest.findIndex((i) => i.id === toId);
            const at = from < to ? insertAt + 1 : insertAt;
            rest.splice(at, 0, ...block);
            return { ...w, items: rest };
          }),
        })),
      renameWatchlistItem: (watchlistId, itemId, value) =>
        set((state) => ({
          watchlists: state.watchlists.map((w) =>
            w.id === watchlistId
              ? {
                  ...w,
                  items: w.items.map((i) =>
                    i.id === itemId ? { ...i, value } : i,
                  ),
                }
              : w,
          ),
        })),
      setWatchlistSort: (watchlistSort) => set({ watchlistSort }),
      toggleWatchlistLabelCollapsed: (labelId) =>
        set((state) => {
          const has = state.watchlistCollapsedLabels.includes(labelId);
          return {
            watchlistCollapsedLabels: has
              ? state.watchlistCollapsedLabels.filter((id) => id !== labelId)
              : [...state.watchlistCollapsedLabels, labelId],
          };
        }),
      setChartColors: (patch) =>
        set((s) => ({ chartColors: { ...s.chartColors, ...patch } })),
      setTool: (tool) => set({ tool }),
      setSymbolDialogOpen: (symbolDialogOpen) => set({ symbolDialogOpen }),
      setSymbolDialogInitialQuery: (symbolDialogInitialQuery) => set({ symbolDialogInitialQuery }),
      setSymbolDialogInsertAfterId: (symbolDialogInsertAfterId) => set({ symbolDialogInsertAfterId }),
      setSettingsTarget: (settingsTarget) => set({ settingsTarget }),
      setChartSettingsOpen: (chartSettingsOpen) => set({ chartSettingsOpen }),
      openAlertDialog: (price) =>
        set({ alertDialogOpen: true, alertDialogPrice: price ?? null, alertDialogEditId: null }),
      openEditAlertDialog: (alertId) =>
        set({ alertDialogOpen: true, alertDialogPrice: null, alertDialogEditId: alertId }),
      closeAlertDialog: () =>
        set({ alertDialogOpen: false, alertDialogPrice: null, alertDialogEditId: null }),
      setCurrentLivePrice: (currentLivePrice) => set({ currentLivePrice }),
    }),
    {
      name: "tv-gratis-chart-state",
      version: 7,
      migrate: (persisted, fromVersion) => {
        const p = persisted as Record<string, unknown>;
        if (fromVersion < 3 && Array.isArray(p.watchlist)) {
          const id = randomId();
          p.watchlists = [
            {
              id,
              name: "Default",
              items: (p.watchlist as string[]).map((sym) => ({
                id: randomId(),
                type: "symbol",
                value: sym,
              })),
            },
          ];
          p.activeWatchlistId = id;
          delete p.watchlist;
        }
        // v4: fill in adxKeyLevel and showKeyLevel defaults for users who persisted
        // state before these fields were added (they'd be undefined otherwise).
        // Also reset keyLevelColor from old gray to white so it's visible on dark bg.
        if (fromVersion < 4) {
          const cfg = p.config as Record<string, unknown> | undefined;
          if (cfg && cfg.adxKeyLevel === undefined) cfg.adxKeyLevel = 23;
          const adxStyle = p.adxStyle as Record<string, unknown> | undefined;
          if (adxStyle && adxStyle.showKeyLevel === undefined) adxStyle.showKeyLevel = true;
          if (adxStyle && adxStyle.keyLevelColor === "#787b86") adxStyle.keyLevelColor = "#ffffff";
        }
        // v7: the candle palette moved to purple. Applied to whatever is
        // stored, not only to an untouched teal/red set — v6 did the latter
        // and so reached nobody who had ever opened the colour pickers.
        if (fromVersion < 7 && p.chartColors) {
          p.chartColors = applyCandlePalette(
            p.chartColors as Record<string, string>,
          );
        }
        return p;
      },
      /**
       * Deep-merge `config` instead of letting the stored copy replace it.
       *
       * Zustand's default merge is shallow *at the top level*: `config` is one
       * key, so a persisted `config` object overwrites `DEFAULT_CONFIG` whole.
       * Any field added to `IndicatorConfig` later therefore arrives as
       * `undefined` for every existing user — and it fails silently, because
       * `undefined` flows into a calculation or a chart option instead of
       * throwing. That is exactly how `adxKeyLevel` broke (patched per-key in
       * the v4 migration below) and how the RSI zones shipped filling the
       * whole pane: `baseValue: { price: undefined }`.
       *
       * Doing it here rather than in `migrate` covers every rehydrate, not
       * just the ones that cross a version bump, so the next field added to
       * `IndicatorConfig` needs no migration at all.
       */
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ChartState>;
        const merged = {
          ...current,
          ...p,
          config: { ...DEFAULT_CONFIG, ...(p.config ?? {}) },
          // A nested style added later must not arrive as a partial object.
          vrvpStyle: { ...DEFAULT_VRVP_STYLE, ...(p.vrvpStyle ?? {}) },
          keyLevels: withKeyLevelDefaults(p.keyLevels),
        };
        /*
         * Panes are reconciled against the layout rather than trusted, and
         * from `p` rather than from `merged`.
         *
         * `merged` is the defaults with the persisted state laid over the top,
         * so for anyone who has no saved panes — everyone who used the app
         * before layouts existed — `merged.panes` is the *default* pane,
         * BTCUSDT. Seeding from that would hand it to them and then, through
         * the mirror below, overwrite the symbol they actually had persisted.
         * The question here is "what did this user save?", and only `p` can
         * answer it. The pane list is also the one piece of persisted state
         * whose *length* has to agree with another field, and a layout saved
         * on one device can arrive at a build that no longer has it.
         */
        const layout: LayoutKind = p.layout ?? DEFAULT_LAYOUT;
        const panes = reconcilePanes(layout, p.panes, merged.symbol, merged.timeframe);
        const activePaneId = resolveActivePane(panes, p.activePaneId);
        const active = panes.find((x) => x.id === activePaneId)!;
        return {
          ...merged,
          layout,
          panes,
          activePaneId,
          // The top-level pair always *is* the active pane's.
          symbol: active.symbol,
          timeframe: active.timeframe,
        };
      },
      partialize: (s) => ({
        symbol: s.symbol,
        timeframe: s.timeframe,
        indicators: s.indicators,
        hidden: s.hidden,
        config: s.config,
        userEMAs: s.userEMAs,
        adxStyle: s.adxStyle,
        keyLevels: s.keyLevels,
        squeezeStyle: s.squeezeStyle,
        vwapStyle: s.vwapStyle,
        vrvpStyle: s.vrvpStyle,
        logScale: s.logScale,
        indicatorLogScale: s.indicatorLogScale,
        mainPriceScaleMode: s.mainPriceScaleMode,
        mainPriceScaleInverted: s.mainPriceScaleInverted,
        visibleBars: s.visibleBars,
        pillsCollapsed: s.pillsCollapsed,
        subPanesHidden: s.subPanesHidden,
        magnetMode: s.magnetMode,
        magnetStrength: s.magnetStrength,
        magnetIndicators: s.magnetIndicators,
        showBarCountdown: s.showBarCountdown,
        showHighLowLines: s.showHighLowLines,
        indicatorOverlays: s.indicatorOverlays,
        paneZOrder: s.paneZOrder,
        paneStretch: s.paneStretch,
        mainPaneOrder: s.mainPaneOrder,
        pinnedTimeframes: s.pinnedTimeframes,
        favoriteTools: s.favoriteTools,
        favoritesBarPos: s.favoritesBarPos,
        rightSidebarWidth: s.rightSidebarWidth,
        rightSidebarTab: s.rightSidebarTab,
        toolDefaults: s.toolDefaults,
        drawingTemplates: s.drawingTemplates,
        indicatorPresets: s.indicatorPresets,
        savedLayouts: s.savedLayouts,
        activeLayoutId: s.activeLayoutId,
        deletedLayoutIds: s.deletedLayoutIds,
        layoutAutosave: s.layoutAutosave,
        watchlists: s.watchlists,
        activeWatchlistId: s.activeWatchlistId,
        deletedWatchlistIds: s.deletedWatchlistIds,
        watchlistSort: s.watchlistSort,
        watchlistCollapsedLabels: s.watchlistCollapsedLabels,
        lastFlagColor: s.lastFlagColor,
        chartColors: s.chartColors,
        layout: s.layout,
        panes: s.panes,
        activePaneId: s.activePaneId,
      }),
    },
  ),
);

/*
 * Every local edit of a watchlist stamps the lists it changed with
 * `updatedAt`, so the cloud sync can tell the copy edited last from a stale
 * one (`mergeWatchlists`). Done here, once, rather than in each of the dozen
 * actions that touch a list. Rehydration is not an edit (the persist write
 * runs before `hasHydrated` turns true), and lists from the cloud go through
 * `applyRemoteWatchlists`, which carries their own stamps.
 */
let applyingRemoteWatchlists = false;

export function applyRemoteWatchlists(patch: Pick<ChartState, "watchlists" | "activeWatchlistId" | "deletedWatchlistIds">): void {
  applyingRemoteWatchlists = true;
  try {
    useChartStore.setState(patch);
  } finally {
    applyingRemoteWatchlists = false;
  }
}

useChartStore.subscribe((s, prev) => {
  if (applyingRemoteWatchlists || s.watchlists === prev.watchlists) return;
  if (!useChartStore.persist?.hasHydrated?.()) return;
  const stamped = stampChangedLists(prev.watchlists, s.watchlists, Date.now());
  if (stamped) applyRemoteWatchlists({ watchlists: stamped, activeWatchlistId: s.activeWatchlistId, deletedWatchlistIds: s.deletedWatchlistIds });
});
