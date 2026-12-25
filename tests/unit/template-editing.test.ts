import { describe, expect, it } from "vitest";
import {
  answersOf,
  fieldToSave,
  lines,
  message,
  startedFromText,
  statusOf,
  YES_NO_ANSWERS,
} from "@/lib/template-editing";
import type {
  AdminTemplate,
  TemplateContentList,
  TemplateField,
  TemplateFieldType,
} from "@/lib/templates-api";

/**
 * Goldens for what a save sends (DIAAT-563). `fieldToSave` decides, for each of the 11
 * field types, which settings survive; these pin that payload so the redesigned
 * screens cannot change what is sent. They compare the JSON the API receives, so a
 * setting that is `undefined` and one that is absent are the same thing, as on the
 * wire.
 */

const wire = (field: TemplateField, optionText: Record<string, string> = {}) =>
  JSON.parse(JSON.stringify(fieldToSave(field, optionText)));

// An input with every setting set, so each type shows which ones it keeps.
const everything = (type: TemplateFieldType): TemplateField => ({
  tag: "Box",
  label: "A box",
  type,
  required: true,
  options: ["stale option"],
  source: "an old list",
  empty_text: "  Nothing chosen  ",
  prefill: "judge_name",
  rules: [{ field: "", answer: "", text: "A paragraph." }],
  content_list: "list-1",
  question: "Other",
  part: "part-1",
  print_as: "lines",
  heading: "title",
  text_before: "  Chosen:  ",
  every_question: true,
  same_as: "Other",
  hide_label: true,
});

const OPTION_TEXT = { Box: "Alpha\n  Beta  \n\nGamma" };

describe("fieldToSave: a golden for each of the 11 types", () => {
  it("text keeps the judge's-name start and the hidden title", () => {
    expect(wire(everything("text"))).toEqual({
      tag: "Box",
      label: "A box",
      type: "text",
      required: true,
      options: [],
      source: null,
      prefill: "judge_name",
      hide_label: true,
    });
  });

  it.each([
    "long_text",
    "date",
    "number",
    "yes_no",
  ] as const)("%s keeps required and the hidden title, and nothing else", (type) => {
    expect(wire(everything(type))).toEqual({
      tag: "Box",
      label: "A box",
      type,
      required: true,
      options: [],
      source: null,
      hide_label: true,
    });
  });

  it("dropdown on a content list keeps the list and its print settings, not typed options", () => {
    expect(wire(everything("dropdown"), OPTION_TEXT)).toEqual({
      tag: "Box",
      label: "A box",
      type: "dropdown",
      required: true,
      options: [],
      source: null,
      hide_label: true,
      content_list: "list-1",
      part: "part-1",
      heading: "title",
      text_before: "Chosen:",
      empty_text: "Nothing chosen",
    });
  });

  it("dropdown with typed options keeps the typed lines and drops the list's print settings", () => {
    expect(
      wire({ ...everything("dropdown"), content_list: null }, OPTION_TEXT)
    ).toEqual({
      tag: "Box",
      label: "A box",
      type: "dropdown",
      required: true,
      options: ["Alpha", "Beta", "Gamma"],
      source: null,
      hide_label: true,
      text_before: "Chosen:",
      empty_text: "Nothing chosen",
    });
  });

  it("multi_select on a content list also keeps how it prints", () => {
    expect(wire(everything("multi_select"), OPTION_TEXT)).toEqual({
      tag: "Box",
      label: "A box",
      type: "multi_select",
      required: true,
      options: [],
      source: null,
      hide_label: true,
      content_list: "list-1",
      part: "part-1",
      print_as: "lines",
      heading: "title",
      text_before: "Chosen:",
      empty_text: "Nothing chosen",
    });
  });

  it("multi_select with typed options keeps print_as but no list print settings", () => {
    expect(
      wire({ ...everything("multi_select"), content_list: "" }, OPTION_TEXT)
    ).toEqual({
      tag: "Box",
      label: "A box",
      type: "multi_select",
      required: true,
      options: ["Alpha", "Beta", "Gamma"],
      source: null,
      hide_label: true,
      print_as: "lines",
      text_before: "Chosen:",
      empty_text: "Nothing chosen",
    });
  });

  it("written keeps its paragraphs, is never required and has no title to hide", () => {
    expect(wire(everything("written"))).toEqual({
      tag: "Box",
      label: "A box",
      type: "written",
      required: false,
      options: [],
      source: null,
      rules: [{ field: "", answer: "", text: "A paragraph." }],
    });
  });

  it("written with no paragraphs saves an empty list", () => {
    expect(wire({ ...everything("written"), rules: undefined }).rules).toEqual(
      []
    );
  });

  it("from_list keeps its question and print settings, and prints every question's items when set", () => {
    expect(wire(everything("from_list"))).toEqual({
      tag: "Box",
      label: "A box",
      type: "from_list",
      required: false,
      options: [],
      source: null,
      question: "Other",
      every_question: true,
      part: "part-1",
      print_as: "lines",
      heading: "title",
      text_before: "Chosen:",
      empty_text: "Nothing chosen",
    });
  });

  it("from_list without every_question sends no every_question", () => {
    expect(
      wire({ ...everything("from_list"), every_question: false })
    ).not.toHaveProperty("every_question");
  });

  it("dictated keeps only the box itself and is never required", () => {
    expect(wire(everything("dictated"))).toEqual({
      tag: "Box",
      label: "A box",
      type: "dictated",
      required: false,
      options: [],
      source: null,
    });
  });

  it("same_as keeps the box it prints and is never required", () => {
    expect(wire(everything("same_as"))).toEqual({
      tag: "Box",
      label: "A box",
      type: "same_as",
      required: false,
      options: [],
      source: null,
      same_as: "Other",
    });
  });
});

