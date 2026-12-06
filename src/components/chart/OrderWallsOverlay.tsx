"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { Candle } from "@/lib/binance/types";
import { BASE_STEP, COLUMN_MS, wallsFeed, type WallsState } from "@/lib/orderbook/walls-feed";
import {
  bucketOf,
  columnCells,
  displayStep,
  intensity,
  logicalAt,
  qtyLabel,
  rampColor,
  type WallColumn,
} from "@/lib/orderbook/walls";

export interface WallsOptions {
  minQty: number;
  maxQty: number;
  history: boolean;
  profile: boolean;
  labels: boolean;
  hidden: boolean;
}

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const FONT = "JetBrains Mono, ui-monospace, monospace";
/** Minimum height of a heatmap row, in CSS pixels: room for a size label. */
const ROW_PX = 14;
const ASK = [229, 72, 77];
const BID = [38, 166, 154];

/**
 * The order-walls indicator: Binance spot's resting limit orders drawn as a
 * heatmap over time (where each wall stood, coloured by its size) behind the
 * candles, plus the book as it is now as a histogram pinned to the plot's
 * right edge, asks red above and bids green below.
 *
 * A series primitive rather than an HTML canvas over the chart: its heatmap
 * view is `zOrder: "bottom"`, so the candles are drawn over it, which no
 * overlay can do, and the library repaints it with every pan, zoom and axis
 * drag. The heatmap is cached in an offscreen canvas keyed on everything it
 * depends on, so a tick that only moves the live candle costs one drawImage.
 */
