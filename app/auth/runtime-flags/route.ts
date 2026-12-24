import { type NextRequest, NextResponse } from "next/server";
import { backendUrl } from "@/lib/auth/app-token";
import { bearerForSession, SESSION_COOKIE } from "@/lib/auth/session";
import { parseRuntimeFlags } from "@/lib/flags/runtime-flags";

export const dynamic = "force-dynamic";

const TIMEOUT_MS = 2_000;

/**
 * The runtime feature flags for `proxy.ts` (DIAAT-392): `GET /api/flags` with the
 * session's BenchNotes token, which the proxy does not have. It gives back only
 * what the API's own `/api/flags` gives any signed-in user, so it adds nothing
 * a browser could not already read; without a session it answers 401. If the API
 * refuses this session's token (401, 403: deactivated, no longer allowed) that
 * refusal is passed on as it is, because it is about this session and the proxy
 * must not keep it for everyone; any other failure is a 502 (the proxy then keeps
 * the deploy-time value, briefly).
 */
export async function GET(request: NextRequest) {
  const noStore = { "Cache-Control": "no-store" };
  const token = await bearerForSession(
    request.cookies.get(SESSION_COOKIE)?.value
  );
  if (!token) {
    return NextResponse.json(
      { detail: { code: "unauthenticated", message: "Not signed in" } },
      { status: 401, headers: noStore }
    );
  }
  try {
    const response = await fetch(`${backendUrl()}/api/flags`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      return NextResponse.json(
        {
          detail: {
            code: "session_refused",
            message: "The API refused this session.",
          },
        },
        { status: response.status, headers: noStore }
      );
    }
    const flags = response.ok ? parseRuntimeFlags(await response.json()) : null;
    if (!flags) throw new Error(`flags answered ${response.status}`);
    // DIAAT-547: `named` is for the browser's own read; the proxy needs the typed fields
    // only, so the answer is the one it has always been.
    const { named: _named, ...typed } = flags;
    return NextResponse.json(typed, { headers: noStore });
  } catch {
    return NextResponse.json(
      { detail: { code: "flags_unavailable", message: "Flags could not be read" } },
      { status: 502, headers: noStore }
    );
  }
}
