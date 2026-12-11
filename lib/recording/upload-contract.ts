// The request contract for the two browser uploads (audio to /api/upload,
// a baseline transcript to /api/jobs/{id}/baseline), shared by the pages
// that send them and the route handlers that take them
// (lib/recording/raw-upload.ts). No "server-only": both sides import it.
//
// The file goes as the raw request body, never multipart/form-data, and
// always with exactly
//
//   Content-Type: application/octet-stream
//
// Front Door's WAF (Microsoft_DefaultRuleSet 2.1) blocks multipart bodies
// from the browser (200002/200003/921110), and raw ones too: 921110 on the
// body's first bytes, 920420 on a Content-Type such as audio/mpeg. A custom
// Allow rule exempts exactly POST /api/upload and POST
// /api/jobs/<uuid>/baseline (optional query string) with that Content-Type,
// as an exact value with no parameters. Any other value is blocked at Front
// Door, so the route handlers refuse it too (415): a mismatch shows up in
// local and test runs, not first in a deployed environment.
//
// So the Content-Type says nothing about the file. Its metadata comes in
// headers instead:
//
//   X-Upload-Filename      the file's name, URL-encoded (required)
//   X-Upload-Size          the file's size in bytes (required)
//   X-Upload-Content-Type  the type the browser gives the file (File.type),
//                          empty if it does not know it
//
// and the route handler checks the type against an allowlist on both the
// filename's extension and the declared type (lib/recording/raw-upload.ts),
// then forwards the real type to the API as the multipart part's type.

export const UPLOAD_BODY_CONTENT_TYPE = "application/octet-stream";

// What the route handlers answer, with a 503, when the API is unavailable
// for now; the recording page says the same if a 503 has no message.
export const SERVICE_UNAVAILABLE_ERROR =
  "The transcription service is temporarily unavailable. Please try again.";

// What /api/upload answers when the API failed for a reason not about the
// file, and when a body did not match its declared size (cut off on the way,
// usually): the recording page shows its own words for both (upload-failure.ts).
export const UPLOAD_FAILED_ERROR = "Failed to submit audio for transcription";
export const TOO_LARGE_ERROR =
  "Uploaded file is too large or the request body was malformed.";
// DIAAT-460: the recording was stored, but POST /api/v1/jobs gave no answer or
// failed on the API's side, so its job may have been made all the same. The
// recording page then looks for it by the upload's reference.
export const SUBMIT_UNCONFIRMED_ERROR =
  "The recording was sent, but whether it was added is not known";

export const UPLOAD_HEADERS = {
  filename: "X-Upload-Filename",
  size: "X-Upload-Size",
  contentType: "X-Upload-Content-Type",
  audioDuration: "X-Audio-Duration-Seconds",
  hearingId: "X-Hearing-Id",
  hearingDate: "X-Hearing-Date",
  caseReference: "X-Case-Reference",
  reference: "X-Upload-Reference",
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * DIAAT-460: the reference the recording page makes for each choice of file,
 * date and case reference (a random UUID), sent in X-Upload-Reference. The
 * upload route passes it to the API as the request id of both its calls and
 * as the job's idempotency key, so a retry never makes a second job and
 * /api/jobs?upload_reference= finds the job an upload made.
 */
export function isUploadReference(value: string | null): value is string {
  return value !== null && UUID.test(value);
}

/**
 * Accepted file types by extension (lower-case, with the dot): the type the
 * API is sent when the browser declares none first, then every other type a
 * browser may declare for such a file.
 */
export type UploadTypeAllowlist = Readonly<
  Record<string, readonly [string, ...string[]]>
>;

// The API's POST /api/v1/uploads accepts these extensions
// (_ALLOWED_AUDIO_EXTENSIONS in transcribe-api's routes_recording.py), and
// decodes every upload, rejecting one that is not really audio. The types
// are what browsers and operating systems report for each.
export const AUDIO_UPLOAD_TYPES: UploadTypeAllowlist = {
  ".mp3": ["audio/mpeg", "audio/mp3", "audio/mpeg3", "audio/x-mpeg-3"],
  ".wav": [
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/vnd.wave",
    "audio/x-pn-wav",
  ],
  ".mp4": ["audio/mp4", "video/mp4"],
  ".m4a": ["audio/mp4", "audio/x-m4a", "audio/m4a"],
  ".ogg": ["audio/ogg", "application/ogg", "audio/x-ogg"],
  ".flac": ["audio/flac", "audio/x-flac"],
};

// POST /api/v1/jobs/{id}/baseline accepts only .txt
// (_ALLOWED_BASELINE_EXTENSIONS), decoded as UTF-8.
export const BASELINE_UPLOAD_TYPES: UploadTypeAllowlist = {
  ".txt": ["text/plain"],
};

/**
 * The headers for sending `file` as a raw upload body. Pass them to fetch
 * with the File itself as the body: an explicit Content-Type stops fetch
 * setting its own from the Blob's type.
 */
export function rawUploadHeaders(
  file: File,
  extra: Record<string, string> = {}
): Record<string, string> {
  return {
    "Content-Type": UPLOAD_BODY_CONTENT_TYPE,
    [UPLOAD_HEADERS.contentType]: file.type,
    // URL-encoded because header values must be ASCII.
    [UPLOAD_HEADERS.filename]: encodeURIComponent(file.name),
    [UPLOAD_HEADERS.size]: String(file.size),
    ...extra,
  };
}

const MAX_FILENAME_LENGTH = 255;
// Control characters and path separators have no place in a file's name.
// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point
const UNSAFE_FILENAME_CHARS = /[\u0000-\u001f\u007f/\\]/;

/** Whether /api/upload takes this as a file's name: not blank, at most 255 characters, no control characters or slashes. */
export function isUploadFilename(name: string): boolean {
  return (
    name.trim() !== "" &&
    name.length <= MAX_FILENAME_LENGTH &&
    !UNSAFE_FILENAME_CHARS.test(name)
  );
}

/** Lower-case, with the dot; "" for none (or a name like ".wav"). */
export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot).toLowerCase() : "";
}

export type UploadTypeCheck =
  | { ok: true; contentType: string }
  | { ok: false; error: string };

/**
 * Checks an upload's filename and declared type against `allowlist`, and
 * gives the type to send the API. The extension must be in the allowlist;
 * a declared type, if any, must be one the allowlist accepts for that
 * extension (compared without parameters, case-insensitively). An empty or
 * absent declared type, or application/octet-stream (which claims nothing),
 * leaves the extension to decide.
 */
export function checkUploadType(
  filename: string,
  declared: string | null,
  allowlist: UploadTypeAllowlist
): UploadTypeCheck {
  const allowed = Object.keys(allowlist)
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
  const extension = extensionOf(filename);
  const types = Object.hasOwn(allowlist, extension)
    ? allowlist[extension]
    : undefined;
  if (!types) {
    return { ok: false, error: `Unsupported file type. Allowed: ${allowed}` };
  }

  const essence = (declared ?? "").split(";")[0].trim().toLowerCase();
  if (essence === "" || essence === UPLOAD_BODY_CONTENT_TYPE) {
    return { ok: true, contentType: types[0] };
  }
  if (!types.includes(essence)) {
    return {
      ok: false,
      error: `The file's type does not match its extension. Allowed: ${allowed}`,
    };
  }
  return { ok: true, contentType: essence };
}