class WallsPrimitive implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time, SeriesType> | null = null;
  state: WallsState | null = null;
  opts: WallsOptions;
  tfSec = 300;
  private cache: HTMLCanvasElement | null = null;
  private cacheKey = "";
  private barTimes: number[] = [];
  private barKey = "";
  private readonly views: IPrimitivePaneView[];

  private candlesRef: MutableRefObject<Candle[]>;

  constructor(candlesRef: MutableRefObject<Candle[]>, opts: WallsOptions) {
    this.candlesRef = candlesRef;
    this.opts = opts;
    const heat: IPrimitivePaneRenderer = { draw: (t) => this.drawHeat(t) };
    const profile: IPrimitivePaneRenderer = { draw: (t) => this.drawProfile(t) };
    this.views = [
      { zOrder: (): PrimitivePaneViewZOrder => "bottom", renderer: () => heat },
      { zOrder: (): PrimitivePaneViewZOrder => "top", renderer: () => profile },
    ];
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.param = param;
  }

  detached(): void {
    this.param = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  requestUpdate(): void {
    this.param?.requestUpdate();
  }

  private times(): number[] {
    const c = this.candlesRef.current;
    const key = `${c.length}|${c[0]?.time}|${c[c.length - 1]?.time}`;
    if (key !== this.barKey) {
      this.barKey = key;
      this.barTimes = c.map((b) => b.time as number);
    }
    return this.barTimes;
  }

  private xAt(tMs: number): number | null {
    const l = logicalAt(this.times(), this.tfSec, tMs);
    if (l === null || !this.param) return null;
    // logicalToCoordinate answers 0 for a fractional index, so interpolate
    // between the two whole ones around it.
    const ts = this.param.chart.timeScale();
    const i = Math.floor(l);
    const a = ts.logicalToCoordinate(i as Logical);
    const b = ts.logicalToCoordinate((i + 1) as Logical);
    if (a === null || b === null) return null;
    return a + (b - a) * (l - i);
  }

  /** Display bucket for the current zoom: at least 3px a row. */
  private step(series: ISeriesApi<SeriesType>): number {
    const s = this.state;
    const c = this.candlesRef.current;
    const ref = s?.mid ?? c[c.length - 1]?.close ?? 0;
    const span = BASE_STEP * 100;
    const y0 = series.priceToCoordinate(ref);
    const y1 = series.priceToCoordinate(ref + span);
    if (y0 === null || y1 === null) return BASE_STEP;
    // Rows tall enough to carry their size: a zone grows as the chart zooms
    // out rather than shrinking to a hairline with no number on it.
    return displayStep(BASE_STEP, Math.abs(y0 - y1) / span, ROW_PX);
  }

  private drawHeat(target: Target): void {
    const s = this.state;
    const p = this.param;
    if (!s || !p || this.opts.hidden || !this.opts.history) return;
    const series = p.series;
    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hpr, verticalPixelRatio: vpr }) => {
      const W = bitmapSize.width;
      const H = bitmapSize.height;
      const range = p.chart.timeScale().getVisibleLogicalRange();
      const yA = series.priceToCoordinate(60000);
      const yB = series.priceToCoordinate(70000);
      const step = this.step(series);
      const o = this.opts;
      const key = [W, H, range?.from, range?.to, yA, yB, s.version, step, this.barKey, this.tfSec, o.minQty, o.maxQty, o.labels].join("|");
      if (key !== this.cacheKey || !this.cache) {
        this.cacheKey = key;
        if (!this.cache) this.cache = document.createElement("canvas");
        const cv = this.cache;
        if (cv.width !== W || cv.height !== H) {
          cv.width = W;
          cv.height = H;
        }
        const c2 = cv.getContext("2d");
        if (!c2) return;
        c2.clearRect(0, 0, W, H);
        this.paintHeat(c2, s, step, W / hpr, H / vpr, hpr, vpr);
      }
      ctx.drawImage(this.cache, 0, 0);
    });
  }

  private paintHeat(
    ctx: CanvasRenderingContext2D,
    s: WallsState,
    step: number,
    w: number,
    h: number,
    hpr: number,
    vpr: number,
  ): void {
    const series = this.param!.series;
    const now = Date.now();
    const live: WallColumn = { t: now, bids: flatten(s.bids), asks: flatten(s.asks) };
    const cols = [...s.history, live];
    const priceTop = series.coordinateToPrice(0);
    const priceBot = series.coordinateToPrice(h);
    const pMax = priceTop === null ? Infinity : Math.max(priceTop, priceBot ?? -Infinity);
    const pMin = priceBot === null ? -Infinity : Math.min(priceBot, priceTop ?? Infinity);
    const { minQty, maxQty, labels } = this.opts;
    ctx.font = `${Math.round(10 * vpr)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // A wall usually sits at the same price for many columns, each a pixel or
    // two wide: labelling a column would never fit a number. So a row's cells
    // are joined into runs while the size holds (within 15%), and each run
    // gets one label, centred, once it is wide enough to carry it.
    interface Run { x0: number; x1: number; q0: number; q: number; top: number; ch: number }
    const runs = new Map<number, Run>();
    const flush = (r: Run) => {
      if (!labels || r.ch < 11) return;
      const text = qtyLabel(r.q);
      const tw = ctx.measureText(text).width / hpr;
      if (r.x1 - r.x0 < tw + 6) return;
      const k = intensity(r.q, minQty, maxQty);
      ctx.fillStyle = k > 0.6 ? "rgba(0, 0, 0, 0.8)" : "rgba(255, 255, 255, 0.85)";
      ctx.fillText(text, ((r.x0 + r.x1) / 2) * hpr, (r.top + r.ch / 2) * vpr);
    };

    let drawnUntil = -Infinity;
    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      const x0 = this.xAt(col.t);
      if (x0 === null) continue;
      let x1: number | null;
      if (i === cols.length - 1) {
        x1 = x0 + 3;
      } else {
        const next = cols[i + 1];
        const end = next.t - col.t > 3 * COLUMN_MS ? col.t + COLUMN_MS : next.t;
        x1 = this.xAt(end);
      }
      if (x1 === null || x1 <= drawnUntil || x1 < 0) continue;
      if (x0 > w) break;
      const left = Math.max(x0, drawnUntil, 0);
      const right = Math.min(x1, w);
      drawnUntil = x1;
      if (right - left <= 0) continue;
      // Whole device pixels from shared edges, so neighbouring columns meet
      // exactly instead of leaving hairline gaps that stripe the row.
      const px0 = Math.round(left * hpr);
      const pxW = Math.max(1, Math.round(right * hpr) - px0);
      const seen = new Set<number>();
      for (const [b, q] of columnCells(col, step, minQty)) {
        if (b > pMax || b + step < pMin) continue;
        const yTop = series.priceToCoordinate(b + step);
        const yBot = series.priceToCoordinate(b);
        if (yTop === null || yBot === null) continue;
        const top = Math.min(yTop, yBot);
        const ch = Math.max(1, Math.abs(yBot - yTop));
        const k = intensity(q, minQty, maxQty);
        ctx.fillStyle = rampColor(k, 0.35 + 0.5 * k);
        const py0 = Math.round(top * vpr);
        ctx.fillRect(px0, py0, pxW, Math.max(1, Math.round((top + ch) * vpr) - py0));
        seen.add(b);
        const run = runs.get(b);
        if (run && run.x1 >= left - 1 && Math.abs(q - run.q0) <= run.q0 * 0.15) {
          run.x1 = right;
          run.q = q;
        } else {
          if (run) flush(run);
          runs.set(b, { x0: left, x1: right, q0: q, q, top, ch });
        }
      }
      for (const [b, run] of runs) {
        if (!seen.has(b)) {
          flush(run);
          runs.delete(b);
        }
      }
    }
    for (const run of runs.values()) flush(run);
  }

  private drawProfile(target: Target): void {
    const s = this.state;
    const p = this.param;
    if (!s || !p || this.opts.hidden || !this.opts.profile) return;
    const series = p.series;
    const step = this.step(series);
    const { minQty, labels } = this.opts;
    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hpr, verticalPixelRatio: vpr }) => {
      const w = bitmapSize.width / hpr;
      const h = bitmapSize.height / vpr;
      const priceTop = series.coordinateToPrice(0);
      const priceBot = series.coordinateToPrice(h);
      if (priceTop === null || priceBot === null) return;
      const lo = Math.min(priceTop, priceBot);
      const hi = Math.max(priceTop, priceBot);
      const rows: Array<[number, number, number[]]> = [];
      let max = 0;
      for (const [side, color] of [
        [s.asks, ASK],
        [s.bids, BID],
      ] as const) {
        const agg = new Map<number, number>();
        for (const [b, q] of side) {
          if (b + BASE_STEP < lo || b > hi) continue;
          const d = bucketOf(b, step);
          agg.set(d, (agg.get(d) ?? 0) + q);
        }
        for (const [b, q] of agg) {
          rows.push([b, q, color]);
          if (q > max) max = q;
        }
      }
      if (max <= 0) return;
      const maxW = Math.min(220, w * 0.18);
      ctx.font = `${Math.round(10 * vpr)}px ${FONT}`;
      ctx.textBaseline = "middle";
      for (const [b, q, c] of rows) {
        const yTop = series.priceToCoordinate(b + step);
        const yBot = series.priceToCoordinate(b);
        if (yTop === null || yBot === null) continue;
        let top = Math.min(yTop, yBot);
        let rh = Math.abs(yBot - yTop);
        if (rh > 2.5) {
          top += 0.5;
          rh -= 1;
        }
        rh = Math.max(rh, 1);
        const len = Math.max(1, (q / max) * maxW);
        const wall = q >= minQty;
        ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${wall ? 0.85 : 0.35})`;
        ctx.fillRect(Math.round((w - len) * hpr), Math.round(top * vpr), Math.round(len * hpr), Math.max(1, Math.round(rh * vpr)));
        if (labels && wall && rh >= 10) {
          const text = qtyLabel(q);
          ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
          const inside = len >= 34;
          ctx.textAlign = inside ? "left" : "right";
          ctx.fillText(text, (inside ? w - len + 4 : w - len - 4) * hpr, (top + rh / 2) * vpr);
        }
      }
    });
  }
}

