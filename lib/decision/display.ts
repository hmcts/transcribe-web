import type { DecisionState } from "./types";

// DIAAT-539 AC 1.3.1 (the template name and version) and the toolbar's state text (P:2876).

/** The sentence beside an `unsupported` layout node (`UNSUPPORTED_PART_MESSAGE` of `decision-2`). */
export const UNSUPPORTED_PART_MESSAGE =
  "This part of the Word file isn't shown here. It is in the download.";

/** "(image)": what `decision-2` puts in an `unsupported` node. */
export const UNSUPPORTED_PART_TEXT = "(image)";

/** `HH:MM` in the judge's own time, as the draft's "saved today at" line is. */
export function formatSavedTime(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** `15 Dec 2026`. */
export function formatIssuedDate(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * What the toolbar says after the template: `draft, saved 10:42`, `draft, not saved yet`,
 * `ready to issue, saved 10:42`, `issued 15 Dec 2026, read only`. Never a time or date that is not known.
 */
export function stateText(
  state: DecisionState,
  savedAt: string | null,
  issuedAt: string | null
): string {
  if (state === "issued") {
    const date = issuedAt ? formatIssuedDate(issuedAt) : null;
    return date ? `issued ${date}, read only` : "issued, read only";
  }
  const time = savedAt ? formatSavedTime(savedAt) : null;
  if (state === "ready") {
    return time ? `ready to issue, saved ${time}` : "ready to issue";
  }
  // `none` (nothing stored: the document is made from the sources) is a draft that is not saved.
  return state === "draft" && time
    ? `draft, saved ${time}`
    : "draft, not saved yet";
}
