import { describe, expect, it } from "vitest";
import {
  draftFormData,
  fitToTemplate,
  fromDraftFormData,
  hasRestorableWork,
  hasWork,
  inOneSection,
  type RecordDraftWork,
} from "@/lib/record-draft";

// DIAAT-414: the record page's draft keeps the notes and a template's answers,
// as well as the transcript.

const NOTES = "<p>Default notes</p>";
const BLANK: RecordDraftWork = {
  transcript: { background: [], evidence: [], facts: [] },
  notes: NOTES,
  defaultNotes: NOTES,
  templateId: null,
  templateValues: {},
};

describe("the record page's draft (DIAAT-414)", () => {
  it("has nothing to save on an untouched page", () => {
    expect(hasWork(BLANK)).toBe(false);
  });

  it("has work to save once anything is entered", () => {
    expect(
      hasWork({
        ...BLANK,
        transcript: {
          background: [
            { speaker: "Judge", text: "Heard.", timestamp: "10:00" },
          ],
        },
      })
    ).toBe(true);
    expect(hasWork({ ...BLANK, notes: "<p>Credibility</p>" })).toBe(true);
    expect(
      hasWork({
        ...BLANK,
        templateId: "t1",
        templateValues: { Reference: "1/2026" },
      })
    ).toBe(true);
    // Answers with no template to put them in are not kept.
    expect(hasWork({ ...BLANK, templateValues: { Reference: "1/2026" } })).toBe(
      false
    );
  });

  it("keeps the notes and template answers only when there are any, and splits them back", () => {
    expect(draftFormData(BLANK)).toEqual({});

    const work = {
      ...BLANK,
      notes: "<p>Credibility</p>",
      templateId: "t1",
      templateValues: { Reference: "1/2026" },
    };
    const saved = draftFormData(work);
    expect(saved).toEqual({
      notes: "<p>Credibility</p>",
      template: { id: "t1", values: { Reference: "1/2026" } },
    });

    expect(fromDraftFormData(saved)).toEqual({
      notes: "<p>Credibility</p>",
      template: { id: "t1", values: { Reference: "1/2026" } },
    });
  });

  it("reads past the retired IAC hearing form's details in an older draft, keeping its notes", () => {
    const saved = {
      appellantName: "A Person",
      hearingType: "cvp",
      legalIssues: ["credibility"],
      judgeName: "Judge Smith",
      notes: "<h3>Background</h3><ul><li><p>Arrived 2019</p></li></ul>",
    };
    expect(fromDraftFormData(saved)).toEqual({
      notes: "<h3>Background</h3><ul><li><p>Arrived 2019</p></li></ul>",
      template: null,
    });
    expect(fromDraftFormData({ appellantName: "A Person" })).toEqual({
      notes: null,
      template: null,
    });
    // Nothing, or something malformed: nothing to restore, and no error.
    expect(fromDraftFormData(undefined)).toEqual({
      notes: null,
      template: null,
    });
    expect(fromDraftFormData({ notes: 3, template: "t1" } as never)).toEqual({
      notes: null,
      template: null,
    });
  });

  it("offers a draft for restore only when the page can restore something of it", () => {
    const empty = { background: [], evidence: [], facts: [] };
    // The retired IAC hearing form's details alone: nothing to restore.
    expect(hasRestorableWork(empty, { appellantName: "A Person" })).toBe(false);
    expect(hasRestorableWork(empty, {})).toBe(false);
    expect(hasRestorableWork(null, null)).toBe(false);
    // Its dictation, in the IAC's sections, which the page fits to its own.
    expect(
      hasRestorableWork(
        {
          background: [],
          evidence: [{ speaker: "Judge", text: "Heard.", timestamp: "10:00" }],
          facts: [],
        },
        { appellantName: "A Person", legalIssues: ["credibility"] }
      )
    ).toBe(true);
    expect(hasRestorableWork(empty, { notes: "<p>Credibility</p>" })).toBe(
      true
    );
    expect(
      hasRestorableWork(empty, { template: { id: "t1", values: {} } })
    ).toBe(true);
  });

  it("fits restored answers to their template as it is now", () => {
    const template = {
      id: "t1",
      name: "Judgment",
      fields: [
        {
          tag: "Reference",
          label: "Case number",
          type: "text",
          required: true,
          options: [],
        },
        {
          tag: "Issues",
          label: "Legal issues",
          type: "legal_issues",
          required: true,
          options: [{ value: "unfair", label: "Unfair dismissal" }],
        },
        {
          tag: "Party",
          label: "Party",
          type: "dropdown",
          required: false,
          options: [{ value: "Claimant", label: "Claimant" }],
        },
      ],
    } as unknown as Parameters<typeof fitToTemplate>[0];

    expect(
      fitToTemplate(template, {
        Reference: "1/2026",
        Issues: ["unfair", "removed"], // one option since removed
        Party: "Witness", // no longer offered
        Gone: "a field since removed",
      })
    ).toEqual({ Reference: "1/2026", Issues: ["unfair"] });
    expect(fitToTemplate(template, { Issues: ["removed"] })).toEqual({});
  });

  it("keeps a date still being typed, for the form to say its format (DIAAT-340)", () => {
    const template = {
      id: "t1",
      name: "Judgment",
      service: null,
      fields: [
        {
          tag: "HearingDate",
          label: "Hearing date",
          type: "date",
          required: true,
          options: [],
        },
      ],
    } as unknown as Parameters<typeof fitToTemplate>[0];

    expect(fitToTemplate(template, { HearingDate: "27/03/20" })).toEqual({
      HearingDate: "27/03/20",
    });
    expect(fitToTemplate(template, { HearingDate: ["27"] })).toEqual({});
    // A day typed another way, from a field that was text then: as the day.
    expect(fitToTemplate(template, { HearingDate: "3-4-2026" })).toEqual({
      HearingDate: "2026-04-03",
    });
  });

  it("keeps the template with dictation, whose sections are its (DIAAT-416)", () => {
    const dictated = {
      ...BLANK,
      transcript: {
        background: [{ speaker: "Judge", text: "Heard.", timestamp: "10:00" }],
      },
      templateId: "t1",
    };
    expect(draftFormData(dictated).template).toEqual({ id: "t1", values: {} });
    expect(draftFormData({ ...BLANK, templateId: "t1" })).not.toHaveProperty(
      "template"
    );
  });

  it("keeps the version of the template the draft started with, and reads it back (DIAAT-339)", () => {
    const work = {
      ...BLANK,
      templateId: "t1",
      templateValues: { Reference: "1/2026" },
      templateRevision: "r1",
    };
    const saved = draftFormData(work);
    expect(saved.template).toEqual({
      id: "t1",
      values: { Reference: "1/2026" },
      revision: "r1",
    });
    expect(fromDraftFormData(saved).template).toEqual(saved.template);
    // A draft from before then, or an API with no versions: none.
    expect(
      draftFormData({ ...work, templateRevision: undefined }).template
    ).toEqual({ id: "t1", values: { Reference: "1/2026" } });
    expect(
      fromDraftFormData({
        template: { id: "t1", values: {}, revision: 7 as unknown as string },
      }).template
    ).toEqual({ id: "t1", values: {} });
  });

  it("keeps the template's version with notes alone too (DIAAT-339)", () => {
    expect(
      draftFormData({
        ...BLANK,
        notes: "<p>Credibility</p>",
        templateId: "t1",
        templateRevision: "r1",
      }).template
    ).toEqual({ id: "t1", values: {}, revision: "r1" });
  });
});

