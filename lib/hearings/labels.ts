"use client";

import { useJurisdiction } from "@/providers/jurisdiction";

// DIAAT-548a, SD-hearings-11: what a hearing's reference is called on screen.
// Read through this one hook so the manage area can move it to the "what a
// case reference is called" setting (D36) in one place.

const NEUTRAL_TITLE = "Title";
export const DEFAULT_REFERENCE_LABEL = "Case reference";

/** The jurisdiction's `records.column_title`, or "Case reference" while that is the neutral default "Title". */
export function referenceLabelFor(columnTitle: string): string {
  const label = columnTitle.trim();
  return label === "" || label === NEUTRAL_TITLE
    ? DEFAULT_REFERENCE_LABEL
    : label;
}

export function useReferenceLabel(): string {
  return referenceLabelFor(useJurisdiction().wording("records.column_title"));
}
