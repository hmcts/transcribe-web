import { describe, expect, it } from "vitest";
import {
  askForFieldsSummaryFocus,
  boxesText,
  chosenAnnouncement,
  FORMAT_HINT,
  foundCounts,
  isDuplicateName,
  isMissingRoute,
  kindsText,
  looksBlockedByTheWaf,
  NOT_REACHED,
  refusalText,
  SOMETHING_WENT_WRONG,
  sizeText,
  takeFieldsSummaryFocus,
} from "@/lib/template-upload";
import {
  type TemplateInspection,
  TemplateRefusedError,
} from "@/lib/templates-api";

// DIAAT-563 templates-15: the words and counts of the Upload page.

function inspection(
  kinds: ("text" | "dropdown" | "date")[],
  dictated: string[] = []
): TemplateInspection {
  const boxes = kinds.map((kind, i) => ({
    key: `Box${i}`,
    label: `Box${i}`,
    kind,
    count: 1,
  }));
  return {
    file_name: "a.docx",
    size: 43_000,
    name_suggestion: "A",
    boxes,
    counts: {
      text: kinds.filter((k) => k === "text").length,
      dropdown: kinds.filter((k) => k === "dropdown").length,
      date: kinds.filter((k) => k === "date").length,
    },
    proposals: Object.fromEntries(
      dictated.map((key) => [key, { type: "dictated" as const }])
    ),
  };
}

describe("what was found", () => {
  it("takes a dictated section out of the text boxes", () => {
    const found = foundCounts(
      inspection(
        [
          "text",
          "text",
          "text",
          "text",
          "text",
          "text",
          "dropdown",
          "dropdown",
          "date",
        ],
        ["Box5"]
      )
    );
    expect(found).toEqual({
      total: 9,
      text: 5,
      dropdown: 2,
      date: 1,
      dictated: 1,
    });
    expect(boxesText(found.total)).toBe("9 boxes");
    expect(kindsText(found)).toBe(
      "5 text, 2 dropdowns, 1 date and 1 that looks like a dictated section"
    );
    expect(chosenAnnouncement(found)).toBe("File chosen. We found 9 boxes.");
  });

  it("gets the singular and the plural right", () => {
    const one = foundCounts(inspection(["date"]));
    expect(boxesText(one.total)).toBe("1 box");
    expect(kindsText(one)).toBe("1 date");
    expect(chosenAnnouncement(one)).toBe("File chosen. We found 1 box.");

    const many = foundCounts(
      inspection(["dropdown", "date", "date", "text", "text"], ["Box3", "Box4"])
    );
    expect(kindsText(many)).toBe(
      "1 dropdown, 2 dates and 2 that look like dictated sections"
    );
  });

  it("leaves out a kind that has none", () => {
    expect(kindsText(foundCounts(inspection(["text", "text"])))).toBe("2 text");
    expect(kindsText(foundCounts(inspection(["text", "date"], ["Box0"])))).toBe(
      "1 date and 1 that looks like a dictated section"
    );
  });

  it("does not count a dictated proposal for a box that is not text", () => {
    const found = foundCounts(inspection(["dropdown"], ["Box0"]));
    expect(found.dictated).toBe(0);
  });
});

describe("the page's small words", () => {
  it("reads the size limit from the API's constant", () => {
    expect(FORMAT_HINT).toBe("Word documents only (.docx), up to 2 MB");
  });

  it("shows sizes in kilobytes, at least 1", () => {
    expect(sizeText(43_008)).toBe("42 KB");
    expect(sizeText(10)).toBe("1 KB");
  });

  it("shows the API's message, a network message when there is no answer, and not the client's own text", () => {
    expect(
      refusalText(
        new TemplateRefusedError("Upload a Word document (.docx).", [], 400)
      )
    ).toBe("Upload a Word document (.docx).");
    expect(refusalText(new TypeError("Failed to fetch"))).toBe(NOT_REACHED);
    expect(
      refusalText(new TemplateRefusedError("HTTP error! status: 500", [], 500))
    ).toBe(SOMETHING_WENT_WRONG);
  });

  it("knows a missing route, a duplicate name and a WAF block", () => {
    expect(isMissingRoute(new TemplateRefusedError("x", [], 404))).toBe(true);
    expect(isMissingRoute(new TemplateRefusedError("x", [], 405))).toBe(true);
    expect(isMissingRoute(new TemplateRefusedError("x", [], 400))).toBe(false);
    expect(
      isDuplicateName(
        new TemplateRefusedError(
          "There is already a template called “Bail” in this jurisdiction.",
          [],
          400
        )
      )
    ).toBe(true);
    expect(isDuplicateName(new TemplateRefusedError("Other", [], 400))).toBe(
      false
    );
    expect(
      looksBlockedByTheWaf(
        new TemplateRefusedError("HTTP error! status: 403", [], 403)
      )
    ).toBe(true);
    expect(
      looksBlockedByTheWaf(
        new TemplateRefusedError("You may not do that.", [], 403)
      )
    ).toBe(false);
  });
});

describe("the note for the Fields step", () => {
  it("is taken once, by the template it was left for", () => {
    askForFieldsSummaryFocus("t1");
    expect(takeFieldsSummaryFocus("t2")).toBe(false);
    expect(takeFieldsSummaryFocus("t1")).toBe(true);
    expect(takeFieldsSummaryFocus("t1")).toBe(false);
  });
});
