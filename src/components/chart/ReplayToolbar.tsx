"use client";

import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Pause,
  Play,
  SkipForward,
  StepBack,
  StepForward,
  X,
} from "lucide-react";
import { useReplayStore } from "@/lib/replay/replay-store";
import { useBacktestStore } from "@/lib/backtest/backtest-store";
import {
  lastCompletedTradingDay,
  nyToday,
  shiftTradingDay,
  toTradingDay,
} from "@/lib/replay/session";
import { cn } from "@/lib/utils";

const SPEEDS = [1, 3, 5, 10] as const;

/**
 * Bar-replay floating control bar (play/step/speed), shown over the chart once
 * replay is active. The entry "Replay" trigger itself lives in the Header, next
 * to Alert. All state lives in the replay store; PriceChart reacts to it to
 * drive the candle feed.
 */
export function ReplayToolbar({ strip = false }: { strip?: boolean }) {
  const active = useReplayStore((s) => s.active);
  const picking = useReplayStore((s) => s.picking);
  const playing = useReplayStore((s) => s.playing);
  const speed = useReplayStore((s) => s.speed);
  const cursorIndex = useReplayStore((s) => s.cursorIndex);
  const total = useReplayStore((s) => s.total);
  const sessionDate = useReplayStore((s) => s.sessionDate);
  const loading = useReplayStore((s) => s.loading);
  const sessionError = useReplayStore((s) => s.sessionError);
  // Jumping days with a simulated trade open would leave it stranded on a day
  // the chart no longer shows; close it first.
  const tradeOpen = useBacktestStore((s) => s.position !== null || s.working !== null);

  const {
    exit,
    togglePlay,
    stepForward,
    stepBackward,
    setCursor,
    restart,
    setSpeed,
    startSession,
  } = useReplayStore.getState();

  if (!active) return null;

  const openDay = (date: string) => {
    if (!date || tradeOpen) return;
    startSession(toTradingDay(date));
  };
  const today = toTradingDay(nyToday());
  const lockedTitle = "Close the open backtest trade first";

  const dayPicker = (
    <div className="flex shrink-0 items-center gap-0.5">
      {sessionDate && (
        <IconBtn
          label={tradeOpen ? lockedTitle : "Previous day"}
          onClick={() => openDay(shiftTradingDay(sessionDate, -1))}
          disabled={tradeOpen || loading}
        >
          <ChevronLeft className="h-4 w-4" />
        </IconBtn>
      )}
      <label
        className={cn(
          "flex h-6 items-center gap-1 rounded px-1 text-[11px] tabular-nums hover:bg-tv-panel-hover",
          tradeOpen && "pointer-events-none opacity-40",
        )}
        title={tradeOpen ? lockedTitle : "Pick a day (starts 08:30 New York, runs to the UTC close)"}
      >
        <CalendarDays className="h-3.5 w-3.5 shrink-0" />
        <input
          type="date"
          aria-label="Backtest day"
          className="w-[7.2rem] bg-transparent text-tv-text outline-none [color-scheme:dark]"
          value={sessionDate ?? ""}
          max={today}
          disabled={tradeOpen}
          onChange={(e) => openDay(e.target.value)}
        />
      </label>
      {sessionDate && (
        <IconBtn
          label={tradeOpen ? lockedTitle : "Next day"}
          onClick={() => openDay(shiftTradingDay(sessionDate, 1))}
          disabled={tradeOpen || loading || shiftTradingDay(sessionDate, 1) > today}
        >
          <ChevronRight className="h-4 w-4" />
        </IconBtn>
      )}
    </div>
  );

  const atStart = cursorIndex <= 0;
  const atEnd = total > 0 && cursorIndex >= total - 1;

  return (
    <div
      className={cn(
        "pointer-events-auto flex items-center gap-0.5 px-1 py-1 text-tv-text-muted",
        strip
          ? "no-scrollbar w-full flex-nowrap justify-between overflow-x-auto"
          : "max-w-[calc(100vw-16px)] flex-wrap rounded border border-tv-border bg-tv-panel/95 shadow-lg backdrop-blur",
      )}
    >
      {picking ? (
        <>
          <span className="px-2 py-0.5 text-[11px] font-medium text-tv-blue">
            Tap a bar on the chart, or
          </span>
          <button
            onClick={() => openDay(lastCompletedTradingDay())}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-tv-text hover:bg-tv-panel-hover"
            title="Open the last full trading day at 08:30 New York"
          >
            pick a day
          </button>
          {dayPicker}
        </>
      ) : (
        <>
          {sessionDate && (
            <>
              {dayPicker}
              <div className="mx-1 h-4 w-px bg-tv-border" />
            </>
          )}
          {/* The phone strip has one row: the jumps go so exit stays on screen. */}
          {!strip && (
            <IconBtn label="Jump to start" onClick={restart} disabled={atStart}>
              <ChevronsLeft className="h-4 w-4" />
            </IconBtn>
          )}
          <IconBtn label="Step back" onClick={stepBackward} disabled={atStart}>
            <StepBack className="h-4 w-4" />
          </IconBtn>
          <IconBtn label={playing ? "Pause" : "Play"} onClick={togglePlay} highlight={playing}>
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </IconBtn>
          <IconBtn label="Step forward" onClick={stepForward} disabled={atEnd}>
            <StepForward className="h-4 w-4" />
          </IconBtn>
          {!strip && (
            <IconBtn label="Jump to end" onClick={() => setCursor(total - 1)} disabled={atEnd}>
              <ChevronsRight className="h-4 w-4" />
            </IconBtn>
          )}

          <div className="mx-1 h-4 w-px bg-tv-border" />

          {/* Speed: one button that cycles on a phone, where the row of four
              wrapped the toolbar onto a fourth line over the chart. */}
          <button
            onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length])}
            className="rounded px-1.5 text-[11px] font-semibold tabular-nums text-tv-blue sm:hidden"
            aria-label="Replay speed"
          >
            {speed}x
          </button>
          <div className="hidden items-center gap-0.5 px-0.5 sm:flex">
            <SkipForward className="h-3 w-3 text-tv-text-dim" />
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={cn(
                  "rounded px-1 text-[10px] font-semibold tabular-nums transition-colors",
                  speed === s
                    ? "bg-tv-text/15 text-tv-text"
                    : "text-tv-text-dim hover:text-tv-text",
                )}
              >
                {s}x
              </button>
            ))}
          </div>

          <span className={cn("px-1.5 text-[10px] tabular-nums text-tv-text-dim", !loading && !sessionError && "hidden sm:inline")}>
            {loading
              ? "Loading…"
              : sessionError
                ? <span className="text-tv-red">{sessionError}</span>
                : total > 0
                  ? `${cursorIndex + 1} / ${total}`
                  : "—"}
          </span>
        </>
      )}

      <div className="mx-1 h-4 w-px bg-tv-border" />
      <IconBtn label="Exit replay" onClick={exit}>
        <X className="h-4 w-4" />
      </IconBtn>
    </div>
  );
}

function IconBtn({
  label,
  onClick,
  disabled,
  highlight,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  highlight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors [@media(pointer:coarse)]:h-8 [@media(pointer:coarse)]:w-8 hover:bg-tv-panel-hover hover:text-tv-text",
        highlight && "text-tv-blue",
        disabled && "pointer-events-none opacity-30",
      )}
    >
      {children}
    </button>
  );
}
