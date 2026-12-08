import { type NextRequest, NextResponse } from "next/server";
import { BackendApiError, deleteJob, getJob } from "@/lib/recording/api-client";
import { getBackendAuthContext } from "@/lib/recording/auth-utils";
import { identityRefusalResponse } from "@/lib/recording/identity-refusal";

interface RouteContext {
  params: Promise<{ jobId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { jobId } = await params;
  const auth = await getBackendAuthContext(request);
  try {
    const job = await getJob(jobId, auth);
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    return NextResponse.json({ job });
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    console.error("Failed to load job", err);
    return NextResponse.json(
      { error: "Failed to load transcription job" },
      { status: 502 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { jobId } = await params;
  const auth = await getBackendAuthContext(request);
  try {
    await deleteJob(jobId, auth);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    if (err instanceof BackendApiError && err.status === 404) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    // DIAAT-428: one day of a hearing with others, while multi_day_hearings is off.
    if (err instanceof BackendApiError && err.status === 403) {
      return NextResponse.json(
        { error: "This recording cannot be deleted at the moment." },
        { status: 403 }
      );
    }
    console.error("Failed to delete job", err);
    return NextResponse.json(
      { error: "Failed to delete transcription job" },
      { status: 502 }
    );
  }
}