describe("inOneSection: a transcript dictated without a template", () => {
  const entry = (text: string) => ({
    speaker: "Judge",
    text,
    timestamp: "00:00",
  });

  it("joins a retired IAC draft's sections in their order, whatever the order saved", () => {
    expect(
      inOneSection({
        facts: [entry("F")],
        evidence: [entry("E")],
        background: [entry("B")],
      })
    ).toEqual({ background: [entry("B"), entry("E"), entry("F")] });
  });

  it("keeps a general draft's one section as it is, and anything else after it", () => {
    expect(inOneSection({ background: [entry("B")] })).toEqual({
      background: [entry("B")],
    });
    expect(
      inOneSection({ other: [entry("O")], background: [entry("B")] })
    ).toEqual({ background: [entry("B"), entry("O")] });
    expect(inOneSection({})).toEqual({ background: [] });
  });
});

// DIAAT-559, workspace-17 (SD-15): answers kept when the judge changed template are saved beside
// the template, never inside it (the API reads `template.values` as the answers to submit).
describe("answers kept from other templates (SD-15)", () => {
  const kept = { Appellant: "A Person", Agreed: true, Issues: ["a", "b"] };

  it("writes keptAnswers beside the template and reads them back, only when there are any", () => {
    const work = {
      ...BLANK,
      templateId: "t1",
      templateValues: { Reference: "1/2026" },
      keptAnswers: kept,
    };
    const saved = draftFormData(work);
    expect(saved).toEqual({
      template: { id: "t1", values: { Reference: "1/2026" } },
      keptAnswers: kept,
    });
    expect(
      (saved.template as { values: Record<string, unknown> }).values
    ).not.toHaveProperty("Appellant");
    expect(fromDraftFormData(saved)).toEqual({
      notes: null,
      template: { id: "t1", values: { Reference: "1/2026" } },
      keptAnswers: kept,
    });
    // None kept (or only empty ones): no key, as before.
    expect(
      draftFormData({ ...work, keptAnswers: {} }).keptAnswers
    ).toBeUndefined();
    expect(
      draftFormData({ ...work, keptAnswers: { A: "  ", B: [] } }).keptAnswers
    ).toBeUndefined();
  });

  it("is work to keep: a page holding only kept answers does not delete the draft", () => {
    expect(hasWork({ ...BLANK, keptAnswers: {} })).toBe(false);
    const only = { ...BLANK, templateId: "t1", keptAnswers: kept };
    expect(hasWork(only)).toBe(true);
    // The template is saved with them, so the draft says which template the judge was on.
    expect(draftFormData(only).template).toEqual({ id: "t1", values: {} });
    expect(hasRestorableWork({}, draftFormData(only))).toBe(true);
  });

  it("reads past anything in keptAnswers a form could not hold", () => {
    const read = fromDraftFormData({
      template: { id: "t1", values: {} },
      keptAnswers: { Good: "x", Bad: 3, Worse: { nested: 1 }, List: ["a", 2] },
    } as never);
    expect(read.keptAnswers).toEqual({ Good: "x" });
    for (const bad of [null, "text", 7, ["a"], {}, { E: "" }]) {
      expect(
        fromDraftFormData({ keptAnswers: bad } as never).keptAnswers
      ).toBeUndefined();
    }
  });

  it("keeps a tag called __proto__ as an own entry in both directions", () => {
    const risky = JSON.parse('{"__proto__": "p", "constructor": "c"}');
    const saved = draftFormData({
      ...BLANK,
      templateId: "t1",
      keptAnswers: risky,
    });
    const read = fromDraftFormData(JSON.parse(JSON.stringify(saved)));
    expect(Object.keys(read.keptAnswers ?? {}).sort()).toEqual([
      "__proto__",
      "constructor",
    ]);
    expect(Object.getPrototypeOf(read.keptAnswers)).toBe(Object.prototype);
  });
});
