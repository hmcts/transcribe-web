import { describe, expect, it } from "vitest";
import {
  formatIssuedDate,
  formatSavedTime,
  stateText,
} from "@/lib/decision/display";

// DIAAT-539 (P:2876): the state text of the toolbar.

const at = (h: number, m: number) => new Date(2026, 11, 15, h, m).toISOString();

describe("stateText", () => {
  it("is a draft that is not saved when nothing is stored", () => {
    expect(stateText("none", null, null)).toBe("draft, not saved yet");
    // Whatever time arrives with `none`, nothing is stored.
    expect(stateText("none", at(10, 42), null)).toBe("draft, not saved yet");
  });

  it("says when a draft was saved, as HH:MM", () => {
    expect(stateText("draft", at(9, 5), null)).toBe("draft, saved 09:05");
    expect(stateText("draft", at(23, 59), null)).toBe("draft, saved 23:59");
  });

  it("does not invent a time it does not have", () => {
    expect(stateText("draft", null, null)).toBe("draft, not saved yet");
    expect(stateText("draft", "not a date", null)).toBe("draft, not saved yet");
  });

  it("says ready decisions are ready to issue", () => {
    expect(stateText("ready", at(10, 42), null)).toBe(
      "ready to issue, saved 10:42"
    );
    expect(stateText("ready", null, null)).toBe("ready to issue");
  });

  it("says when it was issued, and that it is read only", () => {
    expect(
      stateText("issued", null, new Date(2026, 10, 26).toISOString())
    ).toBe("issued 26 Nov 2026, read only");
    expect(stateText("issued", null, null)).toBe("issued, read only");
  });
});

describe("the formats", () => {
  it("are null for a value that is not a date", () => {
    expect(formatSavedTime("nope")).toBeNull();
    expect(formatIssuedDate("nope")).toBeNull();
  });
});
