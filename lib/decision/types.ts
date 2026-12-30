// DIAAT-562, DIAAT-539: the shapes of the decision contract between the API and this app
// (specs/decision-ask.md 2.2). The names are the API's (`API: src/transcribe_api/documents/decision_model.py`);
// change one here and there in the same change. A key with no value is left out of the JSON by the
// API, not sent as null, so every optional key below is "may be absent".
//
// DA-2: the preview is a document model (JSON), never HTML: the page draws it, so nothing the
// template or the judge wrote is ever injected into the page as markup.

/** The piece of a layout paragraph: the template's own text, or the place of one fill-in box. */
export type LayoutRun =
  | { text: string; bold?: boolean; italic?: boolean; underline?: boolean }
  | { box: string };

export type LayoutKind =
  | "paragraph"
  | "heading"
  | "table"
  | "notice"
  | "unsupported";

export interface LayoutNode {
  /** `n<index>` in the body; `n<i>.r<row>.c<col>.p<k>` inside a table. Stable for one file, otherwise meaningless. */
  id: string;
  kind: LayoutKind;
  /** Headings: 1 to 9. */
  level?: number;
  align?: "left" | "center" | "right" | "justify";
  /** A paragraph that is an item of a Word list. The number is not worked out (the download is authoritative, D10). */
  list?: { level: number };
  runs: LayoutRun[];
  /** Tables only: rows of cells, each cell a list of nodes. */
  rows?: LayoutNode[][][];
  /** Tables only: how many leading rows Word marks as header rows. */
  header_rows?: number;
}

/** One printed paragraph of a box (the live renderer's `BoxParagraph`). */
export interface Paragraph {
  text: string;
  /** Printed before the text: "(a)", a bullet. */
  label?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  left_indent_pt?: number;
  runs?: { text: string; bold?: boolean; italic?: boolean }[];
}

/** A box's kind. A same-as box that repeats a question is `question` (`asked_copy`). */
export type BlockKind =
  | "question"
  | "dictated"
  | "written"
  | "from_list"
  | "same_as";

export type BlockState = "filled" | "gap" | "empty_optional" | "empty_dictated";

export type SourceKind = "details" | "notes" | "benchnotes";

/** Where a box's text comes from. `text` is the question's title, the dictated box's name, or what BenchNotes writes. */
export interface Source {
  kind: SourceKind;
  text: string;
  /** `notes` only: the box's place among the dictated boxes (its colour). */
  section_index?: number;
}

export interface Block {
  tag: string;
  label: string;
  kind: BlockKind;
  source: Source;
  /** The question a written, from-a-list or same-as box depends on ("filled when ... is answered"). */
  depends_on?: string | null;
  state: BlockState;
  /** What prints; a gap's marker is included. */
  paragraphs: Paragraph[];
  editable: boolean;
  edited: boolean;
  source_changed: boolean;
}

export type GapKind = "question" | "invalid" | "dictated";

/** What the checklist lists, in template order. */
export interface Gap {
  tag: string;
  label: string;
  kind: GapKind;
  /** `invalid`: how the answer does not fit. */
  message?: string;
}

/** A passage of the recording quoted in the decision (DA-15). The server keeps the text it read. */
export interface Quote {
  id: string;
  recording_id: string;
  /** The hearing date of the recording's day, `YYYY-MM-DD`. */
  day: string | null;
  segment_id: string;
  start_time: number;
  speaker: string;
  text: string;
  section_tag: string;
  unconfirmed_words: boolean;
  /** False when the segment was merged since: seek by `start_time`. */
  segment_present: boolean;
}

export type DecisionState = "none" | "draft" | "ready" | "issued";

export interface DecisionTemplate {
  id: string;
  name: string;
  revision: string;
  /** From the template's history, or null: "Built from <name> (version n)". */
  version_number: number | null;
}

export interface DecisionDocument {
  template: DecisionTemplate;
  layout: LayoutNode[];
  blocks: Record<string, Block>;
  quotes: Quote[];
  gaps: Gap[];
  /** The labels of the boxes BenchNotes filled ("BenchNotes filled n boxes (...)"). */
  benchnotes_filled: string[];
  incomplete: boolean;
  /** "DRAFT – incomplete" while incomplete (also the first layout node, kind "notice"). */
  notice: string | null;
  state: DecisionState;
  /** The concurrency token of a stored decision; null for a preview and for a hearing with no stored row. */
  version: number | null;
  saved_at: string | null;
  issued_at: string | null;
  /**
   * A version was issued, also after "Make a new version" (DIAAT-542): the hearing can't be deleted.
   * Absent from an older API.
   */
  has_issued_version?: boolean;
  progress: { done: number; total: number };
  /** Only when an older version is being viewed (read only). */
  view?: { version: number; current: boolean };
}

/**
 * What a preview, and a Word file made from nothing stored, are made from (`DecisionInputs`):
 * the page's own state. Nothing is stored. `values` are answers by box tag; `sections` what was
 * dictated for each dictated box and `transcript` all of it in order (they must agree, as at
 * submission); `notes` the typed notes (HTML), printed after the last dictated section.
 */
export interface DecisionInputs {
  template_id: string;
  /** The version the hearing started with (DIAAT-339); left out, the template as it is now. */
  template_revision?: string | null;
  values?: Record<string, string | boolean | string[] | null>;
  sections?: Record<string, string[]> | null;
  transcript?: string[];
  notes?: string | null;
}

/** Where a decision comes from: a hearing's own (stored or built live), or the page's inputs (nothing stored). */
export type DecisionSource =
  | { kind: "hearing"; hearingId: string }
  | { kind: "draft"; inputs: DecisionInputs };

/** What `POST /{h}/status` takes. `draft` from `issued` is reopen ("Make a new version"). */
export type DecisionStatusTarget = "ready" | "issued" | "draft";

/** One line of the version list (`GET /{h}/versions`). */
export interface DecisionVersionSummary {
  number: number;
  created_at: string;
  /** The author's display name as the API gives it elsewhere. */
  who: string;
  /** Plain-words change lines. */
  summary: string[];
  current: boolean;
  locked: boolean;
}

export interface DecisionVersionPage {
  versions: DecisionVersionSummary[];
  /** Pass as `before` to read the next (older) page; null when there is none. */
  nextBefore: number | null;
}

/** The ids a quote is made from: the server reads the segment itself (DA-15). */
export interface QuoteTarget {
  job_id: string;
  segment_id: string;
}
