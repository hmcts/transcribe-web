import { type NextRequest, NextResponse } from "next/server";
import { BackendApiError, setSegmentKind } from "@/lib/recording/api-client";
import { getBackendAuthContext } from "@/lib/recording/auth-utils";
import { identityRefusalResponse } from "@/lib/recording/identity-refusal";
import { isJobId } from "@/lib/recording/job-id";
import { isSegmentId } from "@/lib/recording/segment-id";

interface RouteContext {
  params: Promise<{ jobId: string; index: string }>;
}

const FAILED = "Failed to mark segment";

// DIAAT-458: says a section is speech or an automated announcement.
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { jobId, index } = await params;
  if (!isJobId(jobId)) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 422 });
  }
  if (!isSegmentId(index)) {
    return NextResponse.json({ error: "Invalid segment id" }, { status: 422 });
  }

  const body: unknown = await request.json().catch(() => null);
  const { kind, phraseIndex } =
    body && typeof body === "object"
      ? (body as { kind?: unknown; phraseIndex?: unknown })
      : {};
  if (kind !== "announcement" && kind !== "speech") {
    return NextResponse.json(
      { error: "kind must be announcement or speech" },
      { status: 422 }
    );
  }
  if (
    phraseIndex !== undefined &&
    (typeof phraseIndex !== "number" ||
      !Number.isInteger(phraseIndex) ||
      phraseIndex < 0)
  ) {
    return NextResponse.json(
      { error: "phraseIndex must be a whole number" },
      { status: 422 }
    );
  }

  const auth = await getBackendAuthContext(request);
  try {
    const job = await setSegmentKind(jobId, index, kind, phraseIndex, auth);
    return NextResponse.json({ job });
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    if (err instanceof BackendApiError) {
      // The status and the id the API logged it under: not its own text,
      // which names the API's path and quotes its answer.
      return NextResponse.json(
        {
          error: FAILED,
          ...(err.requestId ? { request_id: err.requestId } : {}),
        },
        { status: err.status }
      );
    }
    console.error(FAILED, err);
    return NextResponse.json({ error: FAILED }, { status: 502 });
  }
}
