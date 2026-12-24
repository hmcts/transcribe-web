import { describe, expect, it } from "vitest";
import { formatWhen } from "@/lib/decision/format-when";

// DIAAT-543 (P:2899-2913): "Today, 11:40", "Yesterday, 16:22", "4 Dec 2026, 17:05". The zone is passed so
// the answer does not depend on the machine's.

const NOW = new Date("2026-12-16T12:00:00Z");
const London = "Europe/London";

describe("formatWhen", () => {
  it("says Today with the time, 24-hour", () => {
    expect(formatWhen("2026-12-16T11:40:00Z", NOW, London)).toBe(
      "Today, 11:40"
    );
    expect(formatWhen("2026-12-16T00:05:00Z", NOW, London)).toBe(
      "Today, 00:05"
    );
  });

  it("says Yesterday with the time", () => {
    expect(formatWhen("2026-12-15T16:22:00Z", NOW, London)).toBe(
      "Yesterday, 16:22"
    );
  });

  it("gives the date and time for anything older", () => {
    expect(formatWhen("2026-12-04T17:05:00Z", NOW, London)).toBe(
      "4 Dec 2026, 17:05"
    );
    // In September London is an hour ahead of UTC.
    expect(formatWhen("2025-09-30T09:00:00Z", NOW, London)).toBe(
      "30 Sep 2025, 10:00"
    );
  });

  it("counts the day in the given zone, not in UTC", () => {
    // 23:30 UTC on the 15th is 10:30 on the 16th in Sydney.
    expect(formatWhen("2026-12-15T23:30:00Z", NOW, "Australia/Sydney")).toBe(
      "Today, 10:30"
    );
    // Midnight UTC is still the 15th in New York.
    expect(formatWhen("2026-12-16T01:00:00Z", NOW, "America/New_York")).toBe(
      "Yesterday, 20:00"
    );
  });

  it("finds yesterday across a month and a year end", () => {
    const newYear = new Date("2027-01-01T10:00:00Z");
    expect(formatWhen("2026-12-31T22:15:00Z", newYear, London)).toBe(
      "Yesterday, 22:15"
    );
    const march = new Date("2026-03-01T10:00:00Z");
    expect(formatWhen("2026-02-28T08:00:00Z", march, London)).toBe(
      "Yesterday, 08:00"
    );
  });

  it("is not thrown by a clock change", () => {
    // 29 March 2026: the clocks went forward in London at 01:00 UTC.
    const now = new Date("2026-03-29T12:00:00Z");
    expect(formatWhen("2026-03-28T23:30:00Z", now, London)).toBe(
      "Yesterday, 23:30"
    );
    expect(formatWhen("2026-03-29T02:30:00Z", now, London)).toBe(
      "Today, 03:30"
    );
  });

  it("returns what it was given when it is not a date", () => {
    expect(formatWhen("not a date", NOW, London)).toBe("not a date");
  });

  it("uses the machine's own zone and the clock when none is given", () => {
    const stamp = new Date().toISOString();
    expect(formatWhen(stamp)).toMatch(/^Today, \d\d:\d\d$/);
  });
});
