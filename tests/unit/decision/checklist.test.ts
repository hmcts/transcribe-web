import { describe, expect, it } from "vitest";
import {
  checklistHeading,
  checklistRows,
  chipHiddenText,
  chipKindOf,
  errorLinks,
  gapsByTag,
  progressOf,
} from "@/lib/decision/checklist";
import type { Block, Gap } from "@/lib/decision/types";
import {
  completeDocument,
  incompleteDocument,
  issuedDocument,
} from "../../fixtures/decision-document";

// DIAAT-542 AC 4.1.1, DIAAT-541: the words of the checklist, the bar and the chips, from the API's gaps.

const block = (over: Partial<Block>): Block => ({
  ...completeDocument().blocks.Appellant,
  ...over,
});

describe("checklistHeading", () => {
  it("is Ready to issue with nothing left", () => {
    expect(checklistHeading(completeDocument())).toBe("Ready to issue");
  });
  it("counts what is left, singular and plural", () => {
    const doc = incompleteDocument();
    expect(checklistHeading(doc)).toBe("3 things to finish");
    doc.gaps = doc.gaps.slice(0, 1);
    expect(checklistHeading(doc)).toBe("1 thing to finish");
  });
  it("is Issued once issued, whatever is listed", () => {
    expect(checklistHeading(issuedDocument())).toBe("Issued");
    const doc = { ...incompleteDocument(), state: "issued" as const };
    expect(checklistHeading(doc)).toBe("Issued");
  });
});

describe("progressOf", () => {
  it("is the share done, in whole numbers, with its words", () => {
    expect(progressOf(incompleteDocument())).toEqual({
      done: 3,
      total: 5,
      percent: 60,
      text: "3 of 5 done",
      pending: true,
    });
  });
  it("is complete and not pending when all is done", () => {
    const progress = progressOf(completeDocument());
    expect(progress).toMatchObject({ percent: 100, pending: false });
  });
  it("rounds and clamps", () => {
    const doc = completeDocument();
    doc.progress = { done: 1, total: 3 };
    expect(progressOf(doc)?.percent).toBe(33);
    doc.progress = { done: 9, total: 3 };
    expect(progressOf(doc)).toMatchObject({ done: 3, percent: 100 });
    doc.progress = { done: -1, total: 3 };
    expect(progressOf(doc)).toMatchObject({ done: 0, percent: 0 });
  });
  it("is pending while a gap is listed even if the count says all done", () => {
    const doc = incompleteDocument();
    doc.progress = { done: 5, total: 5 };
    expect(progressOf(doc)?.pending).toBe(true);
  });
  it("is null with nothing to count", () => {
    const doc = completeDocument();
    doc.progress = { done: 0, total: 0 };
    expect(progressOf(doc)).toBeNull();
  });
});

describe("checklistRows", () => {
  it("lists each gap by kind, in order, then what is done", () => {
    const rows = checklistRows(incompleteDocument());
    expect(rows).toEqual([
      {
        kind: "todo",
        key: "question:Appellant",
        tag: "Appellant",
        label: "Appellant name",
        sub: "Question in Details",
        action: "add",
      },
      {
        kind: "todo",
        key: "invalid:HearingDate",
        tag: "HearingDate",
        label: "Date of hearing",
        sub: "Enter the date as day, month and year.",
        action: "change",
      },
      {
        kind: "todo",
        key: "dictated:Reasons",
        tag: "Reasons",
        label: "Reasons",
        sub: "Dictated section is empty",
        action: "dictate",
      },
      {
        kind: "ok",
        key: "ok-benchnotes",
        text: "BenchNotes filled 1 box (legal issues)",
      },
    ]);
  });

  it("says the questions are answered only when no question or invalid answer is left", () => {
    const doc = incompleteDocument();
    // A dictated gap alone does not stop it.
    doc.gaps = doc.gaps.filter((gap) => gap.kind === "dictated");
    expect(
      checklistRows(doc).map((row) => row.kind === "ok" && row.text)
    ).toContain("All the questions in Details are answered");
    // An invalid answer does.
    doc.gaps = [{ tag: "D", label: "D", kind: "invalid", message: "No" }];
    expect(
      checklistRows(doc).some(
        (row) =>
          row.kind === "ok" &&
          row.text === "All the questions in Details are answered"
      )
    ).toBe(false);
  });

  it("lists the BenchNotes boxes lower-cased, and leaves the row out at 0", () => {
    const doc = completeDocument();
    expect(checklistRows(doc)).toEqual([
      {
        kind: "ok",
        key: "ok-questions",
        text: "All the questions in Details are answered",
      },
      {
        kind: "ok",
        key: "ok-benchnotes",
        text: "BenchNotes filled 2 boxes (legal issues, summary)",
      },
    ]);
    doc.benchnotes_filled = [];
    expect(checklistRows(doc)).toHaveLength(1);
  });

  it("words an invalid answer with no message", () => {
    const doc = completeDocument();
    doc.gaps = [{ tag: "D", label: "Date", kind: "invalid" }];
    expect(checklistRows(doc)[0]).toMatchObject({
      sub: "This answer is not valid",
    });
  });
});

