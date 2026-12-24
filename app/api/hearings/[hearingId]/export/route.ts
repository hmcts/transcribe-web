import { type NextRequest, NextResponse } from "next/server";
import {
  type BackendApiError,
  getHearingTranscriptExport,
} from "@/lib/recording/api-client";
import { getBackendAuthContext } from "@/lib/recording/auth-utils";
import { identityRefusalResponse } from "@/lib/recording/identity-refusal";
import { isJobId } from "@/lib/recording/job-id";
import {
  EXPORT_ALL_DAYS,
  EXPORT_FAILED,
  EXPORT_NOT_FOUND,
  exportFailureMessage,
} from "@/lib/recording/transcript-export";

interface RouteContext {
  params: Promise<{ hearingId: string }>;
}

function notFound() {
  return NextResponse.json({ error: EXPORT_NOT_FOUND }, { status: 404 });
}

/**
 * The hearing's transcript as a Word file (DIAAT-561, D8). The API makes the file and writes the one
 * audit row (`transcript.export`); this route only carries it: the body is sent on as it arrives, with
 * the API's `Content-Type` and `Content-Disposition`, and nothing is kept or cached here. `?day=` is a
 * job id of the hearing, or `all` / left out for every day. A flag that is off, a hearing that is not
 * the caller's and an unknown day are all a plain 404, as the API gives them.
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { hearingId } = await params;
  const day = request.nextUrl.searchParams.get("day");
  // Checked before the API is called: a value that is not an id would only be an audited failure there.
  if (!isJobId(hearingId)) return notFound();
  if (day !== null && day !== EXPORT_ALL_DAYS && !isJobId(day)) {
    return notFound();
  }
  const auth = await getBackendAuthContext(request);
  try {
    const backendResponse = await getHearingTranscriptExport(
      hearingId,
      day === null || day === EXPORT_ALL_DAYS ? {} : { day },
      auth
    );
    const headers: Record<string, string> = {
      "Content-Type":
        backendResponse.headers.get("Content-Type") ??
        "application/octet-stream",
      // A judge's transcript is not cached by the browser or a proxy.
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    };
    for (const name of ["Content-Disposition", "Content-Length"]) {
      const value = backendResponse.headers.get(name);
      if (value) headers[name] = value;
    }
    return new NextResponse(backendResponse.body, { status: 200, headers });
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    if (isBackendError(err)) {
      const { status, code, requestId } = err;
      const reference = requestId ? { request_id: requestId } : {};
      const error = exportFailureMessage(status, code);
      if (error === EXPORT_NOT_FOUND) {
        return NextResponse.json({ error }, { status: 404 });
      }
      if (error !== EXPORT_FAILED) {
        // The API's own refusals for a transcript that cannot be exported (409, 413, 503): the status
        // and the code reach the screen, which says what to do.
        return NextResponse.json({ error, code, ...reference }, { status });
      }
      console.error("Failed to export transcript", status, requestId ?? "");
      return NextResponse.json(
        { error: EXPORT_FAILED, ...reference },
        { status: 502 }
      );
    }
    console.error("Failed to export transcript", err);
    return NextResponse.json({ error: EXPORT_FAILED }, { status: 502 });
  }
}

// By name, as identity-refusal.ts does: a test may replace the client module's class.
function isBackendError(err: unknown): err is BackendApiError {
  return err instanceof Error && err.name === "BackendApiError";
}
