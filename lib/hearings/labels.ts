"use client";

import { useJurisdiction } from "@/providers/jurisdiction";

// DIAAT-548a, SD-hearings-11: what a hearing's reference is called on screen.
// It is the "what a case reference is called" setting (D36), which falls back to
// the old wording key it replaces.

const NEUTRAL_TITLE = "Title";
export const DEFAULT_REFERENCE_LABEL = "Case reference";

/** What the jurisdiction calls a case reference, or "Case reference" while that is blank or the old key's neutral default "Title". */
export function referenceLabelFor(name: string): string {
  const label = name.trim();
  return label === "" || label === NEUTRAL_TITLE
    ? DEFAULT_REFERENCE_LABEL
    : label;
}

export function useReferenceLabel(): string {
  return referenceLabelFor(useJurisdiction().settings.caseReferenceName);
}
