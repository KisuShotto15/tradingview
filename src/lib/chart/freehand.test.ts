import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { chaikin, ptsToD } from "./freehand";

describe("chaikin", () => {
  it("keeps the end points and cuts the corners", () => {
    const out = chaikin([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }], 1);
    expect(out[0]).toEqual({ x: 0, y: 0 });
    expect(out[out.length - 1]).toEqual({ x: 4, y: 4 });
    expect(out.length).toBe(6);
    expect(out[2]).toEqual({ x: 3, y: 0 });
  });
  it("leaves two points alone", () => {
    expect(chaikin([{ x: 0, y: 0 }, { x: 1, y: 1 }]).length).toBe(2);
  });
});

describe("ptsToD", () => {
  it("draws a polyline", () => {
    expect(ptsToD([{ x: 0, y: 0 }, { x: 1.25, y: 2 }])).toBe("M 0.0 0.0 L 1.3 2.0");
    expect(ptsToD([{ x: 0, y: 0 }])).toBe("");
  });
});
