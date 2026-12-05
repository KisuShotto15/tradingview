import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { overlapsPlate, plateHeight, plateTop, tagTopBeside } from "./plate-order";

describe("plate geometry", () => {
  it("is the plate's height for its lines", () => {
    expect(plateHeight(1)).toBe(17);
    expect(plateHeight(3)).toBe(47);
  });
  it("centres the first line on the price and clamps inside the pane", () => {
    expect(plateTop(100, 500, 3)).toBe(91.5);
    expect(plateTop(490, 500, 3)).toBe(453);
    expect(plateTop(2, 500, 3)).toBe(0);
  });
});

describe("overlapsPlate", () => {
  it("catches a label on the last price and one under the extra lines", () => {
    expect(overlapsPlate(100, 100, 3, 500)).toBe(true);
    expect(overlapsPlate(130, 100, 3, 500)).toBe(true);
  });
  it("lets a label clear of the plate through, on either side", () => {
    // Plate 91.5..138.5; a 17px label centred at 147.5 starts at 139.
    expect(overlapsPlate(147.5, 100, 3, 500)).toBe(false);
    expect(overlapsPlate(83, 100, 3, 500)).toBe(false);
  });
  it("shrinks with the plate", () => {
    // Two lines: plate 91.5..123.5, a label centred at 133 starts at 124.5.
    expect(overlapsPlate(133, 100, 2, 500)).toBe(false);
  });
  it("ignores non-finite coordinates", () => {
    expect(overlapsPlate(NaN, 100, 3, 500)).toBe(false);
  });
});

describe("tagTopBeside", () => {
  it("puts the Low under the plate and the High over it", () => {
    expect(tagTopBeside("below", 100, 3, 500)).toBe(138.5);
    expect(tagTopBeside("above", 100, 3, 500)).toBe(74.5);
  });
  it("flips to the other side at the pane's edge", () => {
    // Plate clamped to 453..500: no room under it.
    expect(tagTopBeside("below", 490, 3, 500)).toBe(436);
    // Plate at 0..47: no room over it.
    expect(tagTopBeside("above", 2, 3, 500)).toBe(47);
  });
  it("goes under the plate past the pane when the room allows it", () => {
    expect(tagTopBeside("below", 490, 3, 500, 530)).toBe(500);
  });
});
