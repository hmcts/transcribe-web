// DIAAT-562, DIAAT-539: decision documents for tests and for the local API stand-in.
// The stand-in (scripts/dev-mock-decision.mjs) runs on plain node and reads
// tests/fixtures/decision-documents.json, which tests/unit/decision/fixtures.test.ts keeps equal to
// these (UPDATE_DECISION_FIXTURE=1 rewrites it).
//
// Every export is a function that returns a fresh copy, so a test may change what it gets.
// The people, the case and the words are invented. The shapes are the contract's
// (specs/decision-ask.md 2.2): `tests/unit/decision/fixtures.test.ts` holds these to it.
import type {
  Block,
  DecisionDocument,
  Gap,
  LayoutNode,
  Quote,
} from "../../lib/decision/types";

export const FIXTURE_TEMPLATE_ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
export const FIXTURE_TEMPLATE_REVISION = "rev-4a1c";

/** Hearing ids the stand-in API knows (anything else is a 404). */
export const FIXTURE_HEARING_IDS = {
  complete: "7a1e0000-0000-4000-8000-000000000001",
  incomplete: "7a1e0000-0000-4000-8000-000000000002",
  issued: "7a1e0000-0000-4000-8000-000000000003",
  twoDay: "7a1e0000-0000-4000-8000-000000000004",
} as const;

/** The notice a draft with gaps begins with (D10; the wording is the product owner's). */
export const DRAFT_NOTICE = "DRAFT – incomplete";

const TEMPLATE = {
  id: FIXTURE_TEMPLATE_ID,
  name: "Decision and reasons",
  revision: FIXTURE_TEMPLATE_REVISION,
  version_number: 4,
};

const run = (text: string, bold = false) => ({
  text,
  ...(bold ? { bold } : {}),
});
const box = (tag: string) => ({ box: tag });

/** The template body: a heading, lines with answers, a table, and one box under each heading. */
function layout(): LayoutNode[] {
  return [
    {
      id: "n0",
      kind: "heading",
      level: 1,
      runs: [run("Decision and reasons")],
    },
    {
      id: "n1",
      kind: "paragraph",
      runs: [run("Appeal reference: ", true), box("CaseReference")],
    },
    {
      id: "n2",
      kind: "paragraph",
      runs: [run("Appellant: ", true), box("Appellant")],
    },
    {
      id: "n3",
      kind: "table",
      header_rows: 0,
      runs: [],
      rows: [
        [
          [
            {
              id: "n3.r0.c0.p0",
              kind: "paragraph",
              runs: [run("Date of hearing", true)],
            },
          ],
          [
            {
              id: "n3.r0.c1.p0",
              kind: "paragraph",
              runs: [box("HearingDate")],
            },
          ],
        ],
        [
          [
            {
              id: "n3.r1.c0.p0",
              kind: "paragraph",
              runs: [run("Costs", true)],
            },
          ],
          [{ id: "n3.r1.c1.p0", kind: "paragraph", runs: [box("Costs")] }],
        ],
      ],
    },
    { id: "n4", kind: "heading", level: 2, runs: [run("Legal issues")] },
    {
      id: "n5",
      kind: "paragraph",
      list: { level: 0 },
      runs: [box("LegalIssues")],
    },
    { id: "n6", kind: "heading", level: 2, runs: [run("Evidence")] },
    { id: "n7", kind: "paragraph", runs: [box("Evidence")] },
    { id: "n8", kind: "heading", level: 2, runs: [run("Reasons")] },
    { id: "n9", kind: "paragraph", runs: [box("Reasons")] },
    { id: "n10", kind: "heading", level: 2, runs: [run("Summary")] },
    { id: "n11", kind: "paragraph", runs: [box("Summary")] },
    { id: "n12", kind: "unsupported", runs: [run("(image)")] },
  ];
}

function filled(
  tag: string,
  label: string,
  kind: Block["kind"],
  source: Block["source"],
  paragraphs: string[],
  extra: Partial<Block> = {}
): Block {
  return {
    tag,
    label,
    kind,
    source,
    state: "filled",
    paragraphs: paragraphs.map((text) => ({ text })),
    editable: kind !== "question",
    edited: false,
    source_changed: false,
    ...extra,
  };
}

function blocks(): Record<string, Block> {
  const list: Block[] = [
    filled(
      "CaseReference",
      "Appeal reference",
      "question",
      { kind: "details", text: "Appeal reference" },
      ["PA/00123/2026"]
    ),
    filled(
      "Appellant",
      "Appellant name",
      "question",
      { kind: "details", text: "Appellant name" },
      ["Ms Amara Okafor"]
    ),
    filled(
      "HearingDate",
      "Date of hearing",
      "question",
      { kind: "details", text: "Date of hearing" },
      ["14 December 2026"]
    ),
    {
      tag: "Costs",
      label: "Costs",
      kind: "question",
      source: { kind: "details", text: "Costs" },
      state: "empty_optional",
      paragraphs: [],
      editable: false,
      edited: false,
      source_changed: false,
    },
    filled(
      "LegalIssues",
      "Legal issues",
      "from_list",
      {
        kind: "benchnotes",
        text: "The wording for each legal issue you chose",
      },
      ["Protection claim", "Article 8 (private and family life)"],
      { depends_on: "Legal issues chosen" }
    ),
    filled(
      "Evidence",
      "Evidence",
      "dictated",
      { kind: "notes", text: "Evidence", section_index: 0 },
      ["The appellant gave oral evidence and was cross-examined."]
    ),
    filled(
      "Reasons",
      "Reasons",
      "dictated",
      { kind: "notes", text: "Reasons", section_index: 1 },
      [
        "I accept the appellant's account of the events in 2023.",
        "That account is consistent with the country evidence.",
      ]
    ),
    filled(
      "Summary",
      "Summary",
      "same_as",
      { kind: "benchnotes", text: "A copy of Reasons" },
      ["I accept the appellant's account of the events in 2023."],
      { depends_on: "Reasons" }
    ),
  ];
  return Object.fromEntries(list.map((b) => [b.tag, b]));
}

