import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatHearingDate,
  formatHearingDates,
  isHearingDate,
  londonDate,
  todayInLondon,
} from "@/lib/recording/hearing-date";

afterEach(() => {
  vi.useRealTimers();
});

describe("isHearingDate", () => {
  it.each(["2026-11-12", "2024-02-29", "1999-01-01"])("accepts %s", (value) => {
    expect(isHearingDate(value)).toBe(true);
  });

  it.each([
    "",
    "2026-11-1",
    "12/11/2026",
    "2026-02-30",
    "2025-02-29",
    "2026-13-01",
    " 2026-11-12",
  ])("refuses %j", (value) => {
    expect(isHearingDate(value)).toBe(false);
  });
});

describe("todayInLondon", () => {
  it("is the date in London, not in UTC, just after midnight in summer", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-01T23:30:00Z"));
    expect(todayInLondon()).toBe("2026-07-02");
  });

  it("is the UTC date in winter", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T23:30:00Z"));
    expect(todayInLondon()).toBe("2026-12-01");
  });
});

describe("formatHearingDate", () => {
  it("reads as a date, whatever the browser's time zone", () => {
    expect(formatHearingDate("2026-11-02")).toBe("2 November 2026");
  });

  it("shows a value that is not a date as it is", () => {
    expect(formatHearingDate("soon")).toBe("soon");
  });
});

describe("londonDate", () => {
  it("is the date in London, an hour on from UTC in summer", () => {
    expect(londonDate(new Date("2026-07-01T23:30:00Z"))).toBe("2026-07-02");
    expect(londonDate(new Date("2026-12-01T23:30:00Z"))).toBe("2026-12-01");
  });
});

// DIAAT-459: when a hearing of several days sat.
describe("formatHearingDates", () => {
  it.each([
    ["2026-12-01", "2026-12-01", "1 December 2026"],
    ["2026-12-01", "2026-12-03", "1 to 3 December 2026"],
    ["2026-11-30", "2026-12-02", "30 November to 2 December 2026"],
    ["2026-12-31", "2027-01-02", "31 December 2026 to 2 January 2027"],
    ["2026-12-01", "not a date", "1 December 2026 to not a date"],
  ])("%s to %s is %j", (first, last, text) => {
    expect(formatHearingDates(first, last)).toBe(text);
  });

  it("can shorten the months, as a table does", () => {
    expect(formatHearingDates("2026-11-30", "2026-12-02", "short")).toBe(
      "30 Nov to 2 Dec 2026"
    );
    expect(formatHearingDate("2026-12-01", "short")).toBe("1 Dec 2026");
  });
});
