import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublicPath, proxy } from "@/proxy";

/**
 * The login gate in proxy.ts. On CNP there is no App Service Easy Auth in
 * front of the app, so this is the only gate, and it covers every page — as
 * Easy Auth did in production, whose excluded_paths were only static assets,
 * the Speech proxy paths and /health. (/help was never public there either.)
 *
 * The exception is D26: privacy, cookies and the accessibility statement open
 * before sign-in (lib/public-pages.ts). /help is still gated.
 */
function request(
  path: string,
  opts?: { session?: boolean; cookie?: [string, string] }
) {
  const req = new NextRequest(`https://transcribe.example${path}`);
  if (opts?.session) req.cookies.set("transcribe_session", "opaque-id");
  if (opts?.cookie) req.cookies.set(...opts.cookie);
  return req;
}

describe("proxy login gate", () => {
  afterEach(() => vi.unstubAllEnvs());

  describe("when login is enabled (AUTH_ENABLED=true)", () => {
    it("sends a page request without a session to /auth/login, keeping where it was going", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const res = await proxy(request("/recording/jobs/abc?tab=2"));
      const location = new URL(res.headers.get("location") ?? "");
      expect(location.pathname).toBe("/auth/login");
      expect(location.searchParams.get("returnTo")).toBe(
        "/recording/jobs/abc?tab=2"
      );
    });

    it("lets a request with a session through", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      expect(
        (await proxy(request("/recording", { session: true }))).headers.get(
          "location"
        )
      ).toBeNull();
    });

    it("gates every page, including the dictation home and information pages", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      for (const path of [
        "/",
        "/record",
        "/hearing/current/notes", // DIAAT-556
        "/hearing/6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f/transcript",
        "/admin",
        "/help",
        "/account",
        "/your-details",
      ]) {
        expect(
          (await proxy(request(path))).headers.get("location"),
          path
        ).toContain("/auth/login");
      }
    });

    describe("pages open before sign-in (D26)", () => {
      /** What the layout will see: the headers the proxy forwards on the request. */
      const forwarded = (res: Response, name: string) =>
        res.headers.get(`x-middleware-request-${name}`);

      it.each([
        "/privacy",
        "/cookies",
        "/accessibility",
        "/signed-out",
        "/privacy/",
        "/cookies/extra",
      ])("lets %s through with no session and marks it signed out", async (path) => {
        vi.stubEnv("AUTH_ENABLED", "true");
        const res = await proxy(request(path));
        expect(res.headers.get("location"), path).toBeNull();
        expect(forwarded(res, "x-signed-out"), path).toBe("1");
      });

      it("lets a public page through with a session, without the signed-out mark", async () => {
        vi.stubEnv("AUTH_ENABLED", "true");
        const res = await proxy(request("/privacy", { session: true }));
        expect(res.headers.get("location")).toBeNull();
        expect(forwarded(res, "x-signed-out")).toBeNull();
      });

      it("marks a preview with no session signed out too", async () => {
        vi.stubEnv("AUTH_ENABLED", "false");
        vi.stubEnv("PREVIEW_USER_SIGN_IN", "true");
        const res = await proxy(request("/cookies"));
        expect(res.headers.get("location")).toBeNull();
        expect(forwarded(res, "x-signed-out")).toBe("1");
      });

      it("keeps the content security policy and the nonce on a public page", async () => {
        vi.stubEnv("AUTH_ENABLED", "true");
        vi.stubEnv("NODE_ENV", "production");
        const res = await proxy(request("/privacy"));
        expect(res.headers.get("content-security-policy")).toContain(
          "script-src 'nonce-"
        );
        expect(forwarded(res, "x-nonce")).toBeTruthy();
      });

      it.each([
        "/cookiesx",
        "/privacy-notice",
        "/privacy/../admin",
        "/help",
        "/account",
      ])("does not open %s", async (path) => {
        vi.stubEnv("AUTH_ENABLED", "true");
        const res = await proxy(request(path));
        expect(res.headers.get("location"), path).toContain("/auth/login");
        expect(forwarded(res, "x-signed-out"), path).toBeNull();
      });

      it("never lets a client send the signed-out mark on a page that is gated", async () => {
        vi.stubEnv("AUTH_ENABLED", "true");
        const req = request("/recording", { session: true });
        req.headers.set("x-signed-out", "1");
        const res = await proxy(req);
        expect(forwarded(res, "x-signed-out")).toBeNull();
      });

      it("keeps returnTo when a gated page is opened signed out", async () => {
        vi.stubEnv("AUTH_ENABLED", "true");
        const res = await proxy(request("/help?topic=privacy"));
        const location = new URL(res.headers.get("location") ?? "");
        expect(location.searchParams.get("returnTo")).toBe(
          "/help?topic=privacy"
        );
      });
    });

    it("answers the recording area's own /api/* routes with 401, not a redirect", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const res = await proxy(request("/api/jobs"));
      expect(res.status).toBe(401);
      expect(res.headers.get("location")).toBeNull();
    });

    it("does not accept an old Easy Auth cookie as a session", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      const res = await proxy(
        request("/recording", { cookie: ["AppServiceAuthSession", "x"] })
      );
      expect(res.headers.get("location")).toContain("/auth/login");
    });

    it("leaves the login routes, health and static assets open", async () => {
      vi.stubEnv("AUTH_ENABLED", "true");
      for (const path of [
        "/auth/login",
        "/auth/callback",
        "/auth/logout",
        "/health",
        "/manifest.json",
        "/favicon.ico",
        "/env-config.js",
        "/images/crest.png",
      ]) {
        expect(
          (await proxy(request(path))).headers.get("location"),
          path
        ).toBeNull();
      }
    });
  });

  describe("when login is disabled (local development, preview)", () => {
    it("gates nothing", async () => {
      vi.stubEnv("AUTH_ENABLED", "false");
      for (const path of ["/", "/recording/jobs/abc", "/admin"]) {
        expect(
          (await proxy(request(path))).headers.get("location"),
          path
        ).toBeNull();
      }
    });

    it("never marks a request signed out, so the persona flow is unchanged", async () => {
      vi.stubEnv("AUTH_ENABLED", "false");
      vi.stubEnv("PREVIEW_USER_SIGN_IN", "");
      for (const path of ["/privacy", "/cookies", "/accessibility", "/"]) {
        const res = await proxy(request(path));
        expect(
          res.headers.get("x-middleware-request-x-signed-out"),
          path
        ).toBeNull();
      }
    });
  });

  describe("isPublicPath", () => {
    it("does not treat a page that merely contains 'auth' as public", () => {
      expect(isPublicPath("/author")).toBe(false);
      expect(isPublicPath("/admin/auth-settings")).toBe(false);
    });
  });
});

