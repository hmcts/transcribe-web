import { describe, expect, it } from "vitest";
import {
  greetingFor,
  greetingHeading,
  londonHour,
  todayEyebrow,
  todayLabel,
} from "@/lib/hearings/greeting";

// December is GMT: London time is UTC.
const winter = (time: string) => new Date(`2026-12-17T${time}:00Z`);
// July is BST: London is one hour ahead of UTC.
const summer = (time: string) => new Date(`2026-07-01T${time}:00Z`);

describe("the greeting by the hour in London (P:2179-2180)", () => {
  it.each([
    ["00:00", "Good morning"],
    ["11:59", "Good morning"],
    ["12:00", "Good afternoon"],
    ["17:59", "Good afternoon"],
    ["18:00", "Good evening"],
    ["23:59", "Good evening"],
  ])("at %s in winter", (time, expected) => {
    expect(greetingFor(winter(time))).toBe(expected);
  });

  it.each([
    ["10:59", "Good morning"], // 11:59 BST
    ["11:00", "Good afternoon"], // 12:00 BST
    ["16:59", "Good afternoon"], // 17:59 BST
    ["17:00", "Good evening"], // 18:00 BST
  ])("at %s UTC in summer (BST), by the London clock and not the machine's", (time, expected) => {
    expect(greetingFor(summer(time))).toBe(expected);
  });

  it("reads midnight as hour 0, not 24", () => {
    expect(londonHour(winter("00:05"))).toBe(0);
    expect(londonHour(summer("23:30"))).toBe(0); // 00:30 BST the next day
  });
});

describe("the heading", () => {
  it("names the person after a comma", () => {
    expect(greetingHeading(winter("09:00"), "Alice Smith")).toBe(
      "Good morning, Alice Smith"
    );
  });

  it("is just the greeting when there is no name (no dangling comma)", () => {
    expect(greetingHeading(winter("09:00"), "")).toBe("Good morning");
    expect(greetingHeading(winter("09:00"), "   ")).toBe("Good morning");
  });
});

describe("the eyebrow", () => {
  it("is the London weekday and date, then the jurisdiction", () => {
    expect(todayLabel(winter("09:00"))).toBe("Thursday 17 December");
    expect(
      todayEyebrow(winter("09:00"), "Immigration and Asylum Chamber")
    ).toBe("Thursday 17 December · Immigration and Asylum Chamber");
  });

  it("takes the London day, so just after midnight BST is the next day", () => {
    expect(todayLabel(summer("23:30"))).toBe("Thursday 2 July");
  });

  it("leaves the separator out when there is no jurisdiction name", () => {
    expect(todayEyebrow(winter("09:00"), "")).toBe("Thursday 17 December");
  });
});
