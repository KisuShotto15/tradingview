import { describe, it } from "node:test";
import { expect } from "@/test-utils/expect";
import { fingerprint, ReportLimiter, shouldIgnore, toReport } from "./errors";

describe("shouldIgnore", () => {
  it("drops noise", () => {
    expect(shouldIgnore("ResizeObserver loop completed with undelivered notifications.", null)).toBe(true);
    expect(shouldIgnore("Script error.", null)).toBe(true);
    expect(shouldIgnore("TypeError: Failed to fetch", null)).toBe(true);
    expect(shouldIgnore("TypeError: x is undefined", "at f (chrome-extension://abc/x.js:1:2)")).toBe(true);
  });
  it("keeps real errors", () => {
    expect(shouldIgnore("TypeError: Cannot read properties of undefined (reading 'toFixed')", "at P (https://app/_next/a.js:1:2)")).toBe(false);
  });
});

describe("fingerprint", () => {
  it("ignores line and column so a rebuild does not split one bug", () => {
    const a = fingerprint("TypeError: x", "TypeError: x\n    at f (https://app/_next/static/chunks/a.js?v=1:10:20)");
    const b = fingerprint("TypeError: x", "TypeError: x\n    at f (https://app/_next/static/chunks/a.js?v=2:99:5)");
    expect(a).toBe(b);
  });
});

describe("ReportLimiter", () => {
  it("sends one per fingerprint per window, and caps the session", () => {
    const l = new ReportLimiter(1000, 3);
    expect(l.allow("a", 0)).toBe(true);
    expect(l.allow("a", 500)).toBe(false);
    expect(l.allow("a", 1500)).toBe(true);
    expect(l.allow("b", 1500)).toBe(true);
    expect(l.allow("c", 1500)).toBe(false);
  });
});

describe("toReport", () => {
  it("normalises errors and non-errors", () => {
    expect(toReport(new TypeError("boom"), "window", "https://x", "abc").message).toBe("TypeError: boom");
    expect(toReport("plain", "promise", "https://x", null).message).toBe("plain");
    expect(toReport({ code: 1 }, "promise", "https://x", null).stack).toBe(null);
  });
});

it("wallet extension rejections are noise", () => {
  expect(shouldIgnore('{"code":4900,"message":"The provider is disconnected from all chains."}', null)).toBe(true);
  expect(shouldIgnore('{"message":"x","stack":"Error: x\\n at s (chrome-extension://abc/background.js:1:2)"}', null)).toBe(true);
  expect(shouldIgnore("Error: Value is null", null)).toBe(false);
});