describe("the proxy matcher", () => {
  it("skips the routes that stream large bodies, which must not be buffered by Next.js", async () => {
    const { config } = await import("@/proxy");
    const [{ source }] = config.matcher as { source: string }[];
    const runsOn = (path: string) => new RegExp(`^${source}$`).test(path);

    expect(runsOn("/api/upload")).toBe(false);
    expect(runsOn("/api/upload-audio")).toBe(false);
    expect(runsOn("/api/feedback")).toBe(false);
    // Anything else, including a path that only starts like them, still goes through the proxy.
    expect(runsOn("/api/upload-audio/extra")).toBe(true);
    expect(runsOn("/api/uploads")).toBe(true);
    expect(runsOn("/api/feedback/extra")).toBe(true);
    expect(runsOn("/api/feedbacks")).toBe(true);
    expect(runsOn("/api/jobs")).toBe(true);
    expect(runsOn("/api/hearings")).toBe(true);
    expect(runsOn("/api/hearings/h-1")).toBe(true);
    expect(runsOn("/admin")).toBe(true);
  });

  it("skips Ask's route, which reads no more than 4 KiB of a question and checks the session itself", async () => {
    const { config } = await import("@/proxy");
    const [{ source }] = config.matcher as { source: string }[];
    const runsOn = (path: string) => new RegExp(`^${source}$`).test(path);

    expect(
      runsOn("/api/hearings/11111111-1111-4111-8111-111111111111/ask")
    ).toBe(false);
    expect(
      runsOn("/api/hearings/11111111-1111-4111-8111-111111111111/ask/extra")
    ).toBe(true);
    expect(
      runsOn("/api/hearings/11111111-1111-4111-8111-111111111111/asks")
    ).toBe(true);
    expect(runsOn("/api/hearings/a/b/ask")).toBe(true);
    expect(runsOn("/hearings/11111111-1111-4111-8111-111111111111/ask")).toBe(
      true
    );
  });
});

describe("the proxy redirects on the public origin", () => {
  afterEach(() => vi.unstubAllEnvs());

  // Behind Caddy the request arrives on the internal 127.0.0.1:3001; the browser must not be sent there.
  const internal = (path: string) =>
    new NextRequest(`http://127.0.0.1:3001${path}`);

  it.each([
    ["login on", { AUTH_ENABLED: "true" }, "/auth/login"],
    [
      "a preview",
      { AUTH_ENABLED: "false", PREVIEW_USER_SIGN_IN: "true" },
      "/auth/preview-login",
    ],
  ])("sends %s to its sign-in on APP_URL", async (_name, env, path) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    vi.stubEnv("APP_URL", "https://transcribe.example");

    const res = await proxy(internal("/recording"));

    const location = new URL(res.headers.get("location") ?? "");
    expect(location.origin).toBe("https://transcribe.example");
    expect(location.pathname).toBe(path);
    expect(location.searchParams.get("returnTo")).toBe("/recording");
  });

  it("without APP_URL (local development) keeps the request's own origin", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    vi.stubEnv("APP_URL", "");

    const req = internal("/recording");
    const res = await proxy(req);

    expect(new URL(res.headers.get("location") ?? "").origin).toBe(
      new URL(req.url).origin
    );
  });
});
