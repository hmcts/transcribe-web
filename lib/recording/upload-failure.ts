// DIAAT-460: what a judge is told when a recording cannot be added, whichever
// step it failed at: the page's own checks before sending
// (lib/recording/upload-checks.ts), /api/upload's answer, or no answer at all.
// Never a status code, an extension list or a library's text. The words are
// drafts for the content designer.

import { refusalCodeIn } from "@/lib/access/refusals";
import {
  SUBMIT_UNCONFIRMED_ERROR,
  TOO_LARGE_ERROR,
  UPLOAD_FAILED_ERROR,
} from "@/lib/recording/upload-contract";

export type UploadFailureKind =
  // Refused by the page before sending.
  | "not_audio"
  | "archive"
  | "several_files"
  | "too_large"
  | "too_long"
  | "empty"
  | "unreadable"
  | "unusable_name"
  // Answered by /api/upload.
  | "refused"
  | "signed_out"
  | "too_many"
  | "unavailable"
  // An answer that is not /api/upload's (an error page from the edge), or none.
  | "no_answer";

export interface UploadFailure {
  kind: UploadFailureKind;
  title: string;
  /** What happened, then what to do next. */
  message: string;
  /** Whether trying again with the same file may work. */
  retry: boolean;
  /** Whether support needs the upload reference to find the attempt. */
  showReference: boolean;
}

const CANNOT_UPLOAD = "This file can't be uploaded";
const NOT_ADDED = "The recording has not been added";

function refusedBeforeSending(
  kind: UploadFailureKind,
  message: string
): UploadFailure {
  return {
    kind,
    title: CANNOT_UPLOAD,
    message,
    retry: false,
    showReference: false,
  };
}

export const NOT_AUDIO = refusedBeforeSending(
  "not_audio",
  "This file type isn't supported. Upload the recording as an MP3, M4A, WAV, MP4, OGG or FLAC file."
);

export const ARCHIVE = refusedBeforeSending(
  "archive",
  "This is a ZIP or other compressed file. Open it on your computer and upload the recording inside it. If it holds more than one recording, upload each one."
);

export const SEVERAL_FILES = refusedBeforeSending(
  "several_files",
  "Upload one recording at a time."
);

export const EMPTY = refusedBeforeSending(
  "empty",
  "This file is empty. Check it is the recording, then choose it again."
);

export const UNUSABLE_NAME = refusedBeforeSending(
  "unusable_name",
  "This file's name can't be used. Give the file a shorter name without slashes, then choose it again."
);

export const UNREADABLE = refusedBeforeSending(
  "unreadable",
  "This file can't be read. It may have been moved or changed since you chose it. Choose it again."
);

export const UNREADABLE_AFTER_NO_ANSWER: UploadFailure = {
  ...UNREADABLE,
  message:
    "This file can't be read. It may have been moved or changed since you chose it. Look in your recordings list before choosing it again.",
  showReference: true,
};

export function tooLarge(message: string): UploadFailure {
  return refusedBeforeSending("too_large", message);
}

export function tooLong(message: string): UploadFailure {
  return refusedBeforeSending("too_long", message);
}

export const SIGNED_OUT: UploadFailure = {
  kind: "signed_out",
  title: "You've been signed out",
  message: "Sign in again, then upload the recording.",
  retry: false,
  showReference: false,
};

export const TOO_MANY: UploadFailure = {
  kind: "too_many",
  title: NOT_ADDED,
  message:
    "You've uploaded a lot of recordings in the last hour. Wait a while, then try again.",
  retry: false,
  showReference: false,
};

export const UNAVAILABLE: UploadFailure = {
  kind: "unavailable",
  title: NOT_ADDED,
  message:
    "BenchNotes couldn't add this recording just now. Try again in a few minutes.",
  retry: true,
  showReference: true,
};

export const NO_ANSWER: UploadFailure = {
  kind: "no_answer",
  title: "We couldn't finish uploading this recording",
  message:
    "Checking whether your recording arrived. This can take up to 3 minutes.",
  retry: false,
  showReference: true,
};

function refused(error: string): UploadFailure {
  return {
    kind: "refused",
    title: NOT_ADDED,
    message: error,
    retry: false,
    showReference: false,
  };
}

/**
 * The failure /api/upload's answer means, or null for a refusal about who the
 * user is (another tab switched, the account was deactivated), which the
 * access notice shows instead (lib/access/refusals.ts). Only an answer with
 * the route's `{error}` is the route's: anything else came from on the way
 * (the edge's own error page), and whether the recording arrived is unknown.
 */
export function failureFromResponse(
  status: number,
  body: unknown
): UploadFailure | null {
  if (refusalCodeIn(body) !== undefined) return null;
  const error =
    body !== null && typeof body === "object" && "error" in body
      ? body.error
      : undefined;
  if (typeof error !== "string" || error.trim() === "") return NO_ANSWER;
  if (error === SUBMIT_UNCONFIRMED_ERROR) return NO_ANSWER;
  switch (status) {
    case 401:
      return SIGNED_OUT;
    case 429:
      return TOO_MANY;
    // The route's own words about the file (its size, its length, whether it
    // could be read) or about the hearing it was to be added to.
    case 400:
    case 403:
    case 404:
    case 413:
    case 422:
      return error === UPLOAD_FAILED_ERROR || error === TOO_LARGE_ERROR
        ? UNAVAILABLE
        : refused(error);
    default:
      return UNAVAILABLE;
  }
}

/** The first 8 characters, in two groups ("3F2A 9C1B"): enough for support to find it by. */
export function shortReference(reference: string): string {
  const characters = reference.replaceAll("-", "").slice(0, 8).toUpperCase();
  return `${characters.slice(0, 4)} ${characters.slice(4)}`;
}

/** The short reference as a screen reader should read it: a character at a time. */
export function spokenReference(reference: string): string {
  return shortReference(reference).replace(" ", "").split("").join(" ");
}
