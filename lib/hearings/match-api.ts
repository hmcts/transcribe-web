import {
  type HearingMatch,
  type MatchSuggestion,
  suggestionToMatch,
} from "./match";
import { HearingRecordsError, recordsRequest } from "./records-api";

// DIAAT-554 (UI parts), DIAAT-560c, D5: the match suggestions from the backend
// (`POST /api/hearing-records/matches` with `{case_reference, exclude_hearing}` as the body,
// so the case reference never reaches a URL or an access log; backend-15) and the one call that confirms
// a dictation link (`PUT /api/hearing-records/{id}/dictations/{transcription_id}`,
// backend-14, which writes the audit entry: actor, from and to hearing, time).
//
// The endpoint only suggests. It reads and writes nothing, links nothing, and
// returns only the caller's own hearings in the active jurisdiction (D5, D2), so
// there is nothing to filter here. A suggestion is acted on only when the judge
// chooses it; nothing in this file runs a link by itself.
//
// There is no unlink here: the prototype has no unlink control and this build
// does not add one (hearings spec, sections 6 and 7 item 4). `DELETE` of a link
// exists in the API for a later unit.

/** The longest reference sent. The API normalises the first 200 characters and refuses over 1000. */
const MAX_REFERENCE_CHARS = 1000;

function isMatchSuggestion(value: unknown): value is MatchSuggestion {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.hearing_id === "string" &&
    item.hearing_id !== "" &&
    typeof item.case_reference === "string" &&
    typeof item.day_count === "number" &&
    Number.isInteger(item.day_count) &&
    item.day_count >= 0 &&
    Array.isArray(item.day_dates) &&
    item.day_dates.every((date) => typeof date === "string") &&
    typeof item.has_dictation === "boolean"
  );
}

/**
 * Checks the shape at run time (the API's types are not generated for this route yet) and keeps the
 * suggestions that have what the card needs; one odd entry never takes the others with it. Anything
 * that is not a list is an error, so the caller falls back.
 */
export function parseSuggestions(body: unknown): HearingMatch[] {
  if (!Array.isArray(body)) {
    throw new HearingRecordsError(
      "The match service sent an unexpected answer."
    );
  }
  return body.filter(isMatchSuggestion).map((item) =>
    suggestionToMatch({
      ...item,
      recording_state:
        typeof item.recording_state === "string" ? item.recording_state : "",
      created_at: typeof item.created_at === "string" ? item.created_at : null,
    })
  );
}

/**
 * The hearings the judge may add this recording to, newest first (the endpoint's order). A reference
 * that normalises to nothing gives an empty list without a request. A failed call throws a
 * `HearingRecordsError` (403 and 404 when the endpoint is off or not allowed): the caller falls back
 * to the client-side comparison.
 */
export async function fetchMatchSuggestions(
  caseReference: string,
  options: { excludeHearing?: string } = {}
): Promise<HearingMatch[]> {
  const reference = caseReference.trim().slice(0, MAX_REFERENCE_CHARS);
  if (reference === "") return [];
  const request: { case_reference: string; exclude_hearing?: string } = {
    case_reference: reference,
  };
  if (options.excludeHearing) request.exclude_hearing = options.excludeHearing;
  // A POST that changes nothing: `recordsRequest` sends the JSON as `application/octet-stream` (P-18).
  const body = await recordsRequest<unknown>("/matches", {
    method: "POST",
    body: request,
  });
  return parseSuggestions(body);
}

/** What `PUT .../dictations/{id}` answers (200, also when it was already linked here). */
export interface DictationLink {
  hearing_id: string;
  transcription_id: string;
}

/**
 * The confirm call for linking a dictation to a hearing the judge chose. One call, one link, one audit
 * entry on the server; a dictation already linked to another hearing is a 409 `already_linked`
 * (`HearingRecordsError.code`), never silently moved. Sent only from a click.
 */
export function confirmDictationLink(
  hearingId: string,
  transcriptionId: string
): Promise<DictationLink> {
  return recordsRequest<DictationLink>(
    `/${encodeURIComponent(hearingId)}/dictations/${encodeURIComponent(transcriptionId)}`,
    { method: "PUT" }
  );
}
