import { describe, expect, it } from "vitest";
import { PAGE_ROUTES } from "@/lib/page-routes";
import { A11Y_EXCEPTIONS, exceptionProblems } from "./exceptions";

const GOOD = {
  rule: "color-contrast",
  criterion: "1.4.3",
  route: "/help",
  selector: ".help-banner",
  owner: "Accessibility lead",
  reviewBy: "2027-03-01",
  reason: "Third-party widget; replaced in phase 2.",
};
const NOW = new Date("2026-12-17T10:00:00Z");

describe("the accessibility exceptions", () => {
  it("are all complete, owned and in date (the recorded list)", () => {
    expect(exceptionProblems(A11Y_EXCEPTIONS, new Date(), PAGE_ROUTES)).toEqual(
      []
    );
  });

  it("accepts a complete entry", () => {
    expect(exceptionProblems([GOOD], NOW)).toEqual([]);
  });

  it.each([
    "rule",
    "criterion",
    "route",
    "selector",
    "owner",
    "reviewBy",
    "reason",
  ] as const)("fails an entry with no %s", (field) => {
    const problems = exceptionProblems([{ ...GOOD, [field]: "" }], NOW);
    expect(problems.join("\n")).toContain(`"${field}" is missing or empty`);
    const gone: Record<string, unknown> = { ...GOOD };
    delete gone[field];
    expect(exceptionProblems([gone], NOW).length).toBeGreaterThan(0);
  });

  it("fails a blank owner, and an owner of TBC in any case", () => {
    expect(exceptionProblems([{ ...GOOD, owner: "   " }], NOW)).not.toEqual([]);
    expect(exceptionProblems([{ ...GOOD, owner: "TBC" }], NOW)).toEqual([
      expect.stringContaining("TBC"),
    ]);
    expect(exceptionProblems([{ ...GOOD, owner: " tbc " }], NOW)).not.toEqual(
      []
    );
  });

  it("fails a review date that has passed, and accepts today", () => {
    expect(
      exceptionProblems([{ ...GOOD, reviewBy: "2026-12-16" }], NOW)
    ).toEqual([expect.stringContaining("has passed")]);
    expect(
      exceptionProblems([{ ...GOOD, reviewBy: "2026-12-17" }], NOW)
    ).toEqual([]);
  });

  it("fails a review date that is not a date", () => {
    expect(
      exceptionProblems([{ ...GOOD, reviewBy: "next month" }], NOW)
    ).toEqual([expect.stringContaining("YYYY-MM-DD")]);
    expect(
      exceptionProblems([{ ...GOOD, reviewBy: "2027-13-45" }], NOW)
    ).not.toEqual([]);
  });

  it("fails a criterion that is not a WCAG number", () => {
    expect(
      exceptionProblems([{ ...GOOD, criterion: "contrast" }], NOW)
    ).toEqual([expect.stringContaining("not a WCAG number")]);
  });

  it("fails a route that is not in PAGE_ROUTES (a mistyped exception is inert)", () => {
    expect(
      exceptionProblems([{ ...GOOD, route: "/hepl" }], NOW, PAGE_ROUTES)
    ).toEqual([expect.stringContaining("not in PAGE_ROUTES")]);
    expect(exceptionProblems([GOOD], NOW, PAGE_ROUTES)).toEqual([]);
    expect(
      exceptionProblems(
        [{ ...GOOD, route: "/recording/jobs/:id" }],
        NOW,
        PAGE_ROUTES
      )
    ).toEqual([]);
  });
});
