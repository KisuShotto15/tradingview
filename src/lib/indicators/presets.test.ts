import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { pickPreset, samePreset, presetSummary, mergePresets } from "./presets";
import { DEFAULT_CONFIG } from "@/lib/store/chart-store";

test("pickPreset keeps only the study's own inputs", () => {
  const p = pickPreset("rsi", { ...DEFAULT_CONFIG, rsi: 6 });
  expect(p).toEqual({ rsi: 6, rsiMaLength: 14, rsiUpperZone: 85, rsiLowerZone: 15 });
  expect("macdFast" in p).toBe(false);
});

test("samePreset compares only that study", () => {
  expect(samePreset("rsi", DEFAULT_CONFIG, { ...DEFAULT_CONFIG, macdFast: 3 })).toBe(true);
  expect(samePreset("rsi", DEFAULT_CONFIG, { ...DEFAULT_CONFIG, rsi: 6 })).toBe(false);
});

test("presetSummary lists the inputs in order", () => {
  expect(presetSummary("macd", DEFAULT_CONFIG)).toBe("12, 26, 9");
});

test("mergePresets keeps both sides, cloud wins on id or name", () => {
  const local = { rsi: [{ id: "a", name: "RSI 6", values: { rsi: 6 } }, { id: "b", name: "Mine", values: { rsi: 9 } }] };
  const cloud = { rsi: [{ id: "c", name: "rsi 6", values: { rsi: 7 } }], macd: [{ id: "d", name: "Fast", values: { macdFast: 8 } }] };
  const m = mergePresets(local, cloud);
  expect(m.rsi!.map((p) => p.id)).toEqual(["c", "b"]);
  expect(m.macd!.length).toBe(1);
  expect(mergePresets(local, undefined)).toBe(local);
});
