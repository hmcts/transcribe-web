import { describe, expect, it } from "vitest";
import { updatedWhen } from "@/lib/hearings/updated-label";

const NOW = new Date("2026-12-09T12:00:00Z");

describe("updatedWhen", () => {
  it.each([
    ["2026-12-09T11:59:30Z", "just now"],
    ["2026-12-09T12:00:30Z", "just now"],
    ["2026-12-09T11:55:00Z", "5 minutes ago"],
    ["2026-12-09T09:00:00Z", "about 3 hours ago"],
    ["2026-12-06T12:00:00Z", "3 days ago"],
  ])("%s reads %s", (moment, expected) => {
    expect(updatedWhen(moment, NOW)).toBe(expected);
  });

  it("gives a date once it is over a week old", () => {
    expect(updatedWhen("2026-11-20T12:00:00Z", NOW)).toBe("Nov 20, 2026");
  });

  it("is null for a missing or invalid time", () => {
    expect(updatedWhen(null, NOW)).toBeNull();
    expect(updatedWhen(undefined, NOW)).toBeNull();
    expect(updatedWhen("", NOW)).toBeNull();
    expect(updatedWhen("not a date", NOW)).toBeNull();
  });
});