describe("fieldToSave: rules that cut across the types", () => {
  const ALL: TemplateFieldType[] = [
    "text",
    "long_text",
    "date",
    "number",
    "yes_no",
    "dropdown",
    "multi_select",
    "written",
    "from_list",
    "dictated",
    "same_as",
  ];

  it("forces required false for the four types the judge is not asked", () => {
    for (const type of ["written", "from_list", "dictated", "same_as"] as const)
      expect(wire(everything(type)).required).toBe(false);
    for (const type of ALL.filter(
      (t) => !["written", "from_list", "dictated", "same_as"].includes(t)
    ))
      expect(wire(everything(type)).required).toBe(true);
  });

  it("sends prefill on text only", () => {
    for (const type of ALL)
      expect("prefill" in wire(everything(type))).toBe(type === "text");
  });

  it("sends hide_label on the asked types only, and only when set", () => {
    const asked = [
      "text",
      "long_text",
      "date",
      "number",
      "yes_no",
      "dropdown",
      "multi_select",
    ];
    for (const type of ALL)
      expect("hide_label" in wire(everything(type))).toBe(asked.includes(type));
    expect(
      wire({ ...everything("text"), hide_label: false })
    ).not.toHaveProperty("hide_label");
  });

  it("sends same_as and rules only for their own type", () => {
    for (const type of ALL) {
      const body = wire(everything(type));
      expect("same_as" in body).toBe(type === "same_as");
      expect("rules" in body).toBe(type === "written");
    }
  });

  it("always sends options as an array and source as null", () => {
    for (const type of ALL) {
      const body = wire(everything(type));
      expect(Array.isArray(body.options)).toBe(true);
      expect(body.source).toBeNull();
    }
  });

  it("leaves out the part for the title, and a blank heading, text_before and empty_text", () => {
    const body = wire({
      ...everything("multi_select"),
      part: "title",
      heading: "",
      text_before: "   ",
      empty_text: null,
    });
    expect(body).not.toHaveProperty("part");
    expect(body).not.toHaveProperty("heading");
    expect(body).not.toHaveProperty("text_before");
    expect(body).not.toHaveProperty("empty_text");
  });

  it("does not change the field it is given", () => {
    const field = everything("dropdown");
    const before = JSON.stringify(field);
    fieldToSave(field, OPTION_TEXT);
    expect(JSON.stringify(field)).toBe(before);
  });
});

