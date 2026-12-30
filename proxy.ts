import { type NextRequest, NextResponse } from "next/server";
import { isPreviewSignInEnabled } from "@/lib/auth/preview-mode";
import {
  isDictationEnabledAtRuntime,
  isHearingsRedesignOnAtRuntime,
} from "@/lib/flags/proxy-flags";
import {
  DECISIONS_HREF,
  DICTATION_BASE_PATH,
  DICTATION_UPLOAD_PATH,
  isPathActive,
  WORKSPACE_CURRENT_PATH,
} from "@/lib/navigation";
import { isPublicContentPage } from "@/lib/public-pages";
import { redirectFor } from "@/lib/routes/redirects";

/**
 * Next.js 16 proxy — runs on every non-static request except the recording
 * upload (see the matcher below; always on the Node.js runtime in Next 16, so
 * process.env is read per request).
 *
 * Responsibilities:
 *  1. Generate a per-response CSP nonce and forward it to Server Components via
 *     the x-nonce request header (used for the next-themes inline script).
 *  2. Send anyone without a session to the login (/auth/login), except for
 *     the pages that open before sign-in (lib/public-pages.ts, D26): those
 *     pass, and when login is on and there is no session they are marked
 *     `x-signed-out: 1` so the root layout renders no provider that calls the
 *     API (the shared client sends any 401 to sign-in).
 *  3. Send a retired address to its replacement with a 307 (lib/routes/redirects.ts,
 *     DIAAT-553): only the rows with no flag. A 307, not a 301 or 308: browsers
 *     cache those, which would defeat a rollback. Switching to 308 after cutover
 *     is a person's call. After the login gate, so a signed-out visitor signs in
 *     and `returnTo` brings them back to the old address, which then redirects.
 *  4. Send Dictation pages home when the feature is switched off (DIAAT-366):
 *     by the runtime flag (`GET /api/flags`, DIAAT-392), else the deploy-time
 *     NEXT_PUBLIC_DICTATION_ENABLED when the flag cannot be read.
 *
 * The session cookie's presence is only a routing hint. What protects data is
 * the API: every backend call carries the session's bearer token (Caddy's
 * forward_auth, or the recording route handlers), and the API verifies it.
 */
// Kept in step with lib/auth/session.ts. Duplicated rather than imported:
// that module is server-only and pulls in Redis and the OIDC client.
const SESSION_COOKIE = "transcribe_session";

// Request header from this proxy to the root layout (app/layout.tsx): "1" on a
// page open before sign-in when the visitor has no session.
const SIGNED_OUT_HEADER = "x-signed-out";

// Paths reachable without a session. Mirrors what courtstranscribe excluded
// from Easy Auth (static assets, health), plus the login routes themselves.
// /cognitiveservices, /speech and /stt are handled by Caddy before Next.js.
const PUBLIC_PATHS = new Set([
  "/health",
  "/manifest.json",
  "/favicon.ico",
  "/service-worker.js",
  "/register-sw.js",
  "/env-config.js",
]);
const PUBLIC_ASSET = /\.(png|jpe?g|gif|svg|webp|ico|woff2?|txt)$/i;

