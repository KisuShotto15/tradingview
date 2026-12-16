import {
  PriceScaleMode,
  type AutoscaleInfoProvider,
  type IChartApiBase,
  type ISeriesApi,
  type SeriesType,
} from "lightweight-charts";
import {
  SMOOTH_AUTOSCALE_MS,
  newSmoothRangeState,
  stepSmoothRange,
} from "@/lib/chart/smooth-autoscale";

/** How long `snapSmoothAutoscale` turns the easing off. */
const SNAP_WINDOW_MS = 400;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyChart = IChartApiBase<any>;

const snapUntil = new WeakMap<AnyChart, { until: number }>();

/**
 * Make the price scales of `chart` glide to their new auto range instead of
 * jumping (see `smooth-autoscale.ts`). Call before the first `addSeries`:
 * every series added afterwards has its autoscale provider wrapped, including
 * one passed later through `applyOptions`.
 *
 * Only auto scale is touched. A scale dragged or wheeled by hand has auto
 * scale off, and the library does not ask the providers then.
 */
export function installSmoothAutoscale(chart: AnyChart): void {
  const snap = { until: -Infinity };
  snapUntil.set(chart, snap);
  const reduced =
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const duration = reduced ? 0 : SMOOTH_AUTOSCALE_MS;

  // The library recomputes auto scale on every light redraw, so one empty
  // `applyOptions` per frame drives the animation. Queued as a microtask: the
  // providers run inside a redraw, and invalidating from there would re-enter.
  let kick: ISeriesApi<SeriesType> | null = null;
  const requestFrame = (s: ISeriesApi<SeriesType>) => {
    if (kick) return;
    kick = s;
    queueMicrotask(() => {
      const k = kick;
      kick = null;
      try {
        k?.applyOptions({});
      } catch {
        // series removed since
      }
    });
  };

  // The library's own reset (double click on a price axis) hands a scale
  // that was set by hand back to auto: fit it at once, as before.
  chart.chartElement().addEventListener("dblclick", () => snapSmoothAutoscale(chart), { capture: true });

  const wrappers = new WeakSet<AutoscaleInfoProvider>();
  const addSeries = chart.addSeries.bind(chart);
  chart.addSeries = ((definition, options, paneIndex) => {
    const state = newSmoothRangeState();
    let series: ISeriesApi<SeriesType> | null = null;
    const wrap = (inner: AutoscaleInfoProvider | undefined): AutoscaleInfoProvider => {
      if (inner && wrappers.has(inner)) return inner;
      const provider: AutoscaleInfoProvider = (base) => {
        const info = inner ? inner(base) : base();
        const now = performance.now();
        const { range, animating } = stepSmoothRange(state, info?.priceRange ?? null, now, {
          duration,
          snap: now < snap.until,
          log: () => series?.priceScale().options().mode === PriceScaleMode.Logarithmic,
        });
        if (animating && series) requestFrame(series);
        return info && range ? { ...info, priceRange: range } : info;
      };
      wrappers.add(provider);
      return provider;
    };
    const opts = (options ?? {}) as { autoscaleInfoProvider?: AutoscaleInfoProvider };
    const s = addSeries(definition, { ...opts, autoscaleInfoProvider: wrap(opts.autoscaleInfoProvider) }, paneIndex);
    series = s as unknown as ISeriesApi<SeriesType>;
    const applyOptions = s.applyOptions.bind(s);
    s.applyOptions = ((o: { autoscaleInfoProvider?: AutoscaleInfoProvider }) =>
      applyOptions(
        o && typeof o.autoscaleInfoProvider === "function"
          ? { ...o, autoscaleInfoProvider: wrap(o.autoscaleInfoProvider) }
          : o,
      )) as typeof s.applyOptions;
    return s;
  }) as typeof chart.addSeries;
}

/**
 * Fit the auto scales of `chart` at once for a moment: a new symbol or
 * timeframe, or a scale handed back to auto. Easing there would start from a
 * range that has nothing to do with what is on screen, and a load that turns
 * auto scale off again two frames later would freeze it halfway.
 */
export function snapSmoothAutoscale(chart: AnyChart | null | undefined): void {
  const snap = chart ? snapUntil.get(chart) : undefined;
  if (snap) snap.until = performance.now() + SNAP_WINDOW_MS;
}
