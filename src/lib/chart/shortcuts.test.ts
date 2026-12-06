import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { shortcutFor, toolShortcutLabel } from "./shortcuts";

const key = (code: string, mods: Partial<{ altKey: boolean; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }> = {}) => ({
  code,
  altKey: false,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  ...mods,
});

test("Alt + letter picks the tool, by physical key", () => {
  expect(shortcutFor(key("KeyF", { altKey: true }))).toEqual({ kind: "tool", tool: "fib-retracement" });
  expect(shortcutFor(key("KeyT", { altKey: true }))).toEqual({ kind: "tool", tool: "trendline" });
  expect(shortcutFor(key("KeyH", { altKey: true }))).toEqual({ kind: "tool", tool: "hline" });
});

test("needs Alt, and only Alt (plus Shift where listed)", () => {
  expect(shortcutFor(key("KeyF"))).toBe(null);
  expect(shortcutFor(key("KeyF", { altKey: true, ctrlKey: true }))).toBe(null);
  expect(shortcutFor(key("KeyF", { altKey: true, metaKey: true }))).toBe(null);
  expect(shortcutFor(key("KeyR", { altKey: true }))).toBe(null);
  expect(shortcutFor(key("KeyR", { altKey: true, shiftKey: true }))).toEqual({ kind: "tool", tool: "rectangle" });
  expect(shortcutFor(key("KeyF", { altKey: true, shiftKey: true }))).toBe(null);
});

test("labels for tooltips", () => {
  expect(toolShortcutLabel("fib-retracement")).toBe("Alt + F");
  expect(toolShortcutLabel("rectangle")).toBe("Alt + Shift + R");
  expect(toolShortcutLabel("brush")).toBe(undefined);
});