describe("chips", () => {
  const gaps: Gap[] = [
    { tag: "A", label: "A", kind: "invalid", message: "Too long" },
    { tag: "B", label: "B", kind: "question" },
  ];
  it("maps a block's state to its chip", () => {
    const byTag = gapsByTag(gaps);
    expect(chipKindOf(block({ tag: "A", state: "gap" }), byTag.get("A"))).toBe(
      "invalid"
    );
    expect(chipKindOf(block({ tag: "B", state: "gap" }), byTag.get("B"))).toBe(
      "question"
    );
    // A gap the API did not list is still a question to answer.
    expect(chipKindOf(block({ state: "gap" }), undefined)).toBe("question");
    expect(chipKindOf(block({ state: "empty_dictated" }), undefined)).toBe(
      "dictated"
    );
    expect(chipKindOf(block({ state: "empty_optional" }), undefined)).toBe(
      "optional"
    );
    expect(
      chipKindOf(block({ state: "empty_optional", depends_on: "Q" }), undefined)
    ).toBe("depends");
    expect(
      chipKindOf(
        block({
          state: "empty_optional",
          source: { kind: "benchnotes", text: "x" },
        }),
        undefined
      )
    ).toBe("depends");
    expect(chipKindOf(block({ state: "filled" }), undefined)).toBeNull();
  });

  it("keeps the first gap of a tag", () => {
    const first: Gap = { tag: "X", label: "1", kind: "question" };
    expect(gapsByTag([first, { ...first, label: "2" }]).get("X")).toBe(first);
  });

  it("words the hidden text of a button chip", () => {
    expect(chipHiddenText("question", undefined)).toBe("— missing, add it");
    expect(chipHiddenText("invalid", gaps[0])).toBe("— Too long Change it.");
    expect(chipHiddenText("invalid", undefined)).toBe("— not valid, change it");
  });
});

describe("errorLinks", () => {
  it("links questions to Details and dictated sections to Notes, lower-casing the label", () => {
    expect(errorLinks(incompleteDocument().gaps, "h-1")).toEqual([
      {
        key: "question:Appellant",
        href: "/hearing/h-1/details#f-Appellant",
        text: "Enter appellant name",
      },
      {
        key: "invalid:HearingDate",
        href: "/hearing/h-1/details#f-HearingDate",
        text: "Date of hearing: Enter the date as day, month and year.",
      },
      {
        key: "dictated:Reasons",
        href: "/hearing/h-1/notes/Reasons",
        text: "Dictate or type “Reasons”",
      },
    ]);
  });

  it("encodes a tag with spaces and slashes in both places", () => {
    const links = errorLinks(
      [
        { tag: "Case no/1", label: "Case no", kind: "question" },
        { tag: "Day 1/2", label: "Day", kind: "dictated" },
      ],
      "current"
    );
    expect(links[0].href).toBe("/hearing/current/details#f-Case-20-no-2f-1");
    expect(links[1].href).toBe("/hearing/current/notes/Day%201%2F2");
  });
});
