"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LayoutTemplate, Layers, Magnet, MoreHorizontal, Pencil, Redo2, Rewind, Undo2 } from "lucide-react";
import { useChartStore } from "@/lib/store/chart-store";
import { useMobileStore } from "@/lib/store/mobile-store";
import { useDrawings } from "@/lib/supabase/use-drawings";
import { useDrawingsStore } from "@/lib/store/drawings-store";
import { useReplayStore } from "@/lib/replay/replay-store";
import { ReplayToolbar } from "@/components/chart/ReplayToolbar";
import { BacktestPanel } from "@/components/chart/BacktestPanel";
import { PriceChart } from "@/components/chart/PriceChart";
import { timeframeLabel, timeframeToSeconds } from "@/lib/chart/coords";
import { wheelIndexAt, wheelPos } from "@/lib/ui/wheel-step";
import { hapticTick } from "@/lib/ui/haptics";
import { ChartTypeSelector } from "@/components/chart/ChartTypeSelector";
import { SnapshotButton } from "@/components/chart/SnapshotButton";
import { cn } from "@/lib/utils";

/** Long enough to read as motion, short enough not to delay a fast series of
 *  swipes through a watchlist. */
const SWIPE_ANIM_MS = 180;

/**
 * Mobile chart screen.
 *
 * The toolbar sits at the **bottom**, under the chart and directly above the
 * tab bar, which is where TradingView's mobile chart puts it and why that
 * layout feels reachable: on a tall phone the top of the screen is the one
 * place a thumb cannot get to without shifting grip, and every one of these
 * controls is used mid-analysis. Moving it down also hands the chart the full
 * height of the screen, which is the thing the user is actually looking at.
 *
 * It carries: symbol chip (swipe up/down → previous/next symbol in the active
 * watchlist), timeframe chip (swipe up/down → previous/next *pinned*
 * timeframe, tap → full picker), chart type, undo/redo, drawing tools,
 * replay, snapshot, and a "…" for indicators.
 *
 * There is deliberately no separate header: `PriceChart`'s own legend line
 * already reads "BTCUSDT.P · 5m · Binance 67,440.03 −0.53%", so a top bar
 * repeating the symbol and price would cost a row of chart for nothing.
 *
 * The chart itself uses the existing desktop <PriceChart /> — it already
 * supports pinch-zoom and pan on touch devices. `ChartTypeSelector` and
 * `SnapshotButton` are reused as-is from desktop: both are built on the
 * shared `DropdownMenu` primitive (tap-triggered, not hover), so they need
 * no touch adaptation.
 */
