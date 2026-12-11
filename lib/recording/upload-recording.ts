import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import type { TranscriptionJob } from "@/lib/recording/types";
import {
  rawUploadHeaders,
  UPLOAD_HEADERS,
} from "@/lib/recording/upload-contract";
import {
  failureFromResponse,
  NO_ANSWER,
  type UploadFailure,
} from "@/lib/recording/upload-failure";

/**
 * DIAAT-428: the hearing to add the recording to (none: a new hearing) and
 * the date of the day it is a recording of (none: today, as the API says).
 * DIAAT-459: a new hearing's case reference (none: made from the file's name).
 * DIAAT-460: the upload's reference (isUploadReference), the same on every
 * try of one choice; and the recording's length, as the page read it when the
 * file was chosen (components/recording/audio-upload), if it could.
 */
export interface UploadHearing {
  hearingId?: string;
  hearingDate?: string;
  caseReference?: string;
  reference?: string;
  durationSeconds?: number;
}

/**
 * The upload failed. `failure` says what to tell the user (upload-failure.ts):
 * null for a refusal the access notice shows instead.
 */
export class RecordingUploadError extends Error {
  constructor(
    public failure: UploadFailure | null,
    // The status of the answer; none when there was no answer at all.
    public status?: number
  ) {
    super(failure?.message ?? "Your access has changed.");
    this.name = "RecordingUploadError";
  }
}

/**
 * Sends a recording to /api/upload and answers the job it became. Throws a
 * RecordingUploadError when the upload is refused or fails.
 */
export async function uploadRecording(
  file: File,
  {
    hearingId,
    hearingDate,
    caseReference,
    reference,
    durationSeconds,
  }: UploadHearing = {}
): Promise<TranscriptionJob> {
  const extra: Record<string, string> = {};
  if (durationSeconds !== undefined) {
    extra[UPLOAD_HEADERS.audioDuration] = String(durationSeconds);
  }
  if (hearingId !== undefined) extra[UPLOAD_HEADERS.hearingId] = hearingId;
  if (hearingDate !== undefined)
    extra[UPLOAD_HEADERS.hearingDate] = hearingDate;
  if (caseReference !== undefined)
    extra[UPLOAD_HEADERS.caseReference] = encodeURIComponent(caseReference);
  if (reference !== undefined) extra[UPLOAD_HEADERS.reference] = reference;
  // The file goes as the raw request body, as exactly
  // application/octet-stream, never multipart/form-data: the only
  // shape Front Door's WAF lets through to this path
  // (lib/recording/upload-contract.ts). The route handler builds the
  // multipart request to the API inside the cluster.
  let response: Response;
  try {
    response = await recordingFetch(apiPath("/api/upload"), {
      method: "POST",
      headers: rawUploadHeaders(file, extra),
      body: file,
    });
  } catch {
    throw new RecordingUploadError(NO_ANSWER);
  }
  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new RecordingUploadError(
      failureFromResponse(response.status, body),
      response.status
    );
  }
  // A success that is not the route's (a page from on the way) says nothing.
  if (!body?.job) throw new RecordingUploadError(NO_ANSWER, response.status);
  return body.job as TranscriptionJob;
}

/**
 * DIAAT-460: the job the upload with this reference made, or null if it made
 * none (yet). Throws if it could not be asked, or `signal` stopped it.
 */
export async function findUploadedJob(
  reference: string,
  signal?: AbortSignal
): Promise<TranscriptionJob | null> {
  const query = new URLSearchParams({ upload_reference: reference });
  const response = await recordingFetch(apiPath(`/api/jobs?${query}`), {
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    throw new Error(`Could not look for the upload: ${response.status}`);
  }
  const body: { jobs?: TranscriptionJob[] } = await response.json();
  return body.jobs?.[0] ?? null;
}
