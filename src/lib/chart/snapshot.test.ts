import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { substituteCssVars } from "./snapshot";

const vars: Record<string, string> = {
  "--font-mono": ' "JetBrains Mono", "JetBrains Mono Fallback"',
  "--color-tv-red": "#f23645",
};
const lookup = (n: string) => vars[n] ?? "";

describe("substituteCssVars", () => {
  it("keeps a quoted font list from closing the attribute", () => {
    const out = substituteCssVars('<text font-family="var(--font-mono), monospace">1</text>', lookup);
    expect(out).toBe(`<text font-family="'JetBrains Mono', 'JetBrains Mono Fallback', monospace">1</text>`);
  });

  it("inlines colours and falls back when a token is unset", () => {
    expect(substituteCssVars('fill="var(--color-tv-red)"', lookup)).toBe('fill="#f23645"');
    expect(substituteCssVars('fill="var(--nope, #fff)"', lookup)).toBe('fill="#fff"');
    expect(substituteCssVars('fill="var(--nope)"', lookup)).toBe('fill="transparent"');
  });

  it("escapes markup characters a value could carry", () => {
    const out = substituteCssVars('x="var(--odd)"', () => "a<b & c");
    expect(out).toBe('x="a&lt;b &amp; c"');
  });
});
