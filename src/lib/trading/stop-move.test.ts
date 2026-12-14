import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { clampStop, widensStop } from "./stop-move";

describe("stop moves", () => {
  it("a long's stop can go up, not down", () => {
    expect(clampStop(true, 59000, 59500)).toBe(59500);
    expect(clampStop(true, 59000, 58000)).toBe(59000);
    expect(widensStop(true, 59000, 58000)).toBe(true);
    expect(widensStop(true, 59000, 59500)).toBe(false);
  });
  it("a short's stop can go down, not up", () => {
    expect(clampStop(false, 61600, 61000)).toBe(61000);
    expect(clampStop(false, 61600, 62000)).toBe(61600);
    expect(widensStop(false, 61600, 62000)).toBe(true);
    expect(widensStop(false, 61600, 61000)).toBe(false);
  });
  it("with no stop yet, anything goes", () => {
    expect(clampStop(true, null, 1)).toBe(1);
    expect(widensStop(false, null, 99)).toBe(false);
  });
});
