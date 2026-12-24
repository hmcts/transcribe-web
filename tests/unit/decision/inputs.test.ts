import { describe, expect, it } from "vitest";
import type {
  DictationSection,
  SectionedTranscript,
} from "@/components/audio/dictation/types";
import { buildDecisionInputs } from "@/lib/decision/inputs";
import type { AvailableTemplate } from "@/lib/templates-api";

// DIAAT-539, DA-2: the inputs a preview is made from are the submission's, so the document the judge
// sees is the one Submit would make.

const TEMPLATE: AvailableTemplate = {
  id: "tpl-1",
  name: "Decision and reasons",
  service: null,
  revision: "rev-7",
  sections: [
    { tag: "Evidence", label: "Evidence" },
    { tag: "Reasons", label: "Reasons" },
  ],
  fields: [
    {
      tag: "Reference",
      label: "Case number",
      type: "text",
      required: true,
      options: [],
    },
    {
      tag: "Judge",
      label: "Judge",
      type: "text",
      required: false,
      prefill: "judge_name",
      options: [],
    },
    {
      tag: "Costs",
      label: "Costs",
      type: "text",
      required: false,
      options: [],
    },
  ],
};

const SECTIONS: DictationSection[] = [
  { key: "box:Evidence", label: "Evidence", color: "bg-blue-500" },
  { key: "box:Reasons", label: "Reasons", color: "bg-amber-500" },
];
const entry = (text: string) => ({ speaker: "J", text, timestamp: "0" });
const TRANSCRIPT: SectionedTranscript = {
  "box:Evidence": [entry(" Saw it. "), entry("   ")],
  "box:Reasons": [entry("Accepted.")],
};

const base = {
  template: TEMPLATE,
  values: {},
  judgeName: "Judge Rowan",
  caseReference: null,
  dictationSections: SECTIONS,
  hasSectionChoice: true,
  transcript: TRANSCRIPT,
  notesHtml: "<p>Note</p>",
};

describe("buildDecisionInputs", () => {
  it("names the template and the version the work was started with", () => {
    expect(buildDecisionInputs(base)).toMatchObject({
      template_id: "tpl-1",
      template_revision: "rev-7",
    });
  });

  it("leaves the revision out when the template has none", () => {
    const { revision: _revision, ...bare } = TEMPLATE;
    const inputs = buildDecisionInputs({ ...base, template: bare });
    expect("template_revision" in inputs).toBe(false);
  });

  it("adds the judge's name and the stored case reference as the submission does, and leaves empty answers out", () => {
    const inputs = buildDecisionInputs({
      ...base,
      caseReference: "PA/00123/2026",
    });
    expect(inputs.values).toEqual({
      Reference: "PA/00123/2026",
      Judge: "Judge Rowan",
    });
  });

  it("keeps an answer the judge typed over the stored reference", () => {
    const inputs = buildDecisionInputs({
      ...base,
      caseReference: "PA/00123/2026",
      values: { Reference: "PA/99999/2026", Costs: "None" },
    });
    expect(inputs.values).toEqual({
      Reference: "PA/99999/2026",
      Judge: "Judge Rowan",
      Costs: "None",
    });
  });

  it("sends each dictated box's words under its tag, and all of them in order, trimmed and with blanks dropped", () => {
    const inputs = buildDecisionInputs(base);
    expect(inputs.sections).toEqual({
      Evidence: ["Saw it."],
      Reasons: ["Accepted."],
    });
    expect(inputs.transcript).toEqual(["Saw it.", "Accepted."]);
  });

  it("has no per-box sections when there is one section", () => {
    const inputs = buildDecisionInputs({
      ...base,
      dictationSections: [
        { key: "background", label: "Background", color: "bg-blue-500" },
      ],
      hasSectionChoice: false,
      transcript: { background: [entry("All of it.")] },
    });
    expect("sections" in inputs).toBe(false);
    expect(inputs.transcript).toEqual(["All of it."]);
  });

  it("sends the typed notes, or null when there are none", () => {
    expect(buildDecisionInputs(base).notes).toBe("<p>Note</p>");
    expect(buildDecisionInputs({ ...base, notesHtml: "   " }).notes).toBeNull();
  });

  it("is plain data: it survives JSON, so it can be sent and keyed", () => {
    const inputs = buildDecisionInputs(base);
    expect(JSON.parse(JSON.stringify(inputs))).toEqual(inputs);
  });
});