export function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith("/auth/") ||
    PUBLIC_ASSET.test(pathname)
  );
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── 1. CSP nonce (production only) ────────────────────────────────────────
  // In development, Next.js/Turbopack use eval() and unnonce'd inline scripts
  // for HMR and React DevTools. Enforcing CSP in dev breaks those tools, so
  // we only apply the header in production where React never uses eval().
  const isDevelopment = process.env.NODE_ENV === "development";
  const nonce = btoa(crypto.randomUUID());

  // Include the backend API origin so fetch() calls aren't blocked by CSP.
  //
  // This MUST NOT use process.env.NEXT_PUBLIC_API_URL. Next inlines
  // NEXT_PUBLIC_* at build time, and CNP builds one image for every
  // environment, so that value is frozen to whatever the build machine had —
  // in practice the "http://localhost:8000" fallback below. Emitting that into
  // a deployed CSP is at best noise and at worst a trap: the header would look
  // like it permits the API while actually permitting nothing useful, and any
  // genuinely cross-origin API URL set at runtime would be blocked with only a
  // console error to show for it.
  //
  // Deployed environments are same-origin by design: the Helm chart points
  // NEXT_PUBLIC_API_URL at this app's own ingress host and Caddy proxies
  // /api/* onward to the backend, so 'self' already covers every call. Only
  // local development talks to a separate origin, and CSP is not applied there
  // (see the isDevelopment guard below).
  const apiUrl = isDevelopment
    ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
    : "";

  const csp = [
    `script-src 'nonce-${nonce}' 'self'`,
    // script-src-elem must be set explicitly — otherwise the browser falls back to
    // script-src, which lacks blob:. The Azure Speech SDK loads its worker module
    // as a blob: URL <script>, so script-src-elem needs blob: while script-src
    // (which covers eval/inline) remains unchanged.
    `script-src-elem 'nonce-${nonce}' 'self' blob:`,
    // The Azure Speech SDK creates workers from both blob: and data: URLs:
    // - blob: for the audio-processing worker
    // - data: for an inline timer/keepalive scheduler worker
    // Without the data: worker the SDK's keepalive stops firing after the first
    // silence period, silently killing the transcription session.
    `worker-src blob: data: 'self'`,
    // OBS-3: no third-party analytics (Google Tag Manager and PostHog removed).
    `img-src 'self'`,
    `connect-src ${["'self'", apiUrl, ...translationSocketSources()].filter(Boolean).join(" ")}`,
    // Only Google Tag Manager's frame was ever allowed; with it gone, none are.
    `frame-src 'none'`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `frame-ancestors 'self'`,
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  // Set only below, by this proxy: never trust one a client sent.
  requestHeaders.delete(SIGNED_OUT_HEADER);

  // ── 2. Login gate ─────────────────────────────────────────────────────────
  //
  // On App Service, Easy Auth sat in front of the whole app and required a
  // login for everything except a short list of excluded paths; this file only
  // gated /admin and /recording on top. On CNP there is no Easy Auth, so this
  // is now the only gate and it covers every page, matching what production
  // users experience today. AUTH_ENABLED is false for local development and
  // preview environments; a preview (PREVIEW_USER_SIGN_IN) signs the API's
  // preview user in instead of sending anyone to Entra.
  const loginOn = process.env.AUTH_ENABLED === "true";
  const loginGateOn = loginOn || isPreviewSignInEnabled();
  const publicContentPage = isPublicContentPage(pathname);
  if (
    loginGateOn &&
    publicContentPage &&
    !request.cookies.get(SESSION_COOKIE)
  ) {
    // With login off (local development) this is never set: the persona flow
    // needs the signed-in layout.
    requestHeaders.set(SIGNED_OUT_HEADER, "1");
  }
  if (loginGateOn && !isPublicPath(pathname) && !publicContentPage) {
    if (!request.cookies.get(SESSION_COOKIE)) {
      // Fetches from the recording area to its own /api/* route handlers get
      // a 401 they can act on, not an HTML redirect.
      if (pathname.startsWith("/api/")) {
        return new NextResponse(null, { status: 401 });
      }
      const loginUrl = new URL(
        loginOn ? "/auth/login" : "/auth/preview-login",
        publicOrigin(request)
      );
      loginUrl.searchParams.set(
        "returnTo",
        `${request.nextUrl.pathname}${request.nextUrl.search}`
      );
      return NextResponse.redirect(loginUrl);
    }
  }

  // ── 3. Retired addresses (static rows of the legacy route registry) ───────
  // Before the dictation check, so a retired address (/speech-demo) goes to its
  // replacement whatever the flag says. Rows that depend on a flag are redirected by their pages.
  const legacy = redirectFor(pathname, request.nextUrl.search);
  if (legacy) {
    return NextResponse.redirect(
      new URL(legacy.location, publicOrigin(request)),
      307
    );
  }

  // ── 4. Dictation feature flag ─────────────────────────────────────────────
  // The flag is read only for the pages it guards. When it cannot be read the
  // deploy-time value decides (lib/flags/proxy-flags.ts). With the redesign's Hearings list on,
  // /decisions is let through: its page sends an old bookmark on to that list.
  const cookies = request.headers.get("cookie");
  if (
    (isPathActive(pathname, DECISIONS_HREF) ||
      isPathActive(pathname, DICTATION_BASE_PATH) ||
      isPathActive(pathname, DICTATION_UPLOAD_PATH) ||
      // DIAAT-556: the workspace on the live dictation draft. Any other /hearing/... path is
      // left to the page: its tab rule hides Notes and Details, and Transcript needs no flag.
      isPathActive(pathname, WORKSPACE_CURRENT_PATH)) &&
    !(await isDictationEnabledAtRuntime(cookies)) &&
    !(
      isPathActive(pathname, DECISIONS_HREF) &&
      (await isHearingsRedesignOnAtRuntime(cookies))
    )
  ) {
    return NextResponse.redirect(new URL("/", publicOrigin(request)));
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  if (!isDevelopment) {
    response.headers.set("Content-Security-Policy", csp);
  }

  return response;
}

/**
 * The live translation WebSocket. Deployed it is this origin's /translation/ws, which 'self' covers in
 * CSP Level 3 browsers; the wss: form of APP_URL is listed too for browsers that do not match ws(s)
 * schemes against 'self'. NEXT_PUBLIC_TRANSLATION_WS_URL is a local service on its own port.
 */
function translationSocketSources(): string[] {
  const sources: string[] = [];
  for (const [value, toSocket] of [
    [process.env.APP_URL, true],
    [process.env.NEXT_PUBLIC_TRANSLATION_WS_URL, false],
  ] as const) {
    if (!value) continue;
    try {
      const url = new URL(value.trim());
      if (toSocket) url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      sources.push(url.origin);
    } catch {
      // Not a URL: nothing to allow.
    }
  }
  return sources;
}

/**
 * The origin to redirect on: the public one (APP_URL), as the auth routes do. Behind Caddy a request
 * can arrive on the internal 127.0.0.1:3001, and a redirect built from its URL would send the browser
 * there. Without APP_URL (local development) it is the request's own.
 */
function publicOrigin(request: NextRequest): string {
  return process.env.APP_URL?.trim() || request.url;
}

export const config = {
  matcher: [
    {
      // Run on all routes except Next.js static assets and the recording
      // upload. Next.js buffers the whole request body of any
      // request the proxy runs on, and passes at most
      // experimental.proxyClientMaxBodySize (10 MB) of it on; /api/upload
      // streams recordings of up to 1 GiB to the API instead (in step with the
      // API's _MAX_UPLOAD_BYTES), and checks the session itself
      // (app/api/upload/route.ts). /api/upload-audio is the
      // dictation upload: deployed, Caddy sends it straight to the API; in local
      // development the dev proxy (app/api/[...path]/route.ts) streams it, and
      // must not be buffered first either. Nor must /api/feedback, which can
      // carry a screen recording of up to 64 MiB (DIAAT-461): it too goes
      // straight to the API when deployed, and through the dev proxy locally.
      // /api/hearings/{id}/ask (DIAAT-531) reads no more than 4 KiB of a
      // question, which buffering would undo, and checks the session itself.
      source:
        "/((?!_next/static|_next/image|favicon.ico|api/(?:upload(?:-audio)?|feedback|hearings/[^/]+/ask)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