function build(overrides: Partial<DecisionDocument> = {}): DecisionDocument {
  return {
    template: { ...TEMPLATE },
    layout: layout(),
    blocks: blocks(),
    quotes: [],
    gaps: [],
    benchnotes_filled: ["Legal issues", "Summary"],
    incomplete: false,
    notice: null,
    state: "none",
    version: null,
    saved_at: null,
    issued_at: null,
    progress: { done: 5, total: 5 },
    ...overrides,
  };
}

/** Every required answer given and every dictated box has words: no gaps, nothing stored (`state: "none"`). */
export function completeDocument(): DecisionDocument {
  return build();
}

/**
 * One gap of each kind: a required answer missing, an answer that does not fit, a dictated box with
 * no words. It begins with the DRAFT notice and the gaps print as markers (DA-9).
 */
export function incompleteDocument(): DecisionDocument {
  const doc = build();
  doc.blocks.Appellant = {
    ...doc.blocks.Appellant,
    state: "gap",
    paragraphs: [{ text: "[Appellant name]" }],
  };
  doc.blocks.HearingDate = {
    ...doc.blocks.HearingDate,
    state: "gap",
    paragraphs: [{ text: "[Date of hearing]" }],
  };
  doc.blocks.Reasons = {
    ...doc.blocks.Reasons,
    state: "empty_dictated",
    paragraphs: [{ text: "[Reasons: nothing dictated yet]" }],
  };
  doc.blocks.Summary = {
    ...doc.blocks.Summary,
    state: "empty_optional",
    paragraphs: [],
  };
  const gaps: Gap[] = [
    { tag: "Appellant", label: "Appellant name", kind: "question" },
    {
      tag: "HearingDate",
      label: "Date of hearing",
      kind: "invalid",
      message: "Enter the date as day, month and year.",
    },
    { tag: "Reasons", label: "Reasons", kind: "dictated" },
  ];
  doc.layout = [
    { id: "n_notice", kind: "notice", runs: [{ text: DRAFT_NOTICE }] },
    ...doc.layout,
  ];
  return {
    ...doc,
    gaps,
    incomplete: true,
    notice: DRAFT_NOTICE,
    benchnotes_filled: ["Legal issues"],
    progress: { done: 3, total: 5 },
  };
}

/** Issued: a locked snapshot. Nothing is editable. */
export function issuedDocument(): DecisionDocument {
  const doc = build({
    state: "issued",
    version: 4,
    saved_at: "2026-12-15T10:42:00Z",
    issued_at: "2026-12-15T10:42:00Z",
  });
  for (const block of Object.values(doc.blocks)) block.editable = false;
  return doc;
}

/**
 * A two-day hearing with quotes: one from each day, one with words still to check, one whose segment
 * was merged since (`segment_present: false`). The quotes print under Evidence.
 */
export function twoDayDocument(): DecisionDocument {
  const quotes: Quote[] = [
    {
      id: "q-1",
      recording_id: "job-day-1",
      day: "2026-12-14",
      segment_id: "seg_0a1b2c",
      start_time: 754.2,
      speaker: "Ms Okafor",
      text: "I left the village in March 2023.",
      section_tag: "Evidence",
      unconfirmed_words: false,
      segment_present: true,
    },
    {
      id: "q-2",
      recording_id: "job-day-2",
      day: "2026-12-15",
      segment_id: "seg_3d4e5f",
      start_time: 61.5,
      speaker: "Mr Hale",
      text: "The report was never sent to the clinic.",
      section_tag: "Evidence",
      unconfirmed_words: true,
      segment_present: true,
    },
    {
      id: "q-3",
      recording_id: "job-day-2",
      day: "2026-12-15",
      segment_id: "seg_gone01",
      start_time: 1203,
      speaker: "Ms Okafor",
      text: "I did not sign that letter.",
      section_tag: "Evidence",
      unconfirmed_words: false,
      segment_present: false,
    },
  ];
  const doc = build({
    state: "draft",
    version: 3,
    saved_at: "2026-12-15T16:05:00Z",
    quotes,
  });
  doc.blocks.Evidence = {
    ...doc.blocks.Evidence,
    paragraphs: [
      ...doc.blocks.Evidence.paragraphs,
      ...quotes.map((q) => ({ text: `${q.speaker} said: “${q.text}”` })),
    ],
  };
  return doc;
}
