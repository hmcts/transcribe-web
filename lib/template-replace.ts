/**
 * What uploading a new file to an existing template says (DIAAT-563 T-3, S-6.10;
 * prototype lines 3608 to 3612), apart from the component so it can be tested without drawing
 * it. The new file keeps each field's settings where the box tag matches; a box the old file did
 * not have has no field yet.
 */

import type { AdminTemplate, TemplateBox } from "@/lib/templates-api";

export const REPLACE_BUTTON = "Upload a new file";

/** The accessible name of the hidden file input. */
export const REPLACE_INPUT_NAME = "New file for this template";

export const SAVE_FIRST_TITLE = "Save your changes first?";
export const SAVE_FIRST_TEXT =
  "Uploading a new file keeps each field’s settings where the box names match. Unsaved changes would be lost.";
export const SAVE_FIRST_CANCEL = "Cancel";
export const SAVE_FIRST_CONFIRM = "Discard changes and upload";

/** The boxes of the file that no field fills (the "Boxes with no field yet"), in file order. */
export function boxesWithNoField(template: AdminTemplate): TemplateBox[] {
  const filled = new Set(template.fields.map((field) => field.tag));
  return template.boxes.filter((box) => !filled.has(box.key));
}

/**
 * The toast after a new file: `New file uploaded. Every field kept its settings.` and, when the
 * API's copy has boxes with no field and problems, what to do about them.
 *
 * - The API takes a template back to Draft while a box has no field, so the person is told
 *   (`It is a draft again until you do.`; for one that was a Draft already, `It stays a draft`).
 * - With versioning on and a live version the Live template is not taken back to Draft (unit
 *   10): judges keep using the live version, which is read from the API's `live_version`, never
 *   worked out here (SD-24).
 */
export function uploadedToast(
  replaced: AdminTemplate,
  options: { before: AdminTemplate; versioning: boolean }
): string {
  const kept = "New file uploaded. Every field kept its settings.";
  const unlinked = boxesWithNoField(replaced).length;
  if (unlinked === 0 || replaced.problems.length === 0) return kept;
  const link = ` Link its ${unlinked} new box${unlinked === 1 ? "" : "es"}.`;
  const live = replaced.live_version;
  if (options.versioning && typeof live === "number") {
    return `${kept}${link} Judges keep using version ${live}.`;
  }
  return options.before.stage === "draft"
    ? `${kept}${link} It stays a draft until you do.`
    : `${kept}${link} It is a draft again until you do.`;
}
