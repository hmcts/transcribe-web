// The shape of backend-7's `GET /api/v1/hearings/{id}/transcript-export`, as
// transcribe-api's `routes_recording.export_hearing_transcript` and
// `documents/transcript_export.py` write it (checked on the redesign API
// branch, DIAAT-561). The web tests build their fake API answers from this one
// place, so when the API's shape changes this file is the one to change, and
// the tests that read it say what no longer holds.

export const HEARING_ID = "11111111-1111-1111-1111-111111111111";
export const DAY_ID = "22222222-2222-2222-2222-222222222222";

export const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** `transcript_export.content_disposition(file_name(reference, "docx"))`, for "Müller-Smith 12-3". */
export const API_CONTENT_DISPOSITION =
  "attachment; filename=\"M_ller-Smith 12-3 transcript.docx\"; filename*=UTF-8''M%C3%BCller-Smith%2012-3%20transcript.docx";

/** What the API sends for a file: a whole body with its length, never cached. */
export function apiFileResponse(
  bytes: Uint8Array = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])
): Response {
  return new Response(bytes as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": DOCX_MEDIA_TYPE,
      "Content-Disposition": API_CONTENT_DISPOSITION,
      "Content-Length": String(bytes.length),
      "Cache-Control": "no-store",
    },
  });
}

/** The API's refusals: `{"detail": {"code", "message"}, "request_id"}` (`_export_refusal`), or a plain `detail` string. */
export function apiRefusal(
  status: number,
  detail: { code: string; message: string } | string,
  requestId = "req-123"
): Response {
  return new Response(JSON.stringify({ detail, request_id: requestId }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const API_REFUSALS = {
  flagOff: () =>
    apiRefusal(404, {
      code: "transcript_export_off",
      message: "Transcript export is not switched on.",
    }),
  notFound: () => apiRefusal(404, "Hearing not found"),
  // The export route's own refusal (`_export_refusal(404, "day_not_found", ...)`), coded like the
  // others. The plain "Day not found" belongs to `GET /hearings/{id}?day=`, a different route.
  dayNotFound: () =>
    apiRefusal(404, {
      code: "day_not_found",
      message: "That day is not a day of this hearing.",
    }),
  noTranscript: () =>
    apiRefusal(409, {
      code: "no_transcript",
      message: "There is no transcript to export yet.",
    }),
  tooLarge: () =>
    apiRefusal(413, {
      code: "export_too_large",
      message:
        "This transcript is too large to export in one go. Export one day at a time.",
    }),
  timeout: () =>
    apiRefusal(503, {
      code: "export_timeout",
      message:
        "The transcript could not be exported in time. Please try again, or export one day at a time.",
    }),
  noPermission: () => apiRefusal(403, "Forbidden"),
  serverError: () => apiRefusal(500, "Internal Server Error"),
};
