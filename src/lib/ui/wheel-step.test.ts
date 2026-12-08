import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { wheelIndexAt, wheelPos } from "./wheel-step";

test("the wheel follows the finger 1:1, up = next", () => {
  expect(wheelPos(2, 0, 6, 24)).toBe(2);
  expect(wheelPos(2, -12, 6, 24)).toBe(2.5);
  expect(wheelPos(1, -72, 6, 24)).toBe(4);
  expect(wheelPos(3, 48, 6, 24)).toBe(1);
});

test("the value under the finger is the nearest one", () => {
  expect(wheelIndexAt(wheelPos(2, -10, 6, 24), 6)).toBe(2);
  expect(wheelIndexAt(wheelPos(2, -14, 6, 24), 6)).toBe(3);
  expect(wheelIndexAt(wheelPos(2, 14, 6, 24), 6)).toBe(1);
});

test("past either end it gives way less than half a step and stays clamped", () => {
  const top = wheelPos(4, -500, 6, 24);
  expect(top > 5 && top < 5.5).toBe(true);
  expect(wheelIndexAt(top, 6)).toBe(5);
  const bottom = wheelPos(1, 500, 6, 24);
  expect(bottom < 0 && bottom > -0.5).toBe(true);
  expect(wheelIndexAt(bottom, 6)).toBe(0);
});

test("an empty list is index 0", () => {
  expect(wheelPos(0, -100, 0, 24)).toBe(0);
  expect(wheelIndexAt(3, 0)).toBe(0);
});
