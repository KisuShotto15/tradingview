export interface MeasurePoint {
  time: number;
  price: number;
}
export interface MeasureState {
  phase: "idle" | "placing" | "done";
  a: MeasurePoint | null;
  b: MeasurePoint | null;
}
export const INITIAL_MEASURE: MeasureState = { phase: "idle", a: null, b: null };




// Tools whose second point snaps to a horizontal/vertical axis while Shift is held.
export const AXIS_CONSTRAIN_TOOLS = new Set<string>(["trendline", "ray", "arrow"]);


// Shared row style for the chart right-click context menu.
export const MENU_ITEM_CLS =
  "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-tv-text hover:bg-tv-panel-hover";

export interface HoverInfo {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  time: number;
  pct: number;
}

export interface LastValues {
  rsi?: number;
  stochRsiK?: number;
  stochRsiD?: number;
  macd?: number;
  macdSignal?: number;
  macdHist?: number;
  volume?: number;
}

/**
 * RSI pane palette.
 *
 * The pane is built entirely out of `BaselineSeries` rather than a custom SVG
 * overlay: a baseline series fills between its data and a `baseValue` with a
 * gradient, which is exactly the two things this design needs — a soft fill
 * where the line pushes past 70/30, and flat rectangles for the static bands
 * (fed a constant series, so the "fill" is a plain rectangle). Doing it with
 * series means the library handles pan, zoom and rescale; an overlay would
 * have to recompute geometry on every one of those.
 *
 * Reds and greens are the same ones the VWAP bands use, so the two studies
 * don't disagree about what "overbought" looks like.
 */
/**
 * How long past a bar's close the chart may go without its successor before
 * the data is treated as stale. Generous enough not to fire on a slow tick at
 * a bar boundary; short enough that a frozen chart repairs itself in seconds.
 */
export const STALE_BAR_GRACE_SEC = 30;
export const STALE_BAR_CHECK_MS = 5_000;
/**
 * How long the kline stream must have been silent before the stale-bar check
 * is believed. Both exchanges push the live bar at least every few seconds
 * while a market trades, so this is long past a slow frame and still far
 * inside the stale-bar grace.
 */
export const KLINE_QUIET_MS = 10_000;
/**
 * How often a trade may re-render this component with a new last price.
 * The chart's own series is updated every frame regardless; this only paces
 * the React render behind the legend and the price plate.
 */
export const PRICE_RENDER_MS = 100;
/** Floor between forced resubscriptions, so a stream that stays quiet for a
 *  real reason (a genuinely dead market, a blocked host) can't turn into a
 *  reconnect loop. */
export const RESUBSCRIBE_MIN_GAP_MS = 60_000;
/**
 * Most bars a stale chart will try to repair by splicing a tail in. Beyond
 * this the gap stops looking like a quiet feed and starts looking like a chart
 * that was left behind entirely, which only a full refetch fixes.
 */
export const MAX_SPLICE_BARS = 200;
/**
 * Floor between full 1000-bar refetches. The staleness check cannot tell "no
 * newer bar exists" from "a newer bar is missing", so on a thin symbol it goes
 * on firing however many times it is repaired — and a reload every five
 * seconds is the chart visibly rebuilding itself.
 */
export const FULL_REFETCH_MIN_GAP_MS = 60_000;


/**
 * Level lines of the RSI and Stoch RSI panes, in TradingView's style: its
 * `#787b86` grey in long dashes for the two bands, and the middle line the
 * same at half strength. Short 1px dashes, which these used to be, all but
 * disappear on a phone zoomed out.
 */
export const OSC_RAIL_COLOR = "#787b86";
export const OSC_MID_RAIL_COLOR = "rgba(120, 123, 134, 0.5)";
export const OSC_RAIL_STYLE = 3; // LineStyle.LargeDashed
/** Stoch RSI's 20..80 background, TradingView's blue at its own strength. */
export const STOCH_RSI_BAND_FILL = "rgba(33, 150, 243, 0.12)";

/**
 * Stochastic RSI pane constants.
 *
 * K/D use TradingView's own built-in colours rather than `INDICATOR_COLORS`,
 * which holds one colour per indicator and cannot express a two-line study.
 * The 20/80 rails are the conventional levels for this oscillator — not the
 * RSI's 30/70, because Stoch RSI spends most of its life pinned at the
 * extremes and 30/70 would flag almost every bar.
 */
export const STOCH_RSI_K_COLOR = "#2962ff";
export const STOCH_RSI_D_COLOR = "#ff6d00";
export const STOCH_RSI_OVERSOLD = 20;
export const STOCH_RSI_OVERBOUGHT = 80;

export interface PaneOffset {
  top: number;
  height: number;
}

export const RSI_LINE_COLOR = "#ffffff";
export const RSI_MA_COLOR = "#e3a33d";
/** Tint over the 30..70 middle, where the RSI is saying nothing in particular.
 *  TradingView's own RSI background, sampled off its app. */
export const RSI_BAND_FILL = "rgba(126, 87, 194, 0.12)";
/** Flat rectangles for the extreme zones. */
export const RSI_ZONE_UP_FILL = "rgba(229, 72, 77, 0.26)";
export const RSI_ZONE_DOWN_FILL = "rgba(47, 168, 79, 0.26)";
/** Gradient where the line itself leaves the 30..70 band: strong at the
 *  excursion's tip, fading to nothing at the level it crossed. */
export const RSI_SPIKE_UP_STRONG = "rgba(229, 72, 77, 0.95)";
export const RSI_SPIKE_UP_FADE = "rgba(229, 72, 77, 0.00)";
export const RSI_SPIKE_DOWN_STRONG = "rgba(47, 168, 79, 0.95)";
export const RSI_SPIKE_DOWN_FADE = "rgba(47, 168, 79, 0.00)";

/**
 * Bars of future time the replay's time axis carries past the playhead —
 * enough to fill a wide screen zoomed out, cheap to set (whitespace only).
 */
export const FUTURE_AXIS_BARS = 500;

/** Height of the desktop replay toolbar's strip under the chart. */
export const REPLAY_STRIP_PX = 44;

/** Duration of the "back to now" scroll, as lightweight-charts' own animation. */
export const LIVE_SCROLL_MS = 400;
