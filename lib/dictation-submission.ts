/**
 * Where a dictation is submitted (`POST /api/live-transcription/submission`), and
 * how its body is sent. The record page makes the submission, with its telemetry
 * (OBS-4).
 */

export const SUBMISSION_PATH = "/api/live-transcription/submission";
/**
 * The submission's JSON body is sent as exactly application/octet-stream:
 * Front Door's WAF blocks the judge's free text (the notes are HTML), and its
 * BenchNotes allow rule admits only this type on this path, as it does for
 * uploads (DIAAT-360). Caddy sets it back to application/json for the API
 * inside the cluster (Caddyfile, @submission), which still validates the body.
 */
export const SUBMISSION_CONTENT_TYPE = "application/octet-stream";