function flatten(m: Map<number, number>): number[] {
  const out: number[] = [];
  for (const [p, q] of m) out.push(p, q);
  return out;
}

interface Props {
  series: ISeriesApi<SeriesType> | null;
  candlesRef: MutableRefObject<Candle[]>;
  /** Spot symbol whose book is drawn, e.g. BTCUSDT. */
  bookSymbol: string;
  tfSec: number;
  minAgeSec: number;
  options: WallsOptions;
  onStatus?: (s: WallsState["status"]) => void;
}

export function OrderWallsOverlay({ series, candlesRef, bookSymbol, tfSec, minAgeSec, options, onStatus }: Props) {
  const primRef = useRef<WallsPrimitive | null>(null);

  useEffect(() => {
    if (!series) return;
    const prim = new WallsPrimitive(candlesRef, options);
    primRef.current = prim;
    series.attachPrimitive(prim);
    let lastStatus: WallsState["status"] | null = null;
    const unsub = wallsFeed(bookSymbol, minAgeSec * 1000).subscribe((st) => {
      prim.state = st;
      prim.requestUpdate();
      if (st.status !== lastStatus) {
        lastStatus = st.status;
        onStatus?.(st.status);
      }
    });
    return () => {
      unsub();
      try {
        series.detachPrimitive(prim);
      } catch {
        /* series already removed */
      }
      primRef.current = null;
    };
    // Options and the timeframe are pushed in by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, candlesRef, bookSymbol, minAgeSec, onStatus]);

  useEffect(() => {
    const prim = primRef.current;
    if (!prim) return;
    prim.opts = options;
    prim.tfSec = tfSec;
    prim.requestUpdate();
  }, [options, tfSec, series, bookSymbol, minAgeSec]);

  return null;
}
