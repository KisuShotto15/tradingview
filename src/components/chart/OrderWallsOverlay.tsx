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
  autoMaxQty,
  bucketOf,
  columnCells,
  displayStep,
  intensity,
  joinRuns,
  logicalAt,
  qtyLabel,
  wallColor,
  type PlacedColumn,
  type WallColumn,
} from "@/lib/orderbook/walls";

export interface WallsOptions {
  minQty: number;
  maxQty: number;
  history: boolean;
  profile: boolean;
  labels: boolean;
  /** Colour scale tops out at the biggest wall in view (TapeSurf's "Auto"). */
  maxAuto: boolean;
  hidden: boolean;
}

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const FONT = "JetBrains Mono, ui-monospace, monospace";
/**
 * Minimum height of a heatmap row, in CSS pixels. 14px (room for a number
 * inside every row) made each row $500-$1000 wide once the chart was zoomed
 * out, so a wall read as a thick slab covering prices it is not at; walls are
 * thin bands now and the number is drawn over the band where it has room.
 */
const ROW_PX = 5;
/** A wall absent for up to this long is still the same wall. */
const RUN_GAP_MS = 90_000;
/** Columns further apart than this had nothing recording between them. */
const NO_DATA_MS = 3 * COLUMN_MS;
const ASK = [229, 72, 77];
const BID = [38, 166, 154];

