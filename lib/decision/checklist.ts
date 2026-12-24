import { ROUTES } from "@/lib/routes";
import { detailsFieldHref } from "@/lib/workspace/field-id";
import type { Block, DecisionDocument, Gap } from "./types";

// DIAAT-541, DIAAT-542 (AC 4.1.1): what the Decision tab says about what is left. Pure functions of the
// document the API sent: the gaps are the API's (DA-14), this file only words them.

/** What a box with nothing in it is on the page. */
export type ChipKind =
  /** A required question with no answer: a button that adds it. */
  | "question"
  /** An answer that does not fit: the same button, with the problem in its hidden text. */
  | "invalid"
  /** A dictated box with no words: a link to dictate it. */
  | "dictated"
  /** An optional question with no answer: muted, not focusable. */
  | "optional"
  /** A BenchNotes box with nothing to print yet: muted, not focusable. */
  | "depends";

/** The chip a block gets, or null when it prints something. `gap` is the API's entry for the block, if any. */
export function chipKindOf(
  block: Block,
  gap: Gap | undefined
): ChipKind | null {
  switch (block.state) {
    case "gap":
      return gap?.kind === "invalid" ? "invalid" : "question";
    case "empty_dictated":
      return "dictated";
    case "empty_optional":
      return block.depends_on || block.source.kind === "benchnotes"
        ? "depends"
        : "optional";
    default:
      return null;
  }
}

/** The gaps by box tag (the first wins). */
export function gapsByTag(gaps: readonly Gap[]): Map<string, Gap> {
  const out = new Map<string, Gap>();
  for (const gap of gaps) if (!out.has(gap.tag)) out.set(gap.tag, gap);
  return out;
}

/** The hidden text of a button chip: what is wrong and what the button does. */
export function chipHiddenText(kind: ChipKind, gap: Gap | undefined): string {
  if (kind === "invalid") {
    const message = gap?.message?.trim();
    return message ? `— ${message} Change it.` : "— not valid, change it";
  }
  return "— missing, add it";
}

/** The heading of the checklist card. */
export function checklistHeading(document: DecisionDocument): string {
  if (document.state === "issued") return "Issued";
  const left = document.gaps.length;
  if (left === 0) return "Ready to issue";
  return `${left} ${left === 1 ? "thing" : "things"} to finish`;
}

export interface Progress {
  done: number;
  total: number;
  /** 0 to 100, whole numbers. */
  percent: number;
  /** "3 of 5 done": the bar's visible words and its `aria-valuetext`. */
  text: string;
  /** Anything left: the bar is in the warning colour, otherwise in the success colour. */
  pending: boolean;
}

/** The bar of the card; null with nothing to count (the card then says only its heading). */
export function progressOf(document: DecisionDocument): Progress | null {
  const { done, total } = document.progress;
  if (!(total > 0)) return null;
  const clamped = Math.min(Math.max(done, 0), total);
  return {
    done: clamped,
    total,
    percent: Math.round((100 * clamped) / total),
    text: `${clamped} of ${total} done`,
    pending: clamped < total || document.gaps.length > 0,
  };
}

export type ChecklistAction = "add" | "change" | "dictate";

export type ChecklistRow =
  | {
      kind: "todo";
      key: string;
      tag: string;
      label: string;
      sub: string;
      action: ChecklistAction;
    }
  | { kind: "ok"; key: string; text: string };

const SUB_QUESTION = "Question in Details";
const SUB_DICTATED = "Dictated section is empty";

/** "All the questions in Details are answered" and "BenchNotes filled 2 boxes (legal issues, summary)". */
export function okRows(document: DecisionDocument): ChecklistRow[] {
  const rows: ChecklistRow[] = [];
  // An answer that does not fit is a question still to put right.
  if (!document.gaps.some((gap) => gap.kind !== "dictated")) {
    rows.push({
      kind: "ok",
      key: "ok-questions",
      text: "All the questions in Details are answered",
    });
  }
  const filled = document.benchnotes_filled;
  if (filled.length > 0) {
    rows.push({
      kind: "ok",
      key: "ok-benchnotes",
      text: `BenchNotes filled ${filled.length} ${filled.length === 1 ? "box" : "boxes"} (${filled
        .map((label) => label.toLowerCase())
        .join(", ")})`,
    });
  }
  return rows;
}

/** The rows of the card: what is to do, in the template's order, then what is done. */
export function checklistRows(document: DecisionDocument): ChecklistRow[] {
  const todo = document.gaps.map((gap): ChecklistRow => {
    const base = { kind: "todo" as const, tag: gap.tag, label: gap.label };
    if (gap.kind === "dictated") {
      return {
        ...base,
        key: `dictated:${gap.tag}`,
        sub: SUB_DICTATED,
        action: "dictate",
      };
    }
    if (gap.kind === "invalid") {
      return {
        ...base,
        key: `invalid:${gap.tag}`,
        sub: gap.message?.trim() || "This answer is not valid",
        action: "change",
      };
    }
    return {
      ...base,
      key: `question:${gap.tag}`,
      sub: SUB_QUESTION,
      action: "add",
    };
  });
  return [...todo, ...okRows(document)];
}

export interface ErrorLink {
  key: string;
  href: string;
  text: string;
}

/** The links of the error summary: "Enter <label>" to Details, "Dictate or type “<label>”" to Notes. */
export function errorLinks(
  gaps: readonly Gap[],
  hearingId: string
): ErrorLink[] {
  return gaps.map((gap) => {
    if (gap.kind === "dictated") {
      return {
        key: `dictated:${gap.tag}`,
        href: ROUTES.workspace(hearingId, "notes", gap.tag),
        text: `Dictate or type “${gap.label}”`,
      };
    }
    return {
      key: `${gap.kind}:${gap.tag}`,
      href: detailsFieldHref(hearingId, gap.tag),
      // An answer that does not fit says what is wrong, in the API's words, after the question's name.
      text:
        gap.kind === "invalid" && gap.message?.trim()
          ? `${gap.label}: ${gap.message.trim()}`
          : `Enter ${gap.label.toLowerCase()}`,
    };
  });
}
