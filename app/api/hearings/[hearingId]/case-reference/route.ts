import { type NextRequest, NextResponse } from "next/server";
import { BackendApiError, setCaseReference } from "@/lib/recording/api-client";
import { getBackendAuthContext } from "@/lib/recording/auth-utils";
import { checkCaseReference } from "@/lib/recording/case-reference";
import { identityRefusalResponse } from "@/lib/recording/identity-refusal";

interface RouteContext {
  params: Promise<{ hearingId: string }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_FOUND = { error: "Hearing not found" };
const NOT_CHANGED = "The case reference could not be changed. Try again.";

/**
 * Changes the case reference of a hearing (DIAAT-459). Body:
 * `{"caseReference": "..."}`. Nothing the API says about a refusal reaches the
 * browser, and the reference is never logged.
 */
export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { hearingId } = await params;
  if (!UUID.test(hearingId)) {
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }
  const body: unknown = await request.json().catch(() => null);
  const typed =
    body && typeof body === "object"
      ? (body as { caseReference?: unknown }).caseReference
      : undefined;
  const checked = checkCaseReference(typeof typed === "string" ? typed : "");
  if (!checked.ok) {
    return NextResponse.json({ error: checked.error }, { status: 400 });
  }
  const auth = await getBackendAuthContext(request);
  try {
    const hearing = await setCaseReference(
      hearingId,
      checked.caseReference,
      auth
    );
    return NextResponse.json({ hearing });
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    if (err instanceof BackendApiError) {
      if (err.status === 404) {
        return NextResponse.json(NOT_FOUND, { status: 404 });
      }
      if (err.status === 403 || err.status === 422) {
        return NextResponse.json(
          { error: NOT_CHANGED },
          { status: err.status === 403 ? 403 : 400 }
        );
      }
    }
    console.error(
      "Failed to change the case reference",
      err instanceof BackendApiError
        ? `${err.status} ${err.requestId ?? ""}`
        : err
    );
    return NextResponse.json({ error: NOT_CHANGED }, { status: 502 });
  }
}
