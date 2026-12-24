// DIAAT-561, D8: the web side's contract for the audited transcript export.
//
// The file is made by the API (`GET /api/v1/hearings/{id}/transcript-export`, backend-7). Nothing
// here makes a file or adds an endpoint: it is the shapes, the words and the file-name rule that
// the route handler (app/api/hearings/[hearingId]/export/route.ts), the browser client
// (lib/recording/transcript-export-api.ts) and the screens share, so they cannot disagree.
//
// Word only for the judge (SD-13). The API can also write plain text (`format=txt`); the web does
// not offer it, so the contract has no format choice.

/** The API's own default for "every day" in `day`. */
export const EXPORT_ALL_DAYS = "all";

/** What the web asks for: every day (`all`, or left out), or one day by its job id. */
export interface TranscriptExportOptions {
  day?: string;
  signal?: AbortSignal;
}

/** The file the API sent: its bytes and the name it gave them. */
export interface TranscriptExportFile {
  blob: Blob;
  fileName: string;
}

/**
 * The refusals the API makes for an export and the route passes on (the `code` of the route's error
 * body). A 404 has no code on purpose: a flag that is off, a hearing that is not the caller's and a
 * day that is not there all read as "not found", so nothing leaks.
 */
export type TranscriptExportCode =
  | "no_transcript"
  | "export_too_large"
  | "export_timeout";

// Plain words the screens show. `TODO(copy)`: the product owner confirms the wording (D8 is
// provisional); none of it is legal text.
export const EXPORT_NO_TRANSCRIPT =
  "This hearing has no transcript to export yet.";
export const EXPORT_TOO_LARGE =
  "This transcript is too large to export in one go. Export one day at a time.";
export const EXPORT_TIMEOUT =
  "The transcript could not be exported in time. Try again, or export one day at a time.";
export const EXPORT_NOT_FOUND = "Hearing not found";
export const EXPORT_FAILED = "The transcript could not be exported. Try again.";

/** Used when the API sends no `Content-Disposition` (it always does today). */
export const FALLBACK_EXPORT_FILE_NAME = "Hearing transcript.docx";

/**
 * The words for an export that failed, by what the API answered. 404 and 403 are one answer (the
 * API never says which). Anything else, a 5xx included, is the plain failure.
 */
export function exportFailureMessage(status: number, code?: string): string {
  if (status === 404 || status === 403) return EXPORT_NOT_FOUND;
  if (status === 409 && code === "no_transcript") return EXPORT_NO_TRANSCRIPT;
  if (status === 413 && code === "export_too_large") return EXPORT_TOO_LARGE;
  if (status === 503 && code === "export_timeout") return EXPORT_TIMEOUT;
  return EXPORT_FAILED;
}

/** A name that is only a file name: no folder, no control characters, never empty. */
function plainFileName(name: string): string {
  const cleaned = name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is removed
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/]+/g, "-")
    .trim()
    .replace(/^\.+/, "")
    .trim();
  return cleaned === "" ? FALLBACK_EXPORT_FILE_NAME : cleaned;
}

/**
 * The file name in a `Content-Disposition` header: `filename*` (RFC 5987, percent-encoded UTF-8)
 * when there is one, else `filename`, else the fallback. The API sends both (an ASCII fallback and
 * the full name), and the full name is the one that reads as the case reference.
 */
export function fileNameFromDisposition(header: string | null): string {
  if (!header) return FALLBACK_EXPORT_FILE_NAME;
  const extended = /filename\*\s*=\s*(?:utf-8|UTF-8)'[^']*'([^;]+)/i.exec(
    header
  );
  if (extended?.[1]) {
    try {
      return plainFileName(decodeURIComponent(extended[1].trim()));
    } catch {
      // A bad escape: use the plain filename below.
    }
  }
  const quoted = /filename\s*=\s*"((?:[^"\\]|\\.)*)"/i.exec(header);
  if (quoted?.[1] !== undefined) {
    return plainFileName(quoted[1].replace(/\\(.)/g, "$1"));
  }
  const bare = /filename\s*=\s*([^;]+)/i.exec(header);
  return bare?.[1] ? plainFileName(bare[1].trim()) : FALLBACK_EXPORT_FILE_NAME;
}
