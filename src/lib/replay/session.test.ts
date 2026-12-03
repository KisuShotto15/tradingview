import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import {
  sessionDataEnd,
  indexForRevealedUntil,
  isTradingDay,
  lastCompletedTradingDay,
  nyToday,
  sessionStartIndex,
  sessionWindow,
  shiftTradingDay,
  toTradingDay,
} from "./session";

const iso = (s: number) => new Date(s * 1000).toISOString();

describe("sessionWindow", () => {
  it("is 08:30–17:00 New York in summer (EDT, UTC-4)", () => {
    const w = sessionWindow("2026-07-15");
    expect(iso(w.start)).toBe("2026-07-15T12:30:00.000Z");
    expect(iso(w.end)).toBe("2026-07-15T21:00:00.000Z");
  });

  it("is 08:30–17:00 New York in winter (EST, UTC-5)", () => {
    const w = sessionWindow("2026-01-14");
    expect(iso(w.start)).toBe("2026-01-14T13:30:00.000Z");
    expect(iso(w.end)).toBe("2026-01-14T22:00:00.000Z");
  });

  it("follows the DST change on the day itself", () => {
    // 2026-03-08 is the spring-forward Sunday; the Monday after is on EDT.
    expect(iso(sessionWindow("2026-03-06").start)).toBe("2026-03-06T13:30:00.000Z");
    expect(iso(sessionWindow("2026-03-09").start)).toBe("2026-03-09T12:30:00.000Z");
    // 2026-11-01 falls back; the Monday after is on EST.
    expect(iso(sessionWindow("2026-10-30").start)).toBe("2026-10-30T12:30:00.000Z");
    expect(iso(sessionWindow("2026-11-02").start)).toBe("2026-11-02T13:30:00.000Z");
  });
});

describe("sessionDataEnd", () => {
  it("is the UTC close, after the window's 17:00 New York in both seasons", () => {
    // Summer: 17:00 NY = 21:00 UTC; winter: 22:00 UTC. Both before midnight.
    expect(sessionDataEnd("2026-07-15")).toBe(Date.UTC(2026, 6, 16) / 1000);
    expect(sessionDataEnd("2026-07-15")).toBeGreaterThan(sessionWindow("2026-07-15").end);
    expect(sessionDataEnd("2026-01-15")).toBeGreaterThan(sessionWindow("2026-01-15").end);
    expect(sessionDataEnd("2026-12-31")).toBe(Date.UTC(2027, 0, 1) / 1000);
  });
});

describe("trading days", () => {
  it("knows weekends", () => {
    expect(isTradingDay("2026-11-27")).toBe(true); // Friday
    expect(isTradingDay("2026-11-28")).toBe(false);
    expect(isTradingDay("2026-11-29")).toBe(false);
  });

  it("skips weekends both ways", () => {
    expect(shiftTradingDay("2026-11-27", 1)).toBe("2026-11-30");
    expect(shiftTradingDay("2026-11-30", -1)).toBe("2026-11-27");
    expect(shiftTradingDay("2026-11-25", 1)).toBe("2026-11-26");
    expect(shiftTradingDay("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("moves an unusable pick to one that can open", () => {
    // Wednesday 2026-12-02, 15:00 UTC = 10:00 New York (window open).
    const now = Date.UTC(2026, 11, 2, 15);
    expect(nyToday(now)).toBe("2026-12-02");
    expect(toTradingDay("2026-11-28", now)).toBe("2026-11-27"); // Saturday → Friday
    expect(toTradingDay("2026-12-02", now)).toBe("2026-12-02"); // today, window begun
    expect(toTradingDay("2026-12-09", now)).toBe("2026-12-02"); // future → today
    // 06:00 New York: today's window has not begun.
    const early = Date.UTC(2026, 11, 2, 11);
    expect(toTradingDay("2026-12-02", early)).toBe("2026-12-01");
  });

  it("defaults to the last window that has closed", () => {
    expect(lastCompletedTradingDay(Date.UTC(2026, 11, 2, 15))).toBe("2026-12-01");
    expect(lastCompletedTradingDay(Date.UTC(2026, 11, 2, 23))).toBe("2026-12-02");
    expect(lastCompletedTradingDay(Date.UTC(2026, 10, 30, 15))).toBe("2026-11-27"); // Monday → Friday
  });
});

describe("playhead placement", () => {
  const start = sessionWindow("2026-07-15").start;
  const bars = [-15, -10, -5, 0, 5, 10].map((m) => ({ time: start + m * 60 }));

  it("starts on the last bar before the window", () => {
    expect(sessionStartIndex(bars, start)).toBe(2);
    expect(sessionStartIndex(bars.slice(3), start)).toBe(-1);
  });

  it("never reveals more after a timeframe switch", () => {
    // The 5m playhead was on the bar opening at start-5m, so up to `start` is revealed.
    const m15 = [-30, -15, 0].map((m) => ({ time: start + m * 60 }));
    expect(indexForRevealedUntil(m15, 900, start)).toBe(1);
    // And back: a 15m bar closing at `start` maps to the 5m bar closing there.
    expect(indexForRevealedUntil(bars, 300, start)).toBe(2);
  });
});
