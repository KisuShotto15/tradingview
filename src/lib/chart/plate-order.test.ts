import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { overlapsPlate, plateHeight } from "./plate-order";

describe("overlapsPlate", () => {
  it("is the plate's height for its lines", () => {
    expect(plateHeight(1)).toBe(17);
    expect(plateHeight(3)).toBe(47);
  });
  it("catches a label on the last price and one under the extra lines", () => {
    expect(overlapsPlate(100, 100, 3)).toBe(true);
    expect(overlapsPlate(130, 100, 3)).toBe(true);
  });
  it("lets a label clear of the plate through, on either side", () => {
    // Plate 91.5..138.5; a 17px label centred at 147.5 starts at 139.
    expect(overlapsPlate(147.5, 100, 3)).toBe(false);
    expect(overlapsPlate(83, 100, 3)).toBe(false);
  });
  it("shrinks with the plate", () => {
    // Two lines: plate 91.5..123.5, a label centred at 133 starts at 124.5.
    expect(overlapsPlate(133, 100, 2)).toBe(false);
  });
  it("ignores non-finite coordinates", () => {
    expect(overlapsPlate(NaN, 100, 3)).toBe(false);
  });
});
