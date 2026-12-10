import { type NextRequest, NextResponse } from "next/server";
import { listJobs } from "@/lib/recording/api-client";
import { getBackendAuthContext } from "@/lib/recording/auth-utils";
import { identityRefusalResponse } from "@/lib/recording/identity-refusal";
import { isUploadReference } from "@/lib/recording/upload-contract";

// ?upload_reference=<uuid> (DIAAT-460): only the job the upload with that
// reference made, which the recording page asks for when an upload's answer
// never reached it. An API from before DIAAT-460 ignores the filter and lists
// any job: only a job that carries the reference as its key is an answer.
export async function GET(request: NextRequest) {
  const uploadReference = request.nextUrl.searchParams.get("upload_reference");
  if (uploadReference !== null && !isUploadReference(uploadReference)) {
    return NextResponse.json(
      { error: "Invalid upload_reference" },
      { status: 400 }
    );
  }
  const auth = await getBackendAuthContext(request);
  try {
    const result = await listJobs(
      uploadReference === null
        ? undefined
        : { idempotencyKey: uploadReference, limit: 1 },
      auth
    );
    if (
      uploadReference !== null &&
      (result.total > 1 ||
        result.jobs.some((job) => job.idempotencyKey !== uploadReference))
    ) {
      console.error("The API ignored idempotency_key when listing jobs");
      return NextResponse.json(
        { error: "Failed to load transcription jobs" },
        { status: 502 }
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    console.error("Failed to list jobs", err);
    return NextResponse.json(
      { error: "Failed to load transcription jobs" },
      { status: 502 }
    );
  }
}
