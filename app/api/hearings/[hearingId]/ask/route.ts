import { type NextRequest, NextResponse } from "next/server";
import { askAboutHearing, BackendApiError } from "@/lib/recording/api-client";
import { getBackendAuthContext } from "@/lib/recording/auth-utils";
import { identityRefusalResponse } from "@/lib/recording/identity-refusal";

interface RouteContext {
  params: Promise<{ hearingId: string }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_QUESTION_CHARS = 500;
const MAX_BODY_BYTES = 4096;
const SWITCHED_OFF = "hearing_assistant_disabled";
const NOT_FOUND = { error: "Hearing not found" };
const NO_QUESTION = "Enter a question of 500 characters or fewer";
const NOT_ASKED = "Your question couldn't be asked. Try again.";
const CANT_ASK = "You can't ask about this hearing.";

/**
 * Asks about a hearing (DIAAT-531) and streams the API's answer through as it
 * comes: newline-delimited JSON, never cached. Body: `{"question": "..."}`,
 * sent as application/octet-stream: Front Door's WAF reads a JSON body and
 * blocks free text that looks like code. A browser that stops reading stops
 * the answer at the API. Nothing the API says about a refusal reaches the
 * browser, and the question is never logged.
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { hearingId } = await params;
  if (!UUID.test(hearingId)) {
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: NO_QUESTION }, { status: 413 });
  }
  const question = questionIn(await request.text().catch(() => ""));
  if (question === null) {
    return NextResponse.json({ error: NO_QUESTION }, { status: 400 });
  }
  const auth = await getBackendAuthContext(request);
  try {
    const answer = await askAboutHearing(
      hearingId,
      question,
      auth,
      request.signal
    );
    return new NextResponse(answer.body, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson",
        // no-transform: Next would otherwise gzip the stream and hold it back.
        "Cache-Control": "no-store, no-transform",
      },
    });
  } catch (err) {
    const refusal = identityRefusalResponse(err);
    if (refusal) return refusal;
    if (err instanceof BackendApiError) {
      if (err.status === 404) {
        return NextResponse.json(NOT_FOUND, { status: 404 });
      }
      if (err.status === 422) {
        return NextResponse.json({ error: NO_QUESTION }, { status: 400 });
      }
      if (err.status === 403 && err.code === SWITCHED_OFF) {
        return NextResponse.json(
          {
            error: "Ask about this hearing is switched off.",
            code: SWITCHED_OFF,
          },
          { status: 403 }
        );
      }
      if (err.status === 403) {
        return NextResponse.json({ error: CANT_ASK }, { status: 403 });
      }
      if (err.status === 429) {
        return NextResponse.json(
          { error: "You've asked a lot of questions. Try again later." },
          { status: 429 }
        );
      }
    }
    if (!request.signal.aborted) {
      console.error(
        "Failed to ask about a hearing",
        err instanceof BackendApiError
          ? `${err.status} ${err.requestId ?? ""}`
          : err
      );
    }
    return NextResponse.json({ error: NOT_ASKED }, { status: 502 });
  }
}

function questionIn(text: string): string | null {
  if (text.length > MAX_BODY_BYTES) return null;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const typed =
    body && typeof body === "object"
      ? (body as { question?: unknown }).question
      : undefined;
  if (typeof typed !== "string") return null;
  const question = typed.trim();
  return question !== "" && question.length <= MAX_QUESTION_CHARS
    ? question
    : null;
}
