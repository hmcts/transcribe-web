/**
 * What deleting a template says (DIAAT-563 T-11, S-6.6, DIAAT-528, D4, SD-10). A template is
 * deleted only in Draft, after a named confirm; any other stage, or a version in progress, is
 * told to move to Draft first (and to discard the version first, which the prototype's
 * dialog did not say: it sent the person to a step that cannot move the template).
 */

import {
  type AdminTemplate,
  TEMPLATE_NOT_DRAFT,
  TemplateRefusedError,
  VERSION_IN_PROGRESS,
} from "@/lib/templates-api";

/**
 * The version in progress, if the API says there is one (`live_version` or `revision_stage`
 * are sent only while a Live template has a working copy, unit 9). `number` is the version's
 * own number, read from the API's `version_number`, never worked out here (SD-24); null when
 * the API did not send it.
 */
export function versionInProgress(
  template: AdminTemplate
): { number: number | null } | null {
  const extra = template as AdminTemplate & {
    live_version?: unknown;
    revision_stage?: unknown;
    version_number?: unknown;
  };
  const inProgress =
    typeof extra.live_version === "number" ||
    extra.revision_stage === "draft" ||
    extra.revision_stage === "test";
  if (!inProgress) return null;
  return {
    number:
      typeof extra.version_number === "number" ? extra.version_number : null,
  };
}

/** Whether the template must be moved to Draft (or its version discarded) before it can be deleted. */
export function mustMoveToDraftFirst(template: AdminTemplate): boolean {
  return template.stage !== "draft" || versionInProgress(template) !== null;
}

export const DELETE_BUTTON = "Delete template…";

export function moveToDraftTitle(name: string): string {
  return `Move “${name}” to Draft first`;
}

/** `It’s {live|in Test} now{, and version {n} is in progress}.` and, with a version, what to do. */
export function moveToDraftText(template: AdminTemplate): {
  why: string;
  discard: string | null;
} {
  const inProgress = versionInProgress(template);
  const now =
    template.stage === "live"
      ? "live"
      : template.stage === "test"
        ? "in Test"
        : "in Draft";
  const version =
    inProgress === null
      ? null
      : inProgress.number === null
        ? "a newer version"
        : `version ${inProgress.number}`;
  return {
    why: `A template can only be deleted once it’s in Draft, so no judge is choosing it. It’s ${now} now${version ? `, and ${version} is in progress` : ""}.`,
    discard: version
      ? `Discard ${inProgress?.number === null ? "that version" : version} first, then move the template to Draft.`
      : null,
  };
}

export function goToPublishLabel(): string {
  return "Go to Publish";
}

/** DIAAT-528 names the template and the jurisdiction. */
export function deleteTitle(name: string, jurisdictionName: string | null) {
  return jurisdictionName
    ? `Delete “${name}” from ${jurisdictionName}?`
    : `Delete “${name}”?`;
}

/** TODO(D39): the product owner confirms the second sentence before the flag is switched on. */
export const DELETE_TEXT =
  "Judges won’t be able to choose it. Hearings that used it keep their answers and documents.";

export const KEEP_IT = "Keep it";
export const DELETE_CONFIRM = "Permanently delete";

export function deletedToast(name: string): string {
  return `Deleted ${name}`;
}

/** A stale page: the API says the template is not in Draft any more (or has a version in progress). */
export function isNotDraftRefusal(err: unknown): err is TemplateRefusedError {
  return (
    err instanceof TemplateRefusedError &&
    (err.code === TEMPLATE_NOT_DRAFT || err.code === VERSION_IN_PROGRESS)
  );
}
