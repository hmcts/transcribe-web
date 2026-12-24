import type { DecisionDocument } from "./types";

// DIAAT-562: a refused or failed call to the decision routes. The API's refusals are
// `{detail: {code, message, problems?}}` (spec 2.2); `status` is 0 when no answer came at all.
//
// TODO(content): the fallback sentences below are plain placeholders for when the API gives no
// message of its own; the content area owns the final wording (D21: errors link to the one support contact).

/** The refusal codes the decision routes use (spec 2.2). Others may come: `code` is a plain string. */
export type DecisionErrorCode =
  | "decision_tab_off"
  | "template_not_available"
  | "template_values_invalid"
  | "template_sections_changed"
  | "template_sections_mismatch"
  | "decision_changed"
  | "decision_issued"
  | "decision_not_ready"
  | "no_template"
  | "template_file_missing"
  | "not_editable"
  | "no_quote_target"
  | "segment_not_found"
  | "not_speech"
  | "too_long"
  | "template_too_large_to_show"
  | "notes_too_long"
  | "too_large"
  | "network"
  | "timeout"
  | "unknown";

export class DecisionError extends Error {
  /** The HTTP status; 0 when the call got no answer (offline, or the deadline passed). */
  readonly status: number;
  readonly code: DecisionErrorCode | (string & {});
  /** What the API lists (the boxes or answers at fault), when it does. Names and labels, never judge text. */
  readonly problems?: string[];
  /**
   * The decision as it is now, on a 409 `decision_changed` (a stale `version`: so the caller can merge
   * or reload, never overwrite) and on the other 409s that say the decision is not as the caller thought
   * (`decision_not_ready` with its gaps, `decision_issued`).
   */
  readonly document?: DecisionDocument;
  readonly requestId?: string;

  constructor(init: {
    status: number;
    code: string;
    message: string;
    problems?: string[];
    document?: DecisionDocument;
    requestId?: string;
  }) {
    super(init.message);
    this.name = "DecisionError";
    this.status = init.status;
    this.code = init.code;
    this.problems = init.problems;
    this.document = init.document;
    this.requestId = init.requestId;
  }
}

/** The 409s that carry the decision as it is now (see `DecisionError.document`). */
export const DOCUMENT_CODES: readonly string[] = [
  "decision_changed",
  "decision_not_ready",
  "decision_issued",
];

/**
 * The decision tab is off, or the decision store is not on for this deployment (a 404 `decision_tab_off`):
 * not a failure the judge can act on, so a page shows a quiet "not available" state, not an error banner.
 */
export function isNotAvailable(error: unknown): boolean {
  return (
    error instanceof DecisionError &&
    error.status === 404 &&
    error.code === "decision_tab_off"
  );
}

/** A write that was refused because the decision changed somewhere else (a stale `version`). */
export function isConflict(error: unknown): error is DecisionError {
  return error instanceof DecisionError && error.code === "decision_changed";
}

export function fallbackMessage(status: number): string {
  if (status === 0) return "The decision could not be reached.";
  if (status === 401) return "Your session has ended.";
  if (status === 404) return "This decision was not found.";
  return "The decision could not be loaded or saved.";
}
