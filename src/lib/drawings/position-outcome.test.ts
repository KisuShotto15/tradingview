import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { positionOutcome } from "./position-outcome";

const bar = (time: number, low: number, high: number, close: number) => ({ time, low, high, close });
const long = { kind: "long" as const, entry: 100, stop: 95, target: 110, timeA: 10, timeB: 100 };

test("no fill until a bar reaches the entry", () => {
  expect(positionOutcome(long, [bar(10, 101, 104, 103), bar(20, 102, 106, 105)])).toBe(null);
});

test("running trade is marked at the last close", () => {
  const out = positionOutcome(long, [bar(0, 90, 99, 98), bar(10, 99, 101, 100), bar(20, 100, 105, 104)]);
  expect(out).toEqual({ fillTime: 10, exitTime: 20, exitPrice: 104, closedBy: null });
});

test("target touched closes the trade at the target", () => {
  const out = positionOutcome(long, [bar(10, 99, 101, 100), bar(20, 100, 111, 108), bar(30, 90, 120, 95)]);
  expect(out).toEqual({ fillTime: 10, exitTime: 20, exitPrice: 110, closedBy: "target" });
});

test("stop first when one bar touches both", () => {
  const out = positionOutcome(long, [bar(10, 99, 101, 100), bar(20, 94, 111, 100)]);
  expect(out?.closedBy).toBe("stop");
  expect(out?.exitPrice).toBe(95);
});

test("a short is mirrored", () => {
  const short = { kind: "short" as const, entry: 100, stop: 105, target: 90, timeA: 10, timeB: 100 };
  expect(positionOutcome(short, [bar(10, 99, 101, 100), bar(20, 89, 101, 92)])?.closedBy).toBe("target");
  expect(positionOutcome(short, [bar(10, 99, 101, 100), bar(20, 95, 106, 104)])?.closedBy).toBe("stop");
});

test("bars past the right edge do not count", () => {
  const box = { ...long, timeB: 30 };
  const out = positionOutcome(box, [bar(10, 99, 101, 100), bar(20, 100, 103, 102), bar(30, 100, 120, 115)]);
  expect(out).toEqual({ fillTime: 10, exitTime: 20, exitPrice: 102, closedBy: null });
});
