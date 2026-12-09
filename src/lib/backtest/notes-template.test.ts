import { test } from "node:test";
import { expect } from "@/test-utils/expect";
import { ENTRY_FIELDS, buildNotes } from "./notes-template";

test("buildNotes writes one journal line per answered label", () => {
  expect(buildNotes(ENTRY_FIELDS, ["price at -2σ", " back to VWAP ", ""])).toBe(
    "Qué veo: price at -2σ\nQué espero que pase: back to VWAP",
  );
});

test("buildNotes is empty when nothing was written", () => {
  expect(buildNotes(ENTRY_FIELDS, ["", "  "])).toBe("");
});
