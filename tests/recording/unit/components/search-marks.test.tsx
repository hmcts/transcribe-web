import { describe, expect, it } from "vitest";
import { markClassName } from "@/components/recording/transcript/search-marks";

const classesOf = (current: boolean, opens: boolean, closes: boolean) =>
  markClassName({ current, opens, closes }).split(" ");

describe("markClassName", () => {
  it("rounds a match drawn in parts only at its ends", () => {
    const rounding = (opens: boolean, closes: boolean) =>
      classesOf(false, opens, closes).filter((c) => c.startsWith("rounded"));
    expect(rounding(true, true)).toEqual(["rounded-sm"]);
    expect(rounding(true, false)).toEqual(["rounded-l-sm"]);
    expect(rounding(false, true)).toEqual(["rounded-r-sm"]);
    expect(rounding(false, false)).toEqual([]);
  });

  it("outlines only the current match, and a match drawn in parts only along its outside", () => {
    const clipping = (opens: boolean, closes: boolean) =>
      classesOf(true, opens, closes).filter((c) => c.startsWith("[clip-path"));
    expect(classesOf(true, true, true)).toContain("ring-2");
    expect(classesOf(false, true, true)).not.toContain("ring-2");
    expect(clipping(true, true)).toEqual([]);
    expect(clipping(true, false)).toEqual([
      "[clip-path:inset(-3px_0_-3px_-3px)]",
    ]);
    expect(clipping(false, true)).toEqual([
      "[clip-path:inset(-3px_-3px_-3px_0)]",
    ]);
    expect(clipping(false, false)).toEqual(["[clip-path:inset(-3px_0)]"]);
    expect(
      classesOf(false, false, false).filter((c) => c.startsWith("[clip-path"))
    ).toEqual([]);
  });
});
