import { apiClient } from "@/lib/api-client";

// DIAAT-549b part e, DIAAT-548, DIAAT-552, D29: the hearing summary API
// (`GET /api/hearing-summary`, permission `hearing.own`, built by
// `backend-17-summary-endpoint`). One read returns the user's hearings and
// dictations, each with its recording, notes and decision state and the status
// the server worked out, so the list and Today make no request per row.
//
// This module is the typed contract and the fetch. The shape check is by hand
// (as `parseRuntimeFlags` is), not zod: an answer that is not this shape is
// "unavailable", and the caller falls back to the Phase 1 sources. The mapping
// to `HearingListItem` is `summary-adapter.ts`.
//
// Field names are the API's (snake_case), read from the response models in
// `transcribe-api` `api/routes_hearing_records.py` (`SummaryItem` and friends).

export type SummaryKind = "hearing" | "dictation";

export type SummaryRecordingState =
  | "none"
  | "processing"
  | "ready"
  | "failed"
  | "partial";

export type SummaryDecisionState = "none" | "draft" | "ready" | "issued";

/** The seven words of the vocabulary, as the API's keys. */
export type SummaryStatus =
  | "draft"
  | "transcribing"
  | "review"
  | "drafting"
  | "ready"
  | "issued"
  | "attention";

export interface SummaryItem {
  id: string;
  kind: SummaryKind;
  /** null when there is none, or when the API does not give it (D12). The UI never hides it itself. */
  case_reference: string | null;
  created_at: string | null;
  updated_at: string | null;
  last_activity_at: string | null;
  /** yyyy-mm-dd; always null for a dictation. */
  hearing_date: string | null;
  /** `name` is null when the template has been deleted. A dictation's `id` is null. */
  template: { id: string | null; name: string | null } | null;
  recording: {
    state: SummaryRecordingState;
    days: number;
    days_complete: number;
    days_failed: number;
    days_processing: number;
    progress_percent: number | null;
    duration_seconds: number | null;
    /** null until the count is known (a cold cache). Never "0" for "not known". */
    passages_to_check: number | null;
  };
  /** null when the hearing has no workspace (and always for a dictation). */
  notes: { words: number; sections: number } | null;
  decision: {
    state: SummaryDecisionState;
    /** How many things are left to finish; null while no decision store gives it. */
    missing: number | null;
    source: "decision" | "dictation" | null;
    /** A version was issued, also after a "Make a new version" (DIAAT-542): it can't be deleted. Absent from an older API. */
    has_issued_version?: boolean;
  };
  /**
   * The API's own status key. The row's status is computed by `statusOf` (D3, one place); this is
   * read for one thing only: a hearing with no decision that the API calls "drafting" has content
   * the counts above do not show (answers to the template's questions), so it is a draft.
   */
  status: SummaryStatus;
  /** Only present if the API sends it; never used for display (labels live in status.ts). */
  party?: string | null;
}

export interface SummaryPage {
  items: SummaryItem[];
  total: number;
}

