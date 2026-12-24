import type { AdminTemplate, TemplateStage } from "@/lib/templates-api";

/**
 * Versions in the template editor (DIAAT-563 T-13, S-6.11, D32 provisional, D42, SD-3, SD-24;
 * prototype lines 3371, 3575 to 3589 and 3667 to 3695): the state it is in and every sentence
 * that speaks of a version, kept out of the components so they can be tested on their own.
 *
 * Everything here is behind `template_versioning` (the caller passes the flag) and reads its
 * numbers from the API's latest answer, never remembered or counted by the web: `version_number`
 * is the latest numbered version (a save, a stage move and a publish are each one, SD-24) and
 * `live_version` is the one judges get while a newer one is in progress. The sentences say
 * "version {n}" for what the API just returned and nothing about how many saves it took.
 *
 * The sentences that state how the service behaves ("applies from each judge’s next new
 * hearing", "hearings already started keep the version they started with") are true of the API's
 * pinning (templates-9, DIAAT-539 AC 1.3.2) but the product owner confirms them before the flag
 * is switched on in a real environment (D39; decision file BD-templates-25-2).
 */

/** The stage a version in progress can be in: it is never Live (that publishes it). */
export type RevisionStage = "draft" | "test";

export type InProgress = {
  kind: "in-progress";
  /** The version in progress. */
  n: number;
  /** The live version judges get meanwhile. */
  m: number;
  stage: RevisionStage;
};

/** A Live template with nothing in progress: `n` is the live version. */
export type LiveOnly = { kind: "live"; n: number };

export type VersionState = InProgress | LiveOnly;

/**
 * The versioning state of a template, or null when none of it shows: the flag is off, the
 * template is neither Live nor has a version in progress, or the API sent no `version_number`
 * to speak of (an API from before it).
 */
export function versionStateOf(
  template: AdminTemplate,
  enabled: boolean
): VersionState | null {
  if (!enabled) return null;
  const n = template.version_number;
  if (typeof n !== "number") return null;
  const m = template.live_version;
  if (typeof m === "number") {
    return {
      kind: "in-progress",
      n,
      m,
      stage: template.revision_stage === "test" ? "test" : "draft",
    };
  }
  return template.stage === "live" ? { kind: "live", n } : null;
}

/** `with your test group` or `a draft`, as the notice and the toasts say where the version is. */
export function stageWords(stage: RevisionStage): string {
  return stage === "test" ? "with your test group" : "a draft";
}

// The frame -------------------------------------------------------------------------------

export function inProgressTitle(state: InProgress): string {
  return `You’re working on version ${state.n}, ${stageWords(state.stage)}.`;
}

export function inProgressText(state: InProgress): string {
  return `Judges keep using version ${state.m} until this one is tested and signed off on the Publish step. Then it applies from each judge’s next new hearing; hearings already started keep the version they started with.`;
}

/**
 * The quiet line for a Live template with nothing in progress (prototype line 3371). The
 * prototype and the spec say `n + 1`: the next save is the next numbered version, which is the
 * one number here the web works out (BD-templates-25-3).
 */
export function liveLine(state: LiveOnly): string {
  return `This template is live. Saving a change makes version ${state.n + 1} as a draft. Judges keep using version ${state.n} until it’s tested and signed off.`;
}

export function discardLabel(n: number): string {
  return `Discard version ${n}…`;
}

// Save ------------------------------------------------------------------------------------

/** The version judges keep: the live one, or the one the API says they keep while another is in progress. */
export function judgesKeep(state: VersionState | null): number | null {
  if (state === null) return null;
  return state.kind === "in-progress" ? state.m : state.n;
}

export function versionSaveBarText(m: number): string {
  return `Unsaved changes. Judges keep version ${m} until you test and publish this one.`;
}

/**
 * The toast after a save of a Live template, from the API's answer: a save that started a
 * version (`before` had none in progress, `saved` has one), or one that left the version in
 * progress where it was. Null when the save did not touch a version, so the caller says what it
 * always says.
 */
export function versionSavedToast(
  before: AdminTemplate,
  saved: AdminTemplate
): string | null {
  const after = versionStateOf(saved, true);
  if (after?.kind !== "in-progress") return null;
  if (typeof before.live_version !== "number") {
    return `Saved as version ${after.n}, a draft. Judges keep version ${after.m} until you test this one and it’s signed off.`;
  }
  return `Saved. Version ${after.n} is still ${stageWords(after.stage)}; judges keep version ${after.m}.`;
}

// Publish ---------------------------------------------------------------------------------

export function publishLegend(n: number): string {
  return `Version ${n}: who gets it?`;
}

export function publishSub(n: number, m: number): string {
  return `Version ${m} stays live for every judge until version ${n} goes live.`;
}

/** The three cards of the Publish step for a version (prototype lines 3671 to 3673). */
export function versionStageChoices(
  n: number,
  m: number
): { stage: TemplateStage; title: string; text: string }[] {
  return [
    {
      stage: "draft",
      title: "Draft",
      text: `Only administrators see version ${n}, in Preview.`,
    },
    {
      stage: "test",
      title: "Test",
      text: `Your test group gets version ${n} on their new hearings. Everyone else keeps version ${m}.`,
    },
    {
      stage: "live",
      title: "Live",
      text: `Every judge gets version ${n} on their next new hearing. Hearings already started keep the version they started with.`,
    },
  ];
}