describe("fieldToSave: a legacy type and an awkward tag", () => {
  it("keeps a legacy legal_issues box as it is, asked and not choosing from options", () => {
    expect(
      wire({
        tag: "Legal",
        label: "Legal issues",
        type: "legal_issues",
        required: true,
        options: ["old"],
        source: "frameworks",
      })
    ).toEqual({
      tag: "Legal",
      label: "Legal issues",
      type: "legal_issues",
      required: true,
      options: [],
      source: null,
    });
  });

  it("keeps a legacy benchnotes box not required", () => {
    expect(
      wire({
        tag: "Mine",
        label: "Mine",
        type: "benchnotes",
        required: true,
        options: [],
      }).required
    ).toBe(false);
  });

  it("reads the options of a tag called __proto__ from its own entry", () => {
    const optionText = JSON.parse('{"__proto__": "One\\nTwo"}');
    const field: TemplateField = {
      tag: "__proto__",
      label: "Odd",
      type: "dropdown",
      required: false,
      options: [],
    };
    expect(wire(field, optionText).options).toEqual(["One", "Two"]);
  });

  it("saves no options for a tag called __proto__ that has no entry, rather than reading Object's", () => {
    const field: TemplateField = {
      tag: "__proto__",
      label: "Odd",
      type: "multi_select",
      required: false,
      options: [],
    };
    expect(wire(field, {}).options).toEqual([]);
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it("reads the options of a tag called like another of Object's properties", () => {
    const field: TemplateField = {
      tag: "constructor",
      label: "Odd",
      type: "dropdown",
      required: false,
      options: [],
    };
    expect(wire(field, {}).options).toEqual([]);
    expect(wire(field, { constructor: "A\nB" }).options).toEqual(["A", "B"]);
  });
});

describe("answersOf", () => {
  const lists: TemplateContentList[] = [
    {
      id: "list-1",
      name: "Issues",
      parts: [],
      items: [
        { id: "i1", title: "First", retired: false },
        { id: "i2", title: "Second", retired: true },
      ],
    },
  ];
  const field = (change: Partial<TemplateField>): TemplateField => ({
    tag: "Q",
    label: "Q",
    type: "dropdown",
    required: false,
    options: [],
    ...change,
  });

  it("gives yes and no for a yes/no question", () => {
    expect(answersOf(field({ type: "yes_no" }), lists, "ignored")).toEqual(
      YES_NO_ANSWERS
    );
  });

  it("gives a list's items by id, marking a retired one", () => {
    expect(
      answersOf(field({ content_list: "list-1" }), lists, "ignored")
    ).toEqual([
      { value: "i1", label: "First" },
      { value: "i2", label: "Second (retired)" },
    ]);
  });

  it("gives no answers for a list that has not loaded or does not exist", () => {
    expect(answersOf(field({ content_list: "list-1" }), [], "")).toEqual([]);
    expect(answersOf(field({ content_list: "gone" }), lists, "")).toEqual([]);
  });

  it("gives the typed options, one per non-blank line, trimmed", () => {
    expect(answersOf(field({}), lists, " Red \n\nGreen\n")).toEqual([
      { value: "Red", label: "Red" },
      { value: "Green", label: "Green" },
    ]);
  });
});

describe("the small helpers", () => {
  it("lines trims and drops blank lines", () => {
    expect(lines("  a \n\n b\n   \n")).toEqual(["a", "b"]);
    expect(lines("")).toEqual([]);
  });

  it("message gives an error's text or a plain fallback", () => {
    expect(message(new Error("Refused"))).toBe("Refused");
    expect(message("odd")).toBe("Something went wrong");
  });

  const template = (change: Partial<AdminTemplate>) =>
    ({ stage: "draft", problems: [], ...change }) as AdminTemplate;

  it("statusOf says Incomplete before anything else, then the stage", () => {
    expect(statusOf(template({ problems: ["A box has no field"] }))).toBe(
      "Incomplete"
    );
    expect(statusOf(template({ stage: "draft" }))).toBe("Draft");
    expect(statusOf(template({ stage: "test" }))).toBe("Test group");
    expect(statusOf(template({ stage: "live" }))).toBe("Live");
  });

  it("startedFromText says where a copy came from, with the date when it has one", () => {
    const from = {
      template_id: "t1",
      name: "Decision",
      jurisdiction: "IAC",
      jurisdiction_name: "Immigration",
      copied_at: "2026-12-02T10:00:00Z",
    };
    expect(startedFromText(from)).toBe(
      "Started from a copy of Decision (Immigration) on 2 December 2026. Changes to that template do not change this one."
    );
    expect(startedFromText({ ...from, copied_at: "not a date" })).toBe(
      "Started from a copy of Decision (Immigration). Changes to that template do not change this one."
    );
  });
});