// ---------------------------------------------------------------------------
// Shape check
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringOrNull(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function countOrNull(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return count(value);
}

const RECORDING_STATES: readonly SummaryRecordingState[] = [
  "none",
  "processing",
  "ready",
  "failed",
  "partial",
];
const DECISION_STATES: readonly SummaryDecisionState[] = [
  "none",
  "draft",
  "ready",
  "issued",
];
const STATUSES: readonly SummaryStatus[] = [
  "draft",
  "transcribing",
  "review",
  "drafting",
  "ready",
  "issued",
  "attention",
];

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof value === "string" &&
    (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/**
 * One item, or null when it lacks what a row cannot do without (an id, a kind,
 * the recording and decision objects, counts that are numbers). A value of an
 * enum the web does not know (a state added later) becomes the safe one, as
 * `statusOf` does: never blank, never a throw.
 */
export function parseSummaryItem(raw: unknown): SummaryItem | null {
  if (!isObject(raw)) return null;
  const { id, kind, recording, decision, notes, template } = raw;
  if (typeof id !== "string" || id === "") return null;
  if (kind !== "hearing" && kind !== "dictation") return null;
  if (!isObject(recording) || !isObject(decision)) return null;

  const days = count(recording.days);
  const daysComplete = count(recording.days_complete);
  const daysFailed = count(recording.days_failed);
  const daysProcessing = count(recording.days_processing);
  if (
    days === undefined ||
    daysComplete === undefined ||
    daysFailed === undefined ||
    daysProcessing === undefined
  ) {
    return null;
  }
  const progress = countOrNull(recording.progress_percent);
  const duration = countOrNull(recording.duration_seconds);
  const passages = countOrNull(recording.passages_to_check);
  if (
    progress === undefined ||
    duration === undefined ||
    passages === undefined
  ) {
    return null;
  }

  const caseReference = stringOrNull(raw.case_reference);
  const createdAt = stringOrNull(raw.created_at);
  const updatedAt = stringOrNull(raw.updated_at);
  const lastActivity = stringOrNull(raw.last_activity_at);
  const hearingDate = stringOrNull(raw.hearing_date);
  if (
    caseReference === undefined ||
    createdAt === undefined ||
    updatedAt === undefined ||
    lastActivity === undefined ||
    hearingDate === undefined
  ) {
    return null;
  }

  let parsedNotes: SummaryItem["notes"] = null;
  if (notes !== null && notes !== undefined) {
    if (!isObject(notes)) return null;
    const words = count(notes.words);
    const sections = count(notes.sections);
    if (words === undefined || sections === undefined) return null;
    parsedNotes = { words, sections };
  }

  let parsedTemplate: SummaryItem["template"] = null;
  if (template !== null && template !== undefined) {
    if (!isObject(template)) return null;
    const templateId = stringOrNull(template.id);
    const templateName = stringOrNull(template.name);
    if (templateId === undefined || templateName === undefined) return null;
    parsedTemplate = { id: templateId, name: templateName };
  }

  const missing = countOrNull(decision.missing);
  if (missing === undefined) return null;
  const source =
    decision.source === "decision" || decision.source === "dictation"
      ? decision.source
      : null;

  // Only what the API sends (D12): no party, or a null one, is no party.
  const party = typeof raw.party === "string" ? raw.party : undefined;

  return {
    id,
    kind,
    case_reference: caseReference,
    created_at: createdAt,
    updated_at: updatedAt,
    last_activity_at: lastActivity,
    hearing_date: hearingDate,
    template: parsedTemplate,
    recording: {
      state: oneOf(recording.state, RECORDING_STATES, "none"),
      days,
      days_complete: daysComplete,
      days_failed: daysFailed,
      days_processing: daysProcessing,
      progress_percent: progress,
      duration_seconds: duration,
      passages_to_check: passages,
    },
    notes: parsedNotes,
    decision: {
      state: oneOf(decision.state, DECISION_STATES, "none"),
      missing,
      source,
      // DIAAT-542: kept only when true, so an older API's items read as before.
      ...(decision.has_issued_version === true
        ? { has_issued_version: true }
        : {}),
    },
    status: oneOf(raw.status, STATUSES, "draft"),
    ...(party === undefined ? {} : { party }),
  };
}

/**
 * One page of the API's answer, or null when it is not that shape. One bad item
 * makes the whole page unusable (null): a list with a row quietly missing is
 * worse than the Phase 1 list, which is what the caller falls back to.
 */
export function parseSummaryPage(body: unknown): SummaryPage | null {
  if (!isObject(body) || !Array.isArray(body.items)) return null;
  const total = count(body.total);
  if (total === undefined) return null;
  const items: SummaryItem[] = [];
  for (const raw of body.items) {
    const item = parseSummaryItem(raw);
    if (item === null) return null;
    items.push(item);
  }
  return { items, total };
}

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

/** The API's own page limit (`MAX_LIMIT`): the fewest requests the list can make. */
export const SUMMARY_PAGE_SIZE = 100;
/** A backstop: 2 000 hearings and dictations. A judge's list is far shorter. */
export const SUMMARY_MAX_PAGES = 20;

export type SummaryResult =
  | { ok: true; items: SummaryItem[]; total: number }
  | {
      ok: false;
      /**
       * "absent": the endpoint is not there or not this user's (404, 403): Phase 1 is
       * the answer for good. "failed": anything else (a 5xx, the network, an answer that
       * is not this shape): it may work next time.
       */
      reason: "absent" | "failed";
      status?: number;
    };

/**
 * Every item the user has, in the API's order (last activity, newest first).
 * One request for up to 100 items, which is the whole list for nearly every
 * judge; more pages only when there are more. Never one request per row.
 */
export async function fetchHearingSummary(): Promise<SummaryResult> {
  const items: SummaryItem[] = [];
  let total = 0;
  for (let page = 0; page < SUMMARY_MAX_PAGES; page += 1) {
    const offset = page * SUMMARY_PAGE_SIZE;
    const response = await apiClient.request<unknown>(
      `/hearing-summary?limit=${SUMMARY_PAGE_SIZE}&offset=${offset}`,
      { method: "GET", cache: "no-store" }
    );
    if (response.error !== undefined) {
      const status = response.status;
      return {
        ok: false,
        reason: status === 404 || status === 403 ? "absent" : "failed",
        status,
      };
    }
    const parsed = parseSummaryPage(response.data);
    if (parsed === null) return { ok: false, reason: "failed" };
    items.push(...parsed.items);
    total = parsed.total;
    if (parsed.items.length === 0 || items.length >= total) break;
  }
  return { ok: true, items, total };
}
