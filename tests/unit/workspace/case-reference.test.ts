import { describe, expect, it } from "vitest";
import {
  type AvailableTemplate,
  type TemplateFormField,
  withPrefills,
} from "@/lib/templates-api";
import {
  answersFollowingReference,
  caseReferenceField,
  referenceToStore,
} from "@/lib/workspace/case-reference";

// DIAAT-554, DIAAT-556, D41 (workspace-26): one stored case reference. The header, the Details
// "Case number" answer and the match suggestions read the hearing's stored field; the answer and
// the header write it. These are the pure rules; the screens are tested beside them.

const field = (
  tag: string,
  type: TemplateFormField["type"],
  extra: Partial<TemplateFormField> = {}
): TemplateFormField => ({
  tag,
  label: tag,
  type,
  required: false,
  options: [],
  ...extra,
});
const template = (...fields: TemplateFormField[]): AvailableTemplate => ({
  id: "t-1",
  name: "Judgment",
  service: null,
  fields,
});

const JUDGMENT = template(
  field("Judge", "text", { prefill: "judge_name" }),
  field("Reference", "text", { required: true }),
  field("Party", "dropdown")
);
const PLAIN = template(
  field("Reference", "text", { required: true }),
  field("Other", "text")
);

describe("caseReferenceField", () => {
  it("is the first short-text question, as the API reads it when a dictation is submitted", () => {
    expect(caseReferenceField(PLAIN)?.tag).toBe("Reference");
    expect(
      caseReferenceField(template(field("A", "long_text"), field("B", "text")))
        ?.tag
    ).toBe("B");
  });

  it("is none for no template, no short text, or a first short text that starts with the judge's name", () => {
    expect(caseReferenceField(null)).toBeNull();
    expect(caseReferenceField(template(field("A", "date")))).toBeNull();
    expect(caseReferenceField(JUDGMENT)).toBeNull();
  });
});

describe("withPrefills with the stored case reference", () => {
  it("shows the stored reference in the case number question until the judge answers it", () => {
    expect(withPrefills(PLAIN, {}, "", "PA/1/2026")).toEqual({
      Reference: "PA/1/2026",
    });
  });

  it("is the judge's own answer once given, even an emptied one", () => {
    expect(withPrefills(PLAIN, { Reference: "AB/9" }, "", "PA/1/2026")).toEqual(
      {
        Reference: "AB/9",
      }
    );
    expect(withPrefills(PLAIN, { Reference: "" }, "", "PA/1/2026")).toEqual({
      Reference: "",
    });
  });

  it("does nothing without a stored reference, or for a template whose first short text is the judge's name", () => {
    expect(withPrefills(PLAIN, {}, "", null)).toEqual({});
    expect(withPrefills(PLAIN, {}, "", undefined)).toEqual({});
    expect(withPrefills(JUDGMENT, {}, "Judge Smith", "PA/1/2026")).toEqual({
      Judge: "Judge Smith",
    });
  });

  it("keeps the judge's name prefill beside it", () => {
    const both = template(
      field("Reference", "text"),
      field("Judge", "text", { prefill: "judge_name" })
    );
    expect(withPrefills(both, {}, "Judge Smith", "PA/1")).toEqual({
      Reference: "PA/1",
      Judge: "Judge Smith",
    });
  });
});

describe("referenceToStore", () => {
  it("is the typed answer, trimmed, when it is a reference and not the stored one", () => {
    expect(referenceToStore(PLAIN, { Reference: " AB/2 " }, "AB/1")).toBe(
      "AB/2"
    );
    expect(referenceToStore(PLAIN, { Reference: "AB/2" }, null)).toBe("AB/2");
  });

  it("is nothing when it is the stored one already", () => {
    expect(referenceToStore(PLAIN, { Reference: "AB/1" }, "AB/1")).toBeNull();
    expect(referenceToStore(PLAIN, { Reference: " AB/1 " }, "AB/1")).toBeNull();
  });

  it("is nothing for an answer the API would refuse, so the stored reference is never emptied by one", () => {
    expect(referenceToStore(PLAIN, { Reference: "" }, "AB/1")).toBeNull();
    expect(referenceToStore(PLAIN, { Reference: "   " }, "AB/1")).toBeNull();
    expect(referenceToStore(PLAIN, { Reference: "a\nb" }, "AB/1")).toBeNull();
    expect(
      referenceToStore(PLAIN, { Reference: "x".repeat(201) }, "AB/1")
    ).toBeNull();
  });

  it("is nothing when there is no answer to read, or no case number question", () => {
    expect(referenceToStore(PLAIN, {}, "AB/1")).toBeNull();
    expect(referenceToStore(PLAIN, { Reference: true }, "AB/1")).toBeNull();
    expect(referenceToStore(null, { Reference: "AB/2" }, "AB/1")).toBeNull();
    expect(referenceToStore(JUDGMENT, { Judge: "AB/2" }, "AB/1")).toBeNull();
  });
});

describe("answersFollowingReference", () => {
  it("moves an answer the judge gave to the stored reference when the header changed it", () => {
    expect(
      answersFollowingReference(
        PLAIN,
        { Reference: "AB/1", Other: "x" },
        "AB/2"
      )
    ).toEqual({
      Reference: "AB/2",
      Other: "x",
    });
  });

  it("does not make an answer of one the judge has not given (it is shown, not saved)", () => {
    const values = { Other: "x" };
    expect(answersFollowingReference(PLAIN, values, "AB/2")).toBe(values);
  });

  it("returns the same answers when nothing changes", () => {
    const values = { Reference: "AB/2" };
    expect(answersFollowingReference(PLAIN, values, "AB/2")).toBe(values);
    expect(answersFollowingReference(PLAIN, values, null)).toBe(values);
    expect(answersFollowingReference(null, values, "AB/3")).toBe(values);
  });
});
