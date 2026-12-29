import { describe, expect, it } from "vitest";
import {
  judgeDisplayName,
  judgeSpeakerLabel,
  nameProblem,
  savedJudgeName,
  tidyName,
} from "@/lib/judge-name";

const EMAIL = "DDJ.Gareth.McMahon@ejudiciary.net";

describe("the judge's name on hearing documents", () => {
  it("is the name they saved", () => {
    const user = { email: EMAIL, preferred_name: "District Judge McMahon" };
    expect(judgeDisplayName(user)).toBe("District Judge McMahon");
    expect(savedJudgeName(user)).toBe("District Judge McMahon");
  });

  it("is the name from their email until they save one", () => {
    for (const preferred_name of [null, undefined, "   "]) {
      expect(judgeDisplayName({ email: EMAIL, preferred_name })).toBe(
        "G McMahon"
      );
    }
    expect(judgeDisplayName(null)).toBe("");
  });

  it("labels the judge in the transcript with their saved name as they wrote it", () => {
    expect(
      judgeSpeakerLabel(
        { email: EMAIL, preferred_name: "HHJ McMahon" },
        "Speaker"
      )
    ).toBe("HHJ McMahon");
    expect(
      judgeSpeakerLabel({ email: EMAIL, preferred_name: null }, "Speaker")
    ).toBe("Judge G McMahon");
    expect(
      judgeSpeakerLabel({ email: "", preferred_name: null }, "Speaker")
    ).toBe("Speaker");
  });

  it("is saved on one line with single spaces, and never blank or too long", () => {
    expect(tidyName("  HHJ   Alice\nSmith ")).toBe("HHJ Alice Smith");
    expect(nameProblem("HHJ Alice Smith")).toBeNull();
    expect(nameProblem("   ")).toBe(
      "Enter the name to show on hearing documents."
    );
    expect(nameProblem("A".repeat(201))).toBe(
      "The name must be 200 characters or fewer."
    );
  });
});