export function ChartScreen() {
  const symbol = useChartStore((s) => s.symbol);
  const setSymbol = useChartStore((s) => s.setSymbol);
  const timeframe = useChartStore((s) => s.timeframe);
  const setTimeframe = useChartStore((s) => s.setTimeframe);
  const pinnedTimeframes = useChartStore((s) => s.pinnedTimeframes);
  const watchlists = useChartStore((s) => s.watchlists);
  const activeWatchlistId = useChartStore((s) => s.activeWatchlistId);
  const openSheet = useMobileStore((s) => s.openSheet);
  const tool = useChartStore((s) => s.tool);
  const magnetMode = useChartStore((s) => s.magnetMode);
  const magnetStrength = useChartStore((s) => s.magnetStrength);
  const toggleMagnetMode = useChartStore((s) => s.toggleMagnetMode);
  const selectedDrawingId = useDrawingsStore((s) => s.selectedId);
  const { undo, redo } = useDrawings();

  /**
   * The magnet only earns a slot in the bar while it can do something: with a
   * tool armed (it snaps each point as you place it) or with a drawing
   * selected (it snaps while you drag). It lives in the drawing-tools sheet
   * too, but that sheet closes the moment you pick a tool — so by the time
   * the magnet matters, the only way to reach it there is to reopen the sheet
   * and scroll back past the tool you just chose, which is how it came across
   * as not existing at all.
   */
  const toolArmed = tool !== "cursor" && tool !== "eraser";
  const showMagnet = toolArmed || selectedDrawingId !== null;
  const replayActive = useReplayStore((s) => s.active);
  const enterReplayPicking = useReplayStore((s) => s.enterPicking);

  // The symbol wheel runs through the active watchlist. A charted symbol
  // that is not in it goes first, so the wheel still has a place to start.
  const wlSymbols = (() => {
    const w = watchlists.find((x) => x.id === activeWatchlistId);
    const list = (w?.items ?? []).filter((i) => i.type === "symbol").map((i) => i.value);
    return list.includes(symbol) ? list : [symbol, ...list];
  })();

  // The timeframe wheel runs through the *pinned* timeframes (the same
  // quick-access list desktop's header shows as chips) in ascending order;
  // the full set lives behind the tap-to-open sheet. The current one is slotted
  // in by length when it is not pinned.
  const tfWheel = [...new Set([...pinnedTimeframes, timeframe])].sort(
    (a, b) => timeframeToSeconds(a) - timeframeToSeconds(b),
  );

  return (
    <div className="flex h-full flex-col">
      {/* Chart first: it gets the whole screen above the toolbar. */}
      <div className="relative min-h-0 flex-1">
        <PriceChart symbol={symbol} timeframe={timeframe} />
      </div>

      {/* Replay and backtest controls sit under the chart rather than over it:
          floating, they covered the indicator panes and the time axis. */}
      {replayActive && (
        <div className="shrink-0 border-t border-tv-border bg-tv-panel">
          <ReplayToolbar strip />
          <BacktestPanel symbol={symbol} timeframe={timeframe} strip />
        </div>
      )}

      {/* Toolbar — scrolls horizontally rather than wrapping or clipping on a
          narrow phone, since it packs in every desktop header action. */}
      <footer className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-t border-tv-border bg-tv-panel px-1.5 py-1.5 [@media(max-height:500px)]:py-0.5">
        <SwipeChip
          values={wlSymbols}
          current={symbol}
          format={(v) => v}
          onCommit={setSymbol}
          onTap={() => openSheet("symbolSearch")}
          ariaLabel="Symbol — tap to search, hold and slide to switch"
        />
        <SwipeChip
          values={tfWheel}
          current={timeframe}
          format={(v) => timeframeLabel(v)}
          onCommit={setTimeframe}
          onTap={() => openSheet("timeframe")}
          ariaLabel="Timeframe — tap to pick, hold and slide to switch"
          compact
        />
        {/* Lit while a tool is armed: on a phone there is no Esc and no
            cursor shape to tell you the next tap will draw something. */}
        <button
          onClick={() => openSheet("drawings")}
          className={cn(
            "shrink-0 rounded p-1.5 active:bg-tv-panel-hover",
            toolArmed ? "bg-tv-text text-tv-bg" : "text-tv-text-muted",
          )}
          aria-label="Drawing tools"
          aria-pressed={toolArmed}
        >
          <Pencil className="h-4 w-4" />
        </button>
        {showMagnet && (
          <button
            onClick={toggleMagnetMode}
            className={cn(
              "shrink-0 rounded p-1.5 active:bg-tv-panel-hover",
              magnetMode ? "bg-tv-text text-tv-bg" : "text-tv-text-muted",
            )}
            aria-label={magnetMode ? `Magnet on — ${magnetStrength} snap to OHLC` : "Magnet off"}
            aria-pressed={magnetMode}
          >
            <Magnet className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={() => openSheet("indicators")}
          className="shrink-0 rounded p-1.5 text-tv-text-muted active:bg-tv-panel-hover"
          aria-label="Indicators"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
        {/* Objects — the drawings list. Next to the drawing tool because that
            is where it is wanted: once a chart carries a dozen shapes, finding
            one by tapping the canvas stops working. */}
        <button
          onClick={() => openSheet("objects")}
          className="shrink-0 rounded p-1.5 text-tv-text-muted active:bg-tv-panel-hover"
          aria-label="Objects"
        >
          <Layers className="h-4 w-4" />
        </button>

        {/* Chart type: `compact`, so it is one icon button opening the full
            menu rather than desktop's framed trio of quick toggles. Candles
            are what the chart shows almost always, and switching to a line or
            area is a once-in-a-while decision — it does not earn three
            permanent slots, let alone a box of its own in a bar that is
            already inside one. */}
        <div className="shrink-0">
          <ChartTypeSelector compact />
        </div>

        {/* Secondary actions, after a divider. The bar scrolls, so ordering is
            what decides which controls are reachable without a swipe — symbol,
            timeframe, chart type, drawing and indicators are the five a chart
            user reaches for, and they now all fit on screen. */}
        <span className="mx-0.5 h-5 w-px shrink-0 bg-tv-border" />
        <button
          onClick={() => void undo()}
          className="shrink-0 rounded p-1.5 text-tv-text-muted active:bg-tv-panel-hover"
          aria-label="Undo"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          onClick={() => void redo()}
          className="shrink-0 rounded p-1.5 text-tv-text-muted active:bg-tv-panel-hover"
          aria-label="Redo"
        >
          <Redo2 className="h-4 w-4" />
        </button>
        {!replayActive && (
          <button
            onClick={enterReplayPicking}
            className="flex shrink-0 items-center gap-1 rounded p-1.5 text-tv-text-muted active:bg-tv-panel-hover"
            aria-label="Bar replay"
          >
            <Rewind className="h-4 w-4" />
            <span className="text-xs">Replay</span>
          </button>
        )}
        <div className="shrink-0">
          <SnapshotButton />
        </div>
        <button
          onClick={() => openSheet("layouts")}
          className="shrink-0 rounded p-1.5 text-tv-text-muted active:bg-tv-panel-hover"
          aria-label="Layouts"
        >
          <LayoutTemplate className="h-4 w-4" />
        </button>
      </footer>
    </div>
  );
}

/**
 * A chip that works as a wheel: hold it and a small wheel opens over it with
 * the neighbouring values above and below; slide up or down and the wheel
 * turns under the finger, one value per `WHEEL_STEP_PX` of travel, with a
 * haptic tick each time a new value reaches the centre — so a single gesture
 * can go from 5m to 4h, or down a whole watchlist. The change is committed on
 * release, when the wheel settles on the chosen value and closes: committing
 * each step would load every symbol or timeframe passed on the way, a
 * 1000-bar fetch apiece.
 */
const WHEEL_STEP_PX = 26;
/** Neighbours shown on each side of the centre value. */
const WHEEL_ROWS = 2;
/** The settle on release: how long the wheel takes to snap to its value. */
const WHEEL_SETTLE_MS = 160;
/** Vertical travel past which a press is a slide, never a tap. */
const WHEEL_SLOP_PX = 8;
/** Length of the vibration per value: 8ms was below what many phone motors
 *  can render, so most steps were felt as nothing. */
const WHEEL_TICK_MS = 12;


/**
 * Text widths for sizing the wheel, measured on one shared canvas and cached
 * per font and label: measuring a whole watchlist on every press, with a new
 * canvas each time, was work done right as the gesture began.
 */
let measureCtx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();
function textWidth(font: string, text: string): number {
  const key = `${font}|${text}`;
  const hit = widthCache.get(key);
  if (hit !== undefined) return hit;
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return 0;
  measureCtx.font = font;
  const w = measureCtx.measureText(text).width;
  widthCache.set(key, w);
  return w;
}

/** Moves the open wheel to a fractional position; `settling` animates it. */
type WheelApply = (pos: number, settling: boolean) => void;

type WheelOpen = { key: number; labels: string[]; start: number; x: number; y: number; w: number };

function SwipeChip<T extends string>({
  values, current, format, onCommit, onTap, ariaLabel, compact,
}: {
  values: T[];
  current: T;
  format: (v: T) => string;
  onCommit: (v: T) => void;
  onTap: () => void;
  ariaLabel: string;
  compact?: boolean;
}) {
  // A symbol charted from search need not be in the watchlist; it heads the
  // wheel then, so holding the chip shows what is charted at the centre.
  const list = values.includes(current) ? values : [current, ...values];
  const startRef = useRef<{ x: number; y: number; idx: number } | null>(null);
  /**
   * Set when the gesture turned out to be a slide, so the click the browser
   * sends afterwards is dropped instead of being read as a tap.
   */
  const swipedRef = useRef(false);
  const [active, setActive] = useState(false);
  /** The value under the finger while sliding; null at rest. */
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const previewRef = useRef<number | null>(null);
  /**
   * The open wheel's fixed part — its labels, where it opened and how wide it
   * is — set once per press. Its position is **not** React state: it changes
   * on every pointer move, and re-rendering the chip and the wheel for each
   * one is what made the wheel lag behind the finger. `applyRef` moves it
   * imperatively, at most once per animation frame.
   */
  const [wheel, setWheel] = useState<WheelOpen | null>(null);
  const wheelOpenRef = useRef(false);
  const applyRef = useRef<WheelApply | null>(null);
  const pendingPos = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const keyRef = useRef(0);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
  }, []);
  const label = format(previewIdx !== null ? list[previewIdx] ?? current : current);

  /**
   * Direction-aware slide between values.
   *
   * A change that silently replaces the text gives no sense of having moved
   * through a list — the chip just blinks and you check the label to find
   * out whether anything happened. Sliding the old value out the way the
   * thumb went and the new one in behind it is what makes the gesture read
   * as turning a wheel, which is how it behaves.
   *
   * `prev` holds the value being replaced and is cleared when the animation
   * ends, so only one label is in the DOM at rest. Skipped while the wheel is
   * open: the wheel covers the chip and already shows the motion.
   */
  const [prev, setPrev] = useState<{ label: string; dir: 1 | -1 } | null>(null);
  const dirRef = useRef<1 | -1>(1);
  const labelRef = useRef(label);

  useEffect(() => {
    if (label === labelRef.current) return;
    const outgoing = labelRef.current;
    labelRef.current = label;
    if (wheelOpenRef.current) return;
    setPrev({ label: outgoing, dir: dirRef.current });
    const id = setTimeout(() => setPrev(null), SWIPE_ANIM_MS);
    return () => clearTimeout(id);
  }, [label]);

  const moveWheel = (pos: number) => {
    pendingPos.current = pos;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const p = pendingPos.current;
      if (p !== null) applyRef.current?.(p, false);
    });
  };

  const settle = (pos: number) => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    pendingPos.current = null;
    applyRef.current?.(pos, true);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => {
      wheelOpenRef.current = false;
      setWheel(null);
    }, WHEEL_SETTLE_MS);
  };

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      className={cn(
        // No box. The toolbar sits on its own panel with a rule above it, so
        // a border and a fill around each chip were a second frame inside a
        // frame — the "tantos cuadros" effect. The values are the largest,
        // boldest text down there; they do not need an outline to read as the
        // things you act on. Pressing still gives feedback through the fill.
        "relative shrink-0 select-none overflow-hidden rounded text-sm font-semibold transition-colors",
        compact ? "px-1.5 py-1 text-xs" : "px-1.5 py-1",
        active ? "bg-tv-panel-hover" : "bg-transparent",
      )}
      style={{ touchAction: "none" }}
      onPointerDown={(e) => {
        const found = list.indexOf(current);
        const idx = found < 0 ? 0 : found;
        startRef.current = { x: e.clientX, y: e.clientY, idx };
        swipedRef.current = false;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* capture is a nicety; touch captures implicitly anyway */
        }
        setActive(true);
        // The wheel is as wide as the longest value it can show, so it does
        // not change width as it turns.
        const r = e.currentTarget.getBoundingClientRect();
        const labels = list.map(format);
        let w = r.width;
        try {
          const font = getComputedStyle(e.currentTarget).font;
          for (const l of labels) w = Math.max(w, textWidth(font, l) + 28);
        } catch {
          /* fall back to the chip's own width */
        }
        if (closeTimer.current) clearTimeout(closeTimer.current);
        wheelOpenRef.current = true;
        keyRef.current += 1;
        setWheel({ key: keyRef.current, labels, start: idx, x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.ceil(w) });
      }}
      onPointerMove={(e) => {
        const s = startRef.current;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        // Until it is a slide, a mostly sideways move is not one.
        if (!swipedRef.current && Math.abs(dx) > Math.abs(dy)) return;
        if (Math.abs(dy) > WHEEL_SLOP_PX) swipedRef.current = true;
        const pos = wheelPos(s.idx, dy, list.length, WHEEL_STEP_PX);
        moveWheel(pos);
        const idx = wheelIndexAt(pos, list.length);
        const shown = previewRef.current ?? s.idx;
        if (idx === shown) return;
        // A tick for every value that reaches the centre, fired here in the
        // event itself (iOS only plays its fallback from an input handler).
        hapticTick(WHEEL_TICK_MS);
        // Recorded before the value changes, so the slide animation knows
        // which way to go: up the list slides up, down slides down.
        dirRef.current = idx > shown ? 1 : -1;
        swipedRef.current = true;
        previewRef.current = idx;
        setPreviewIdx(idx);
      }}
      /*
       * The slide commits here, but a tap deliberately does not: it waits for
       * the click the browser sends afterwards.
       *
       * Opening a fullscreen sheet from `pointerup` puts it under the finger
       * mid-gesture, and the click that follows lands on whatever row is now
       * at that spot — tapping the timeframe chip opened the picker and then
       * immediately chose whichever timeframe had appeared under the thumb,
       * which read as "the chip does nothing". Letting the button's own click
       * do the opening is what every other control in this toolbar does.
       */
      onPointerUp={() => {
        setActive(false);
        const s = startRef.current;
        startRef.current = null;
        const idx = previewRef.current;
        previewRef.current = null;
        setPreviewIdx(null);
        settle(idx ?? s?.idx ?? 0);
        if (!s || idx === null) return;
        const next = list[idx];
        if (next !== undefined && next !== current) onCommit(next);
      }}
      onClick={() => {
        if (swipedRef.current) {
          swipedRef.current = false;
          return;
        }
        onTap();
      }}
      onPointerCancel={() => {
        // A cancelled gesture is never a tap, and never a choice either.
        const s = startRef.current;
        startRef.current = null;
        previewRef.current = null;
        setPreviewIdx(null);
        swipedRef.current = true;
        setActive(false);
        settle(s?.idx ?? 0);
      }}
    >
      {/* Keeps the chip's width while the two labels are absolutely
          positioned, so the toolbar doesn't jump as values change length
          ("1M" to "15M"). Invisible, but it is what holds the box open. */}
      <span className="invisible block whitespace-nowrap">{label}</span>
      {prev && (
        <span
          key={prev.label}
          className="absolute inset-0 flex items-center justify-center whitespace-nowrap"
          style={{ animation: `swipe-out-${prev.dir === 1 ? "up" : "down"} ${SWIPE_ANIM_MS}ms ease-out forwards` }}
        >
          {prev.label}
        </span>
      )}
      <span
        key={label}
        className="absolute inset-0 flex items-center justify-center whitespace-nowrap"
        style={prev ? { animation: `swipe-in-${prev.dir === 1 ? "up" : "down"} ${SWIPE_ANIM_MS}ms ease-out forwards` } : undefined}
      >
        {label}
      </span>
      {wheel && typeof document !== "undefined" && createPortal(
        <ChipWheel key={wheel.key} open={wheel} applyRef={applyRef} compact={compact} />,
        document.body,
      )}
    </button>
  );
}

