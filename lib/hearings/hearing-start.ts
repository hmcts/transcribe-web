import { ROUTES } from "@/lib/routes";
import type { AvailableTemplate } from "@/lib/templates-api";
import { createHearingRecord } from "./records-api";
import { addRecordingHref } from "./routes";

// DIAAT-560a, D30, D41: starting a hearing. The hearing is made first (it exists even if nothing is
// added to it afterwards), then the judge goes where the way they chose to start leads. The pure
// rules (what is offered, where each way leads, the words) are here so the table tests hold them;
// the page (components/hearings/new-hearing) only draws them.

/** The three ways to start (the prototype's `nmode`). */
export type StartMode = "dictate" | "upload" | "later";

export const START_MODES: readonly StartMode[] = ["dictate", "upload", "later"];

/** The radio value of the "No template" card; a template id is a UUID, so it cannot collide. */
export const NO_TEMPLATE = "none";

// ─── the adapter ───────────────────────────────────────────────────────────────────────────────

export interface CreateHearingInput {
  /** The chosen template, or null for No template. */
  templateId: string | null;
  /** As the judge typed it, less the spaces at its ends. */
  caseReference: string;
  /** `YYYY-MM-DD`, or null when the date was cleared. */
  hearingDate: string | null;
  /** The same value on a retry of the same details lets the API hand back the hearing already made. */
  idempotencyKey?: string;
}

/** What the page needs of the hearing it made. */
export interface CreatedHearing {
  hearingId: string;
}

/**
 * The seam between the page and the hearing entity. The real one is `createHearing`; a test (or a
 * demo with no backend) passes another to the page. It rejects when nothing was made.
 */
export type HearingStarter = (
  input: CreateHearingInput
) => Promise<CreatedHearing>;

/**
 * The real implementation: `POST /api/hearing-records` (permission `hearing.own`; the API refuses
 * it, 404 `hearing_records_off`, until its `hearing_records` flag is on). The JSON goes as
 * `application/octet-stream` (records-api.ts, P-18).
 */
export const createHearing: HearingStarter = async (input) => {
  const record = await createHearingRecord({
    case_reference: input.caseReference,
    hearing_date: input.hearingDate,
    template_id: input.templateId,
    ...(input.idempotencyKey && { idempotency_key: input.idempotencyKey }),
  });
  return { hearingId: record.hearing_id };
};

// ─── what is offered ───────────────────────────────────────────────────────────────────────────

/**
 * Whether "No template" is offered. Jira 560 keeps it ("No template kept"), but only where the
 * workspace can open a hearing that has no template. The workspace area has not said so yet (its
 * spec's `supportsNoTemplate`), so until it does this is the live `/record` rule: only a
 * jurisdiction that has no templates to choose from. One place to change when it does (BD-hearings-14-4).
 */
export function supportsNoTemplate(
  templates: readonly AvailableTemplate[]
): boolean {
  return templates.length === 0;
}

export interface ModeAvailability {
  /** `dictation_enabled` is on. */
  dictationEnabled: boolean;
  /** The role may dictate (`dictation.use`). */
  canDictate: boolean;
  /** The role may own recordings (`recording.own`). */
  canOwnRecordings: boolean;
  /** The jurisdiction uses hearing recordings (DIAAT-330). */
  hasHearingRecordings: boolean;
}

/**
 * The ways to start that apply, in order. "Dictate now" and "Answer the questions first" are
 * dictation's (Details saves through the live-draft routes, which the API refuses with 403
 * `dictation_disabled` when dictation is off, D34), so both need it on and the permission;
 * "Upload the recording" needs recordings.
 */
export function availableModes(a: ModeAvailability): StartMode[] {
  const dictation = a.dictationEnabled && a.canDictate;
  const modes: StartMode[] = [];
  if (dictation) modes.push("dictate");
  if (a.canOwnRecordings && a.hasHearingRecordings) modes.push("upload");
  if (dictation) modes.push("later");
  return modes;
}

/** The mode that is selected: the wanted one if it applies, else the first that does, else none. */
export function effectiveMode(
  wanted: StartMode,
  available: readonly StartMode[]
): StartMode | null {
  return available.includes(wanted) ? wanted : (available[0] ?? null);
}

/** Why there is nothing to start with (facts from settings and roles, never a guess). */
export function noModeReason(
  a: ModeAvailability,
  jurisdictionName: string
): string {
  const reasons: string[] = [];
  if (a.canDictate && !a.dictationEnabled) {
    reasons.push("Dictation is switched off at the moment.");
  }
  if (a.canOwnRecordings && !a.hasHearingRecordings) {
    reasons.push(`Recordings aren't used in ${jurisdictionName}.`);
  }
  if (reasons.length === 0) {
    reasons.push("Your role can't start a hearing in this way.");
  }
  return reasons.join(" ");
}

// ─── the words ─────────────────────────────────────────────────────────────────────────────────

export const MODE_LABELS: Record<
  StartMode,
  { title: string; description: string; submit: string }
> = {
  dictate: {
    title: "Dictate now",
    description: "Speak your notes. You can add the recording later.",
    submit: "Start dictating",
  },
  upload: {
    title: "Upload the recording",
    description: "Get a transcript first, then dictate.",
    submit: "Continue to upload",
  },
  later: {
    title: "Answer the questions first",
    description: "Open the template's questions in Details.",
    submit: "Continue to questions",
  },
};

/** `{service}. {n} questions · dictate {sections}.` (P:3030); a part with nothing to say is left out. */
export function templateDescription(template: AvailableTemplate): string {
  const questions = template.fields.length;
  const sections = (template.sections ?? [])
    .map((section) => section.label.trim().toLowerCase())
    .filter(Boolean);
  const service = template.service?.trim();
  const counted = `${questions} ${questions === 1 ? "question" : "questions"}`;
  const dictated =
    sections.length > 0 ? ` · dictate ${sections.join(", ")}` : "";
  return `${service ? `${service}. ` : ""}${counted}${dictated}.`;
}

/** The template that starts selected: the remembered one if it is offered, else the first, else No template. */
export function initialTemplateId(
  templates: readonly AvailableTemplate[],
  lastUsedId: string | null
): string {
  if (lastUsedId && templates.some((t) => t.id === lastUsedId)) {
    return lastUsedId;
  }
  return templates[0]?.id ?? NO_TEMPLATE;
}

// ─── where it leads ────────────────────────────────────────────────────────────────────────────

export interface StartOutcome {
  href: string;
  /** Shown once on arrival; none when the next page says what to do itself (upload). */
  toast: string | null;
}

/**
 * Where a new hearing goes (P:3064-3066): dictate to its Notes tab, upload to Add a recording for
 * it, questions to its Details tab. The workspace address is `ROUTES.workspace`, not
 * `useHearingHref`: a hearing record's id is not a recording job's, so there is no old page to
 * fall back to (BD-hearings-14-5).
 */
export function startOutcome(
  mode: StartMode,
  hearingId: string,
  reference: string
): StartOutcome {
  switch (mode) {
    case "dictate":
      return {
        href: ROUTES.workspace(hearingId, "notes"),
        toast: `${reference} created. Press Record when you're ready.`,
      };
    case "upload":
      return { href: addRecordingHref(hearingId), toast: null };
    case "later":
      return {
        href: ROUTES.workspace(hearingId, "details"),
        toast: `${reference} created`,
      };
  }
}

export const CREATE_FAILED_MESSAGE =
  "We couldn't create the hearing. Nothing has been saved. Try again.";