export const VERSION_SIGN_OFF_TEXT =
  "A new version can only go live once the service lead has signed it off.";

/** The tab title of the version's Publish step (prototype line 3670). */
export function versionPublishTitle(name: string, n: number): string {
  return `${name} – Publish version ${n}`;
}

/**
 * The toast after Save on the version's Publish step, from the API's answer and the state
 * before it: a publish made the numbered version `saved.version_number` and the live version is
 * then that; a move to Test or Draft says which version judges keep.
 */
export function versionPublishedToast(
  chosen: TemplateStage,
  before: InProgress,
  saved: AdminTemplate
): string {
  const n =
    typeof saved.version_number === "number" ? saved.version_number : before.n;
  if (chosen === "live") {
    return `Version ${n} is live. Judges get it on their next new hearing; hearings already started keep version ${before.m} or earlier.`;
  }
  if (chosen === "test") {
    return `Your test group now gets version ${n} on new hearings.`;
  }
  const m =
    typeof saved.live_version === "number" ? saved.live_version : before.m;
  return `Version ${n} is a draft. Judges keep version ${m}.`;
}

// Discard ---------------------------------------------------------------------------------

export function discardTitle(n: number): string {
  return `Discard version ${n}?`;
}

export function discardText(m: number): string {
  return `Everything changed since version ${m} is lost. Judges carry on with version ${m}, as now.`;
}

export const KEEP_VERSION = "Keep it";

export function discardConfirm(n: number): string {
  return `Discard version ${n}`;
}

export function discardedToast(n: number, m: number): string {
  return `Version ${n} discarded. Judges carry on with version ${m}.`;
}

// The list and the editor's other places ----------------------------------------------------

/** The second line under the stage badge in the list: the live version shows as the stage. */
export function listVersionLine(state: InProgress): string {
  return `Version ${state.n} in ${state.stage === "test" ? "Test" : "Draft"}`;
}

export function previewHeading(n: number): string {
  return `Preview of version ${n}`;
}

/**
 * What Go back says in its confirm under versioning (D32 provisional; the prototype's
 * `tegobackok` published at once, which this does not). With nothing in progress it makes a new
 * draft version (the spec's sentence). With one in progress it replaces that working copy, and
 * says so (BD-templates-25-4).
 */
export function goBackVersionText(state: VersionState, k: number): string {
  if (state.kind === "in-progress") {
    return `This replaces version ${state.n} with a new version made from version ${k}’s settings, as a draft. Judges keep version ${state.m} until it is tested and signed off.`;
  }
  return `This makes a new version with version ${k}’s settings, as a draft. Judges keep version ${state.n} until it is tested and signed off.`;
}

// The live editor --------------------------------------------------------------------------
// The Templates tab of Admin, shown while the redesign is off. The API honours a version in
// progress whatever the flags say, so that editor has to speak of it too (DIAAT-547).

/** The version in progress of a template, whatever the flags say; null when there is none. */
export function versionInProgress(template: AdminTemplate): InProgress | null {
  const state = versionStateOf(template, true);
  return state?.kind === "in-progress" ? state : null;
}

export function liveEditorVersionTitle({ n, m }: InProgress): string {
  return `Judges still get version ${m} of this template. Version ${n} is waiting.`;
}

export function liveEditorVersionText({ n, m, stage }: InProgress): string[] {
  return [
    `This page shows version ${n}, ${
      stage === "test"
        ? "which only your test group gets"
        : "a draft that no judge gets"
    }. What you save here goes into the waiting version, not to judges, and this page cannot publish it.`,
    `To change who can choose the template, discard version ${n} first. Deleting the template takes version ${m} away from judges too.`,
  ];
}

export function liveEditorDiscardText(
  { m }: InProgress,
  unsaved: boolean
): string {
  return `This removes every change made since version ${m} to the template’s name, service, Word file and fields. ${
    unsaved
      ? "The changes you have not saved are lost and cannot be recovered. "
      : ""
  }Judges carry on with version ${m}, as now. Versions already saved stay in the template’s history.`;
}

/** After a new file for a template with a version in progress. Null when there is none. */
export function versionUploadedToast(
  saved: AdminTemplate,
  fileName: string
): string | null {
  const state = versionInProgress(saved);
  if (!state) return null;
  return `Uploaded ${fileName} to version ${state.n}. Judges keep version ${state.m}.${
    saved.problems.length > 0 ? " Link its new boxes next." : ""
  }`;
}

/** After going back to version `k` while a version is in progress. Null when there is none. */
export function versionRestoredToast(
  saved: AdminTemplate,
  k: number
): string | null {
  const state = versionInProgress(saved);
  if (!state) return null;
  return `Version ${state.n} now has version ${k}’s settings, as a draft. Judges keep version ${state.m}.`;
}
