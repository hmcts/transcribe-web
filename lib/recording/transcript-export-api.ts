import { refusalCodeIn } from "@/lib/access/refusals";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import {
  EXPORT_ALL_DAYS,
  EXPORT_FAILED,
  exportFailureMessage,
  fileNameFromDisposition,
  type TranscriptExportFile,
  type TranscriptExportOptions,
} from "@/lib/recording/transcript-export";

/**
 * A transcript export that did not give a file. `message` is written for the person to read (a
 * screen can show it as it is); `status` is the route's answer (0: no answer at all), `code` the
 * API's reason for a 409, 413 or 503 (`TranscriptExportCode`), and `requestId` the error reference
 * to quote to support, when the API gave one.
 */
export class TranscriptExportError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public requestId?: string
  ) {
    super(message);
    this.name = "TranscriptExportError";
  }
}

async function failureOf(response: Response): Promise<TranscriptExportError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // Not JSON: a proxy's error page, say.
  }
  const fields =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  // `{code}` from the route, or `{detail: {code}}` for an identity refusal it passes on as it came.
  const code = refusalCodeIn(body);
  const requestId =
    typeof fields.request_id === "string" && fields.request_id !== ""
      ? fields.request_id
      : undefined;
  return new TranscriptExportError(
    exportFailureMessage(response.status, code),
    response.status,
    code,
    requestId
  );
}

/**
 * Asks for the hearing's transcript as a Word file (DIAAT-561, D8): every day, or one (`day` is a job
 * id of the hearing). The route names the tab's jurisdiction to the API, which writes the audit row
 * once the file has been sent; the file is held in memory only until the caller saves it. Throws
 * TranscriptExportError for every failure, with a message that is safe to show.
 */
export async function exportTranscript(
  hearingId: string,
  { day, signal }: TranscriptExportOptions = {}
): Promise<TranscriptExportFile> {
  const query =
    day === undefined || day === EXPORT_ALL_DAYS
      ? ""
      : `?${new URLSearchParams({ day })}`;
  let response: Response;
  try {
    response = await recordingFetch(
      apiPath(`/api/hearings/${encodeURIComponent(hearingId)}/export${query}`),
      { signal }
    );
  } catch (err) {
    // A cancelled export is the caller's own doing: it is not turned into a failure.
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new TranscriptExportError(EXPORT_FAILED, 0);
  }
  if (!response.ok) throw await failureOf(response);
  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    // The body stopped part way: nothing is saved.
    throw new TranscriptExportError(EXPORT_FAILED, response.status);
  }
  return {
    blob,
    fileName: fileNameFromDisposition(
      response.headers.get("Content-Disposition")
    ),
  };
}
