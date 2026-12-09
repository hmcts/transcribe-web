import { describe, expect, it } from "vitest";
import { checkCaseReference } from "@/lib/recording/case-reference";

// DIAAT-459: a typed case reference is checked as the API checks it
// (CaseReferenceRequest in transcribe-api).

const ONE_LINE =
  "Case reference must be one line of text, without tabs or hidden characters";

describe("checkCaseReference", () => {
  it.each([
    ["PA/12345/2026", "PA/12345/2026"],
    ["  1234567/2024\u00a0", "1234567/2024"],
    ["x".repeat(200), "x".repeat(200)],
    ["\u{1f600}".repeat(200), "\u{1f600}".repeat(200)],
    [
      "Llys Cyflogaeth – 1234567/2024 (Ail)",
      "Llys Cyflogaeth – 1234567/2024 (Ail)",
    ],
  ])("takes %j as %j", (typed, caseReference) => {
    expect(checkCaseReference(typed)).toEqual({ ok: true, caseReference });
  });

  it.each(["", "   ", "\t"])("asks for one in place of %j", (typed) => {
    expect(checkCaseReference(typed)).toEqual({
      ok: false,
      error: "Enter a case reference",
    });
  });

  it("refuses more than 200 characters", () => {
    expect(checkCaseReference("x".repeat(201))).toEqual({
      ok: false,
      error: "Case reference must be 200 characters or fewer",
    });
  });

  it.each([
    "PA/1\n2026",
    "PA/1\t2026",
    "PA/1\u00002026",
    "PA/1\u20282026",
    "PA/1\u202e2026",
    "PA/1\u200b2026",
    "PA/1\ud8002026",
  ])("refuses %j", (typed) => {
    expect(checkCaseReference(typed)).toEqual({ ok: false, error: ONE_LINE });
  });
});