/**
 * The order-walls indicator: Binance spot's resting limit orders drawn as a
 * heatmap over time (where each wall stood, coloured by its size) behind the
 * candles, plus the book as it is now as a histogram pinned to the plot's
 * right edge, asks red above and bids green below.
 *
 * A series primitive rather than an HTML canvas over the chart: its heatmap
 * view is `zOrder: "normal"` (over the grid, so its lines do not cut the
 * blocks, and under the candles), which no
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
      { zOrder: (): PrimitivePaneViewZOrder => "normal", renderer: () => heat },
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
      const key = [W, H, range?.from, range?.to, yA, yB, s.version, step, this.barKey, this.tfSec, o.minQty, o.maxQty, o.maxAuto, o.labels].join("|");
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
    const { minQty, labels } = this.opts;

    // Each wall is joined into one block, labelled with its latest size, for as long as it stands (see
    // joinRuns): painting per 10s column, or breaking on every size change,
    // turned a live wall into a barcode of slivers.
    const placed: PlacedColumn[] = [];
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
        const span = col.span ?? COLUMN_MS;
        const end = next.t - col.t > 3 * span ? col.t + span : next.t;
        x1 = this.xAt(end);
      }
      if (x1 === null || x1 <= drawnUntil || x1 < 0) continue;
      if (x0 > w) break;
      const left = Math.max(x0, drawnUntil, 0);
      const right = Math.min(x1, w);
      drawnUntil = x1;
      if (right - left <= 0) continue;
      const cells: Array<[number, number]> = [];
      for (const [b, q] of columnCells(col, step, minQty)) {
        if (b > pMax || b + step < pMin) continue;
        cells.push([b, q]);
      }
      placed.push({ t: col.t, x0: left, x1: right, cells, span: col.span, lo: col.lo, hi: col.hi });
    }
    const done = joinRuns(placed, RUN_GAP_MS, NO_DATA_MS);
    // TapeSurf's sensitivity range: green from the minimum up to `maxQty`, blue
    // past it. Auto fits the green ramp to the walls in view under that top.
    const blueAt = this.opts.maxQty;
    const maxQty = this.opts.maxAuto
      ? Math.min(blueAt, autoMaxQty(done.map((r) => r.q), minQty, blueAt))
      : blueAt;

    ctx.font = `600 ${Math.round(11 * vpr)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    interface Placed { r: (typeof done)[number]; top: number; ch: number; k: number }
    const painted: Placed[] = [];
    for (const r of done) {
      const yTop = series.priceToCoordinate(r.b + step);
      const yBot = series.priceToCoordinate(r.b);
      if (yTop === null || yBot === null) continue;
      const top = Math.min(yTop, yBot);
      const ch = Math.max(1, Math.abs(yBot - yTop));
      const k = intensity(r.q, minQty, maxQty);
      const px0 = Math.round(r.x0 * hpr);
      const pxW = Math.max(1, Math.round(r.x1 * hpr) - px0);
      // A one-pixel gap between stacked rows keeps neighbouring walls apart.
      const gap = ch >= 6 ? 1 : 0;
      const py0 = Math.round((top + gap / 2) * vpr);
      const pyH = Math.max(1, Math.round((top + ch - gap / 2) * vpr) - py0);
      ctx.fillStyle = wallColor(r.q, k, blueAt);
      ctx.fillRect(px0, py0, pxW, pyH);
      painted.push({ r, top, ch, k });
    }
    if (labels) {
      // Biggest walls claim their label first; a label that would overlap one
      // already drawn is skipped, so thin neighbouring rows never pile up text.
      painted.sort((a, b) => b.r.qLast - a.r.qLast);
      const taken: Array<[number, number, number, number]> = [];
      const LH = 13;
      for (const { r, top, ch } of painted) {
        const text = qtyLabel(r.qLast);
        const tw = ctx.measureText(text).width / hpr;
        if (r.x1 - r.x0 < tw + 8) continue;
        const cx = (r.x0 + r.x1) / 2;
        const cy = top + ch / 2;
        const box: [number, number, number, number] = [cx - tw / 2 - 3, cy - LH / 2, cx + tw / 2 + 3, cy + LH / 2];
        if (taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
        taken.push(box);
        if (ch >= 11) {
          ctx.fillStyle = "rgba(235, 240, 235, 0.9)";
        } else {
          // Thinner than the text: outline it so it reads over the band and the candles.
          ctx.lineWidth = 3 * hpr;
          ctx.strokeStyle = "rgba(8, 10, 14, 0.9)";
          ctx.strokeText(text, cx * hpr, cy * vpr);
          ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
        }
        ctx.fillText(text, cx * hpr, cy * vpr);
      }
    }

    // Stretches nothing was recorded in (the app closed, the phone asleep) are
    // hatched across the whole pane: a wall drawn through one is bridged, not
    // seen, and a gap in the history there is missing data, not a pulled wall.
    ctx.strokeStyle = "rgba(160, 168, 190, 0.16)";
    ctx.lineWidth = Math.max(1, hpr);
    for (let i = 1; i < placed.length; i++) {
      if (placed[i].t - placed[i - 1].t <= Math.max(NO_DATA_MS, 3 * (placed[i - 1].span ?? 0))) continue;
      const gx0 = placed[i - 1].x1;
      const gx1 = placed[i].x0;
      // A gap a few pixels wide hatched into a dashed-looking line nobody could
      // read; only a stretch wide enough to look like a band is marked.
      if (gx1 - gx0 < 16) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(gx0 * hpr, 0, (gx1 - gx0) * hpr, h * vpr);
      ctx.clip();
      ctx.beginPath();
      for (let x = gx0 - h; x < gx1; x += 8) {
        ctx.moveTo(x * hpr, h * vpr);
        ctx.lineTo((x + h) * hpr, 0);
      }
      ctx.stroke();
      ctx.restore();
    }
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
      // [bucket, all resting size, size in walls, colour]. A row is a wall by
      // the same rule as the history (base buckets of at least minQty), not
      // by its total: summing a busy stretch of small orders made the strip
      // label rows the history never shows, under the user's minimum.
      const rows: Array<[number, number, number, number[]]> = [];
      let max = 0;
      for (const [side, color] of [
        [s.asks, ASK],
        [s.bids, BID],
      ] as const) {
        const agg = new Map<number, [number, number]>();
        for (const [b, q] of side) {
          if (b + BASE_STEP < lo || b > hi) continue;
          const d = bucketOf(b, step);
          const cur = agg.get(d) ?? [0, 0];
          cur[0] += q;
          if (q >= minQty) cur[1] += q;
          agg.set(d, cur);
        }
        for (const [b, [q, wq]] of agg) {
          rows.push([b, q, wq, color]);
          if (q > max) max = q;
        }
      }
      if (max <= 0) return;
      // A slim strip: the book is context, the candles are the subject.
      const maxW = Math.min(56, w * 0.08);
      ctx.font = `600 ${Math.round(11 * vpr)}px ${FONT}`;
      ctx.textBaseline = "middle";
      const jobs: Array<{ wq: number; c: number[]; top: number; rh: number; len: number }> = [];
      for (const [b, q, wq, c] of rows) {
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
        const wall = wq > 0;
        if (wall) {
          // A wall's bar is its row, at most 8px and at least 3px tall.
          const bh = Math.max(3, Math.min(rh, 8));
          top += (rh - bh) / 2;
          rh = bh;
        }
        ctx.fillStyle = `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${wall ? 0.9 : 0.22})`;
        ctx.fillRect(Math.round((w - len) * hpr), Math.round(top * vpr), Math.round(len * hpr), Math.max(1, Math.round(rh * vpr)));
        if (labels && wall) jobs.push({ wq, c, top, rh, len });
      }
      // Labels after the bars, biggest first, skipping any that would overlap.
      jobs.sort((a, b) => b.wq - a.wq);
      const taken: Array<[number, number]> = [];
      const ph = 15;
      for (const { wq, c, top, rh, len } of jobs) {
        const cyCss = top + rh / 2;
        if (taken.some(([a, b]) => cyCss - ph / 2 < b && cyCss + ph / 2 > a)) continue;
        taken.push([cyCss - ph / 2, cyCss + ph / 2]);
        // On a dark plate: the number sits over candles and history blocks.
        const text = qtyLabel(wq);
        const tw = ctx.measureText(text).width;
        const right = (w - len - 3) * hpr;
        const cy = cyCss * vpr;
        ctx.fillStyle = "rgba(10, 12, 18, 0.85)";
        ctx.beginPath();
        ctx.roundRect(right - tw - 8 * hpr, cy - (ph * vpr) / 2, tw + 8 * hpr, ph * vpr, 3 * hpr);
        ctx.fill();
        ctx.fillStyle = `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
        ctx.textAlign = "right";
        ctx.fillText(text, right - 4 * hpr, cy);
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
  /** Sum Coinbase's book into Binance's. */
  coinbase: boolean;
  options: WallsOptions;
  onStatus?: (s: WallsState["status"]) => void;
}

export function OrderWallsOverlay({ series, candlesRef, bookSymbol, tfSec, minAgeSec, coinbase, options, onStatus }: Props) {
  const primRef = useRef<WallsPrimitive | null>(null);

  useEffect(() => {
    if (!series) return;
    const prim = new WallsPrimitive(candlesRef, options);
    primRef.current = prim;
    series.attachPrimitive(prim);
    let lastStatus: WallsState["status"] | null = null;
    const unsub = wallsFeed(bookSymbol, minAgeSec * 1000, coinbase).subscribe((st) => {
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
  }, [series, candlesRef, bookSymbol, minAgeSec, coinbase, onStatus]);

  useEffect(() => {
    const prim = primRef.current;
    if (!prim) return;
    prim.opts = options;
    prim.tfSec = tfSec;
    prim.requestUpdate();
  }, [options, tfSec, series, bookSymbol, minAgeSec]);

  return null;
}
