import { apiClient } from "@/lib/api-client";

// DIAAT-560a, DIAAT-554: the web's one request to `/api/hearing-records` (the hearing entity,
// D30). `lib/hearings/hearing-start.ts` (New hearing) and the match unit (hearings-15) call
// through it, so the rules for a hearing-record call are in one place.
//
// P-18: Front Door's WAF lets only `application/octet-stream` bodies through on several paths
// (the live draft, a template save, a hearing submission, a recording upload). A plain
// `application/json` POST passes locally and fails only when deployed, so every write here sends
// its JSON text as `application/octet-stream`, as `saveTemplate` does. The API reads the body as
// JSON whatever the content type is (backend-13, `read_json_body`).

export const HEARING_RECORDS_CONTENT_TYPE = "application/octet-stream";

/** What `POST /api/hearing-records` takes (`HearingRecordCreate`). */
export interface HearingRecordCreate {
  case_reference: string;
  /** `YYYY-MM-DD`; left out, the hearing has no date of its own. */
  hearing_date?: string | null;
  template_id?: string | null;
  template_revision?: string | null;
  /** A retry that repeats it gets the hearing already made (the same user, 200). At most 64 characters. */
  idempotency_key?: string;
}

/** The template a hearing started with (`PinnedTemplateResponse`). */
export interface HearingRecordTemplate {
  id: string;
  name: string | null;
  revision: string | null;
  version: number | null;
}

/** What the API answers for a hearing (`HearingRecordResponse`), the parts a page reads. */
export interface HearingRecord {
  hearing_id: string;
  case_reference: string | null;
  hearing_date: string | null;
  template: HearingRecordTemplate | null;
  template_state: "current" | "newer_available" | "no_longer_offered" | null;
  durable: boolean;
  /** Recording days the hearing holds (0 for a hearing made with no recording yet). */
  day_count?: number;
  /** Dictations linked to it, newest first (backend-14). */
  dictation_ids?: string[];
  /** Whether notes or answers are kept for it (backend-16). */
  has_workspace?: boolean;
}

/** What `PATCH /api/hearing-records/{id}` takes: any of these, at least one. */
export interface HearingRecordPatch {
  case_reference?: string;
  hearing_date?: string | null;
  template_id?: string | null;
  template_revision?: string | null;
}

/** A refused or failed call to the hearing-record routes. `code` is the API's `detail.code`. */
export class HearingRecordsError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "HearingRecordsError";
    this.status = status;
    this.code = code;
  }
}

/**
 * One call to the hearing-record routes. A `body` is sent as JSON text with the Content-Type that
 * gets through the WAF; a failure of any kind is a `HearingRecordsError` (never a silent miss).
 */
export async function recordsRequest<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "PATCH"; body?: unknown } = {}
): Promise<T> {
  const { method = "GET", body } = options;
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": HEARING_RECORDS_CONTENT_TYPE };
  }
  const response = await apiClient.request<T>(`/hearing-records${path}`, init);
  if (response.error || response.data === undefined) {
    throw new HearingRecordsError(
      response.error ?? "The hearing records service sent no answer.",
      response.status,
      response.code
    );
  }
  return response.data;
}

/** One hearing of the caller's (`hearing.own`, in the active jurisdiction). A 404 is `HearingRecordsError` with `status` 404. */
export function getHearingRecord(hearingId: string): Promise<HearingRecord> {
  return recordsRequest<HearingRecord>(`/${encodeURIComponent(hearingId)}`);
}

/**
 * Change a hearing: its case reference (D41: the one stored field the header, the Details answer
 * and match suggestions read, with one `hearing.edit` history row each time, made or refused), its
 * date, or the template it is pinned to. The API answers with the hearing as it is now.
 */
export function patchHearingRecord(
  hearingId: string,
  body: HearingRecordPatch
): Promise<HearingRecord> {
  return recordsRequest<HearingRecord>(`/${encodeURIComponent(hearingId)}`, {
    method: "PATCH",
    body,
  });
}

/** What a failed delete says: some day (or the rest) could not be deleted, nothing else was, so it can be repeated (502). */
export const HEARING_RECORD_DELETE_RETRY =
  "Not every recording of this hearing could be deleted. Try again.";
/** A hearing the API does not know (404): nothing was deleted, and it is not reported as deleted. */
export const HEARING_RECORD_DELETE_NOT_FOUND =
  "This hearing could not be found, so nothing was deleted.";
export const HEARING_RECORD_DELETE_FAILED =
  "This hearing could not be deleted. Try again.";

/**
 * Delete a hearing and what belongs to it (`DELETE /api/hearing-records/{id}`, D4, backend-18):
 * every recording day, the notes and Details answers, the stored decision with all its versions.
 * Dictations linked to it are unlinked and kept. 204 resolves. Anything else is a
 * `HearingRecordsError` with the sentence to show: a 404 is NOT "already gone" here (the legacy
 * recording route's rule), because for a hearing of one's own it means nothing was deleted.
 * Needs `hearing.own`, not `recording.own`, and works whatever the jurisdiction's recording switch
 * says for a hearing with no day.
 */
export async function deleteHearingRecord(hearingId: string): Promise<void> {
  const response = await apiClient.request<undefined>(
    `/hearing-records/${encodeURIComponent(hearingId)}`,
    { method: "DELETE" }
  );
  if (!response.error && response.status === 204) return;
  const message =
    response.status === 502
      ? HEARING_RECORD_DELETE_RETRY
      : response.status === 404
        ? HEARING_RECORD_DELETE_NOT_FOUND
        : HEARING_RECORD_DELETE_FAILED;
  throw new HearingRecordsError(message, response.status, response.code);
}

/** Make a hearing (201), or get back the one this idempotency key already made (200). */
export function createHearingRecord(
  body: HearingRecordCreate
): Promise<HearingRecord> {
  return recordsRequest<HearingRecord>("", { method: "POST", body });
}
