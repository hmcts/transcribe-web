import { checkCaseReference } from "@/lib/recording/case-reference";
import {
  type AvailableTemplate,
  ownValue,
  type TemplateFormField,
  type TemplateValues,
} from "@/lib/templates-api";

// DIAAT-554, DIAAT-556, D41 (workspace-26): one stored case reference. On a hearing the workspace
// opens from the hearing entity, the header, the Details "Case number" answer and the match
// suggestions all read the hearing's stored `case_reference`, and editing the header or the answer
// writes it, so they cannot drift apart. The pure rules are here so the table tests hold them.

/**
 * What the Details answer says about where it comes from, under the question (S-4.1, D41).
 * PROPOSED COPY: written by the builder, not product-approved (BD-workspace-26-6); product to
 * confirm or replace the wording. It makes no claim about retention.
 */
export const CASE_REFERENCE_NOTE =
  "This is the hearing's case reference. Changing it here changes it for the whole hearing.";

/**
 * The question that is the hearing's case reference: the template's first short-text question, as
 * the API reads it when a dictation is submitted (`first_text`, backend-14: that answer becomes the
 * dictation's `reference_key`). Null for no template, one that asks no short text, and one whose
 * first short text starts with the judge's name (that is not a case reference, and is never
 * written to the hearing).
 */
export function caseReferenceField(
  template: Pick<AvailableTemplate, "fields"> | null | undefined
): TemplateFormField | null {
  const first = template?.fields.find((field) => field.type === "text");
  return first && !first.prefill ? first : null;
}

/**
 * What to do with the answer after the judge changed it: the reference to store, or null when the
 * stored one is already that or the answer is not one the API would accept (empty, too long, more
 * than a line). An answer that is not a reference is left as typed (the form's own checks speak
 * of it); the stored reference is never emptied by it.
 */
export function referenceToStore(
  template: Pick<AvailableTemplate, "fields"> | null | undefined,
  values: TemplateValues,
  stored: string | null
): string | null {
  const field = caseReferenceField(template);
  if (!field) return null;
  const answer = ownValue(values, field.tag);
  if (typeof answer !== "string") return null;
  const checked = checkCaseReference(answer);
  if (!checked.ok) return null;
  return checked.caseReference === (stored ?? "")
    ? null
    : checked.caseReference;
}

/**
 * The answers after the stored reference changed (the header was edited): the case number answer
 * follows it if the judge has answered it. An answer they have not given is not made one: it shows
 * the stored reference without being saved as theirs (see `withPrefills`).
 */
export function answersFollowingReference(
  template: Pick<AvailableTemplate, "fields"> | null | undefined,
  values: TemplateValues,
  stored: string | null
): TemplateValues {
  const field = caseReferenceField(template);
  if (!(field && stored)) return values;
  if (!Object.hasOwn(values, field.tag)) return values;
  return ownValue(values, field.tag) === stored
    ? values
    : { ...values, [field.tag]: stored };
}
