import { describe, expect, it } from "vitest";
import type { AvailableTemplate } from "@/lib/templates-api";
import {
  answersHeading,
  detailsFieldId,
  detailsFieldIdOf,
  detailsProblems,
  formOrder,
  groupsOfForm,
  inSentence,
  problemText,
  questionsToAnswer,
  templateSummaryLine,
} from "@/lib/workspace/details";

// DIAAT-559, workspace-16: the pure parts of the Details tab.

const template: AvailableTemplate = {
  id: "t1",
  name: "Judgment",
  service: null,
  sections: [{ tag: "Background", label: "Background" }],
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Title",
      label: "First party is the",
      type: "dropdown",
      required: true,
      options: [],
    },
    {
      tag: "Rep",
      label: "Representative",
      type: "text",
      required: false,
      options: [],
    },
    {
      tag: "IAC",
      label: "IAC reference",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "When",
      label: "Hearing date",
      type: "date",
      required: false,
      options: [],
    },
    {
      tag: "Name",
      label: "Judge's name",
      type: "text",
      required: true,
      options: [],
      prefill: "judge_name",
    },
  ],
};

describe("inSentence", () => {
  it.each([
    ["Case number", "case number"],
    ["IAC reference", "IAC reference"],
    ["Appellant's name", "appellant's name"],
    ["  Venue ", "venue"],
    ["", ""],
  ])("%j reads as %j", (label, expected) => {
    expect(inSentence(label)).toBe(expected);
  });
});

describe("problemText", () => {
  const field = (index: number) => template.fields[index];
  it("says Enter for a typed answer and Select for a choice", () => {
    expect(problemText(field(0), "Case number is required")).toBe(
      "Enter case number"
    );
    expect(problemText(field(1), "First party is the is required")).toBe(
      "Select first party is the"
    );
    expect(problemText(field(3), "IAC reference is required")).toBe(
      "Enter IAC reference"
    );
  });
  it("keeps any other message as it is (a date that is not a date)", () => {
    expect(problemText(field(4), "Enter Hearing date as DD/MM/YYYY")).toBe(
      "Enter Hearing date as DD/MM/YYYY"
    );
  });
  it("is empty with no message", () => {
    expect(problemText(field(0), undefined)).toBe("");
  });
});

describe("field ids", () => {
  it("follow the template's order, and are null for a tag it does not ask", () => {
    expect(detailsFieldId(2)).toBe("details-field-2");
    expect(detailsFieldIdOf(template, "Rep")).toBe("details-field-2");
    expect(detailsFieldIdOf(template, "Missing")).toBeNull();
    // A tag that is an object property name is not a field (ownValue's rule elsewhere).
    expect(detailsFieldIdOf(template, "__proto__")).toBeNull();
  });
});

describe("detailsProblems and questionsToAnswer", () => {
  it("lists problems in the template's order, not the order of the errors", () => {
    const problems = detailsProblems(template, {
      IAC: "IAC reference is required",
      Reference: "Case number is required",
    });
    expect(problems.map((p) => [p.tag, p.id, p.text])).toEqual([
      ["Reference", "details-field-0", "Enter case number"],
      ["IAC", "details-field-3", "Enter IAC reference"],
    ]);
  });

  it("lists what is left to answer, counting the judge's name as an answer once it is filled in", () => {
    const left = (name: string) =>
      questionsToAnswer(template, { Reference: "1/2026" }, name).map(
        (p) => p.tag
      );
    expect(left("")).toEqual(["Title", "IAC", "Name"]);
    expect(left("Judge Smith")).toEqual(["Title", "IAC"]);
  });

  it("counts a date typed that is not a date", () => {
    expect(
      questionsToAnswer(
        template,
        { When: "tomorrow", Reference: "x", Title: "a", IAC: "i" },
        "J"
      ).map((p) => p.tag)
    ).toEqual(["When"]);
  });
});

describe("the counts", () => {
  it("says how many questions and dictated sections, with the plural right", () => {
    expect(templateSummaryLine(template)).toBe(
      "6 questions, 1 dictated section"
    );
    expect(
      templateSummaryLine({
        ...template,
        fields: template.fields.slice(0, 1),
        sections: [],
      })
    ).toBe("1 question, 0 dictated sections");
  });
  it("leaves out sections an older API does not list", () => {
    expect(templateSummaryLine({ ...template, sections: undefined })).toBe(
      "6 questions"
    );
  });
  it("heads the rail with what is left", () => {
    expect(answersHeading(0)).toBe("All questions answered");
    expect(answersHeading(1)).toBe("1 question to answer");
    expect(answersHeading(5)).toBe("5 questions to answer");
  });
});

describe("groups (D31, S-4.5)", () => {
  const field = (tag: string, group?: string | null) => ({
    tag,
    label: tag,
    type: "text" as const,
    required: true,
    options: [],
    ...(group !== undefined && { group }),
  });

  it("is null when no question names a group, so a template with none is one list", () => {
    expect(groupsOfForm([field("A"), field("B", null), field("C", "  ")])).toBe(
      null
    );
    expect(groupsOfForm([])).toBe(null);
  });

  it("lists the groups in order of first appearance, an unnamed question in 'Questions'", () => {
    expect(
      groupsOfForm([
        field("A", "Parties"),
        field("B"),
        field("C", " Parties "),
        field("D", "Decision"),
      ])
    ).toEqual([
      { name: "Parties", indexes: [0, 2] },
      { name: "Questions", indexes: [1] },
      { name: "Decision", indexes: [3] },
    ]);
  });

  it("keeps two names that differ only by case apart, as the API does", () => {
    expect(
      groupsOfForm([field("A", "Parties"), field("B", "parties")])?.map(
        (g) => g.name
      )
    ).toEqual(["Parties", "parties"]);
  });

  it("is safe for a group named __proto__ or constructor", () => {
    expect(
      groupsOfForm([field("A", "__proto__"), field("B", "constructor")])?.map(
        (g) => g.name
      )
    ).toEqual(["__proto__", "constructor"]);
  });

  it("orders the questions as the form shows them: group by group, else as given", () => {
    expect(
      formOrder([field("A", "X"), field("B", "Y"), field("C", "X")])
    ).toEqual([0, 2, 1]);
    expect(formOrder([field("A"), field("B")])).toEqual([0, 1]);
  });

  it("lists problems and questions to answer in that order", () => {
    const grouped: AvailableTemplate = {
      id: "t2",
      name: "Grouped",
      service: null,
      fields: [field("A", "X"), field("B", "Y"), field("C", "X")],
    };
    expect(
      questionsToAnswer(grouped, {}, "").map((problem) => problem.tag)
    ).toEqual(["A", "C", "B"]);
    // The ids stay each question's own place in `fields`, whatever the order shown.
    expect(
      questionsToAnswer(grouped, {}, "").map((problem) => problem.id)
    ).toEqual([detailsFieldId(0), detailsFieldId(2), detailsFieldId(1)]);
    expect(
      detailsProblems(grouped, { C: "C is required", B: "B is required" }).map(
        (problem) => problem.tag
      )
    ).toEqual(["C", "B"]);
  });
});
