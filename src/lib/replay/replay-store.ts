"use client";

import { create } from "zustand";

/**
 * Bar-replay state. Session-only (NOT persisted) — replay is a transient mode,
 * not a saved preference.
 *
 * Model: the chart owns the full candle array; when replay is `active` it
 * renders the slice `candles[0..cursorIndex]`. `total` is kept up to date by the
 * chart so step/play can clamp without knowing the array itself. Indicators and
 * drawings derive from the candle array, so they truncate for free.
 */
interface ReplayState {
  /** Replay mode is on (feed is truncated, live WS paused). */
  active: boolean;
  /** Waiting for the user to click a start bar. */
  picking: boolean;
  /** The chosen start bar (for the "restart" control). */
  startIndex: number;
  /** Playhead: index of the last visible candle (inclusive). */
  cursorIndex: number;
  /** Auto-advancing. */
  playing: boolean;
  /** Bars revealed per second while playing. */
  speed: number;
  /** Total candles currently available (set by the chart). */
  total: number;
  /**
   * Day-by-day backtesting: the `YYYY-MM-DD` being replayed, or null for a
   * replay started by clicking a bar. While set, the chart loads that day's
   * history itself and starts the playhead at the journal's window (08:30 NY).
   */
  sessionDate: string | null;
  /** Bumped on every session load so the chart refetches even for the same day. */
  sessionNonce: number;
  /**
   * After a timeframe switch mid-session: everything up to this unix second
   * was already revealed, so the new timeframe's playhead lands there instead
   * of back at the start of the window.
   */
  sessionRevealedUntil: number | null;
  /**
   * Unix seconds the session should frame on screen once loaded (a strategy
   * trade from its signal to its exit), instead of the window's default view.
   */
  sessionFocus: { from: number; to: number } | null;
  /** A session's history is being fetched. */
  loading: boolean;
  /** Why the last session load failed, for the toolbar. */
  sessionError: string | null;

  /** Enter replay and wait for a start-bar click. */
  enterPicking: () => void;
  /** Commit the start bar (from the picker) and begin paused at that index. */
  setStart: (index: number) => void;
  /** Leave replay entirely and resume live data. */
  exit: () => void;
  /** Chart reports how many candles exist so clamping stays correct. */
  setTotal: (n: number) => void;
  /** Jump the playhead (clamped to [0, total-1]). */
  setCursor: (index: number) => void;
  /** Advance one bar; pauses automatically at the last bar. */
  stepForward: () => void;
  /** Rewind one bar. */
  stepBackward: () => void;
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  setSpeed: (speed: number) => void;
  /** Jump the playhead back to the chosen start bar. */
  restart: () => void;
  /** Open `date`'s window in replay (entering replay if needed). */
  startSession: (date: string, revealedUntil?: number, focus?: { from: number; to: number }) => void;
  /** The chart has placed the playhead for the requested session. */
  sessionLoaded: () => void;
  sessionFailed: (message: string) => void;
}

const clamp = (i: number, max: number) => Math.max(0, Math.min(i, max));

export const useReplayStore = create<ReplayState>((set, get) => ({
  active: false,
  picking: false,
  startIndex: 0,
  cursorIndex: 0,
  playing: false,
  speed: 3,
  total: 0,
  sessionDate: null,
  sessionNonce: 0,
  sessionRevealedUntil: null,
  sessionFocus: null,
  loading: false,
  sessionError: null,

  enterPicking: () =>
    set({ active: true, picking: true, playing: false, sessionDate: null, loading: false, sessionError: null }),
  setStart: (index) =>
    set((s) => {
      const i = clamp(index, Math.max(0, s.total - 1));
      return { picking: false, startIndex: i, cursorIndex: i };
    }),
  exit: () =>
    set({ active: false, picking: false, playing: false, sessionDate: null, loading: false, sessionError: null }),
  setTotal: (total) =>
    set((s) => ({ total, cursorIndex: clamp(s.cursorIndex, Math.max(0, total - 1)) })),
  setCursor: (index) =>
    set((s) => ({ cursorIndex: clamp(index, Math.max(0, s.total - 1)) })),
  stepForward: () => {
    const { cursorIndex, total } = get();
    const last = Math.max(0, total - 1);
    if (cursorIndex >= last) {
      set({ playing: false });
      return;
    }
    set({ cursorIndex: cursorIndex + 1 });
  },
  stepBackward: () => {
    const { cursorIndex } = get();
    set({ cursorIndex: Math.max(0, cursorIndex - 1) });
  },
  play: () => set({ playing: true }),
  pause: () => set({ playing: false }),
  togglePlay: () => set((s) => ({ playing: !s.playing })),
  setSpeed: (speed) => set({ speed }),
  restart: () => set((s) => ({ cursorIndex: clamp(s.startIndex, Math.max(0, s.total - 1)), playing: false })),
  startSession: (date, revealedUntil, focus) =>
    set((s) => ({
      active: true,
      picking: false,
      playing: false,
      sessionDate: date,
      sessionNonce: s.sessionNonce + 1,
      sessionRevealedUntil: revealedUntil ?? null,
      sessionFocus: focus ?? null,
      loading: true,
      sessionError: null,
    })),
  sessionLoaded: () => set({ loading: false, sessionError: null }),
  sessionFailed: (sessionError) => set({ loading: false, sessionError }),
}));
