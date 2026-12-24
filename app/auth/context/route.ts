import { type NextRequest, NextResponse } from "next/server";
import { asContextResponse } from "@/lib/auth/app-token";
import {
  backendRefusal,
  callWithSessionToken,
  NO_STORE,
  requireSession,
  storeTokenAndReply,
  unauthenticated,
} from "@/lib/auth/route-support";

export const dynamic = "force-dynamic";

/**
 * Choose the jurisdiction and role to work as (DIAAT-390): the browser's way to
 * `PUT /api/me/context`. The API answers with a new BenchNotes token, which
 * goes into the server-side session; the browser gets only the `me` object.
 * Caddy refuses the API route itself, so the token cannot reach the browser.
 *
 * Body: `{ "jurisdiction": "ET" | null, "role": "..." }`. With the union of roles (DIAAT-555,
 * D1) a jurisdiction is chosen alone: the browser sends `{ "jurisdiction": "ET", "union_roles":
 * true }` and this route forwards `{ "jurisdiction": "ET" }` to the API, which ignores a role
 * for a jurisdiction and picks the primary one (BD-11-5). `union_roles: true` is how the browser
 * says it meant to leave the role out (it has read the flag); without it a body with no role is
 * still the 400 below, so a client that forgot the role is told. For `null` the role is always
 * required (the API's `role_required`). The API holds the flag: with it off a role-less request
 * is its 422 (BD-11-4).
 */
export async function POST(request: NextRequest) {
  const held = await requireSession(request);
  if (!held) return unauthenticated();

  // JSON `null` (or a number, string or array) parses fine but is not a body: treat it
  // as an empty one, so it is the 400 below and not a 500.
  let body: { jurisdiction?: unknown; role?: unknown; union_roles?: unknown } =
    {};
  try {
    const parsed: unknown = await request.json();
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed;
    }
  } catch {
    // No body, or not JSON: the same 400.
  }
  const { jurisdiction, role, union_roles: union } = body;
  const roleGiven = typeof role === "string" && role !== "";
  // A role may be left out only beside a named jurisdiction, and only when the browser says it
  // is working as the union of roles.
  const roleOptional =
    union === true && typeof jurisdiction === "string" && jurisdiction !== "";
  if (
    !(jurisdiction === null || typeof jurisdiction === "string") ||
    (role !== undefined && typeof role !== "string") ||
    !(roleGiven || (roleOptional && role === undefined))
  ) {
    return NextResponse.json(
      {
        detail: {
          code: "invalid_context",
          message: "Send a jurisdiction (or null) and, for null, a role.",
        },
      },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const response = asContextResponse(
      await callWithSessionToken(held, "/api/me/context", {
        method: "PUT",
        // With the union a role that was sent is not forwarded: the web has no role to choose.
        body:
          union === true && typeof jurisdiction === "string"
            ? { jurisdiction }
            : { jurisdiction, role },
      })
    );
    return await storeTokenAndReply(held.sessionId, held.session, response);
  } catch (error) {
    return backendRefusal(error);
  }
}
