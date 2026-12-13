import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { safeNextPath } from "./safe-next";

test("keeps same-origin paths", () => {
  expect(safeNextPath("/")).toBe("/");
  expect(safeNextPath("/chart?s=BTCUSDT#x")).toBe("/chart?s=BTCUSDT#x");
  expect(safeNextPath(null)).toBe("/");
});

test("refuses anything that leaves the origin", () => {
  for (const bad of ["@evil.example", ".evil.example", "//evil.example", "/\\evil.example",
    "/\t/evil.example", "https://evil.example", "javascript:alert(1)", ""]) {
    expect(safeNextPath(bad)).toBe("/");
  }
});