/**
 * The wheel drawn over a held chip: the value at the centre on a highlight,
 * its neighbours above (previous) and below (next) fading and shrinking with
 * distance, every row placed from the fractional position so it moves with
 * the finger rather than in steps. Portalled to `document.body` because the
 * toolbar scrolls sideways and would clip anything taller than itself, and
 * `pointer-events: none` so the chip under it keeps the gesture.
 *
 * Rendered once per press and then moved by `applyRef`, which writes only
 * `transform` and `opacity` on the rows near the centre — no React render
 * while the finger moves. `memo` keeps the chip's own renders (the preview
 * label changing) from reaching it.
 *
 * Opaque, not blurred: a blurred element over a chart that repaints every
 * frame costs a blur per frame (see "Gesture performance" in CLAUDE.md).
 */
const ChipWheel = memo(function ChipWheel({ open, applyRef, compact }: {
  open: WheelOpen;
  applyRef: React.RefObject<WheelApply | null>;
  compact?: boolean;
}) {
  const H = WHEEL_STEP_PX;
  const rows = WHEEL_ROWS * 2 + 1;
  const itemsRef = useRef<(HTMLDivElement | null)[]>([]);

  useLayoutEffect(() => {
    const n = open.labels.length;
    let shown: [number, number] = [0, -1];
    const apply: WheelApply = (pos, settling) => {
      const lo = Math.max(0, Math.floor(pos) - WHEEL_ROWS - 1);
      const hi = Math.min(n - 1, Math.ceil(pos) + WHEEL_ROWS + 1);
      const transition = settling
        ? `transform ${WHEEL_SETTLE_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity ${WHEEL_SETTLE_MS}ms ease-out`
        : "none";
      // Rows that left the window are hidden, not removed.
      for (let i = shown[0]; i <= shown[1]; i++) {
        if (i >= lo && i <= hi) continue;
        const el = itemsRef.current[i];
        if (!el) continue;
        el.style.transition = "none";
        el.style.opacity = "0";
        el.removeAttribute("data-wheel-offset");
      }
      for (let i = lo; i <= hi; i++) {
        const el = itemsRef.current[i];
        if (!el) continue;
        const d = i - pos;
        const a = Math.abs(d);
        const centre = Math.round(d) === 0;
        el.style.transition = transition;
        el.style.transform = `translate3d(0, ${d * H}px, 0) scale(${1 - Math.min(a, WHEEL_ROWS) * 0.08})`;
        el.style.opacity = String(a > WHEEL_ROWS + 0.5 ? 0 : Math.max(0.2, 1 - a * 0.35));
        el.dataset.wheelOffset = String(Math.round(d));
        el.classList.toggle("text-tv-text", centre);
        el.classList.toggle("text-tv-text-muted", !centre);
      }
      shown = [lo, hi];
    };
    apply(open.start, false);
    applyRef.current = apply;
    return () => {
      if (applyRef.current === apply) applyRef.current = null;
    };
  }, [open, applyRef, H]);

  return (
    <div
      aria-hidden
      data-chip-wheel
      className="pointer-events-none fixed z-[70] overflow-hidden rounded-md border border-tv-border bg-tv-panel shadow-xl"
      style={{
        // Kept on screen: the symbol chip sits at the toolbar's left edge.
        left: Math.max(4, Math.min(window.innerWidth - open.w - 4, open.x - open.w / 2)),
        top: open.y - (rows * H) / 2,
        width: open.w,
        height: rows * H,
        animation: "chip-wheel-in 120ms ease-out",
      }}
    >
      <div
        className="absolute inset-x-1 rounded bg-tv-panel-hover"
        style={{ top: WHEEL_ROWS * H, height: H }}
      />
      {open.labels.map((l, i) => (
        <div
          key={i}
          ref={(el) => { itemsRef.current[i] = el; }}
          className={cn(
            "absolute inset-x-0 flex items-center justify-center whitespace-nowrap font-semibold text-tv-text-muted",
            compact ? "text-xs" : "text-sm",
          )}
          style={{ top: WHEEL_ROWS * H, height: H, opacity: 0, willChange: "transform, opacity" }}
        >
          {l}
        </div>
      ))}
    </div>
  );
});
