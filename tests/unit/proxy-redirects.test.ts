import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetProxyFlagCache } from "@/lib/flags/proxy-flags";
import { config, proxy } from "@/proxy";

// DIAAT-553, D18: the static rows of lib/routes/redirects.ts, applied by proxy.ts.
// tests/unit/proxy-login-gate.test.ts (the gate) and dictation-feature-flag.test.ts
// (the dictation guard) stay as they are.

function request(path: string, opts?: { session?: boolean }) {
  const req = new NextRequest(`https://transcribe.example${path}`);
  if (opts?.session) req.cookies.set("transcribe_session", "opaque-id");
  return req;
}

describe("proxy: retired addresses", () => {
  beforeEach(() => {
    resetProxyFlagCache();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ dictation_enabled: true }))
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ["/support", "https://transcribe.example/help"],
    ["/unauthorised", "https://transcribe.example/"],
    ["/speech-demo", "https://transcribe.example/"],
  ])("answers %s with a 307 to %s", async (path, to) => {
    const res = await proxy(request(path, { session: true }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(to);
  });

  it("answers on the public origin (APP_URL), not the internal one", async () => {
    vi.stubEnv("APP_URL", "https://bench.example");
    const res = await proxy(request("/support", { session: true }));
    expect(res.headers.get("location")).toBe("https://bench.example/help");
  });

  it("keeps the query", async () => {
    const res = await proxy(request("/support?topic=login", { session: true }));
    expect(res.headers.get("location")).toBe(
      "https://transcribe.example/help?topic=login"
    );
  });

  it("sends a signed-out request to sign-in first, which brings the person back to the old address", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    const res = await proxy(request("/support?topic=login"));
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.pathname).toBe("/auth/login");
    expect(location.searchParams.get("returnTo")).toBe("/support?topic=login");
  });

  it("redirects when signed in with login on", async () => {
    vi.stubEnv("AUTH_ENABLED", "true");
    const res = await proxy(request("/unauthorised", { session: true }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://transcribe.example/");
  });

  it("redirects /speech-demo whatever the dictation flag says, without reading it", async () => {
    vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "false");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await proxy(request("/speech-demo", { session: true }));
    expect(res.headers.get("location")).toBe("https://transcribe.example/");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not touch the rows that belong to their pages", async () => {
    for (const path of [
      "/upload",
      "/decisions",
      "/recording",
      "/recording/jobs/abc",
      "/admin",
      "/admin?tab=approvals&request=abc",
      "/request-access",
      "/coming-soon",
    ]) {
      const res = await proxy(request(path, { session: true }));
      expect(res.headers.get("location"), path).toBeNull();
    }
  });

  it("still keeps the dictation guard for the pages that are not retired", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ dictation_enabled: false }))
    );
    const res = await proxy(request("/record?mode=mic", { session: true }));
    expect(res.headers.get("location")).toBe("https://transcribe.example/");
  });

  it("lets /decisions reach its own redirect to Hearings with the redesign on, dictation switched off", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ dictation_enabled: false, redesign_hearings: true })
    );
    vi.stubGlobal("fetch", fetchMock);
    const old = await proxy(request("/decisions", { session: true }));
    expect(old.headers.get("location")).toBeNull();
    // One read of the flags answers both questions, and only /decisions is let through.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const record = await proxy(request("/record", { session: true }));
    expect(record.headers.get("location")).toBe("https://transcribe.example/");
  });

  it("still sends /decisions home with the redesign and dictation both off", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ dictation_enabled: false, redesign_hearings: false })
      )
    );
    const res = await proxy(request("/decisions", { session: true }));
    expect(res.headers.get("location")).toBe("https://transcribe.example/");
  });

  it("keeps the nonce and the content security policy on a page it lets through", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await proxy(request("/help", { session: true }));
    expect(res.headers.get("content-security-policy")).toContain(
      "script-src 'nonce-"
    );
  });
});

describe("proxy matcher", () => {
  it("is unchanged: skips prefetches, so a prefetch of a retired address is not redirected", () => {
    const [matcher] = config.matcher as {
      source: string;
      missing: { type: string; key: string; value?: string }[];
    }[];
    expect(matcher.missing).toEqual([
      { type: "header", key: "next-router-prefetch" },
      { type: "header", key: "purpose", value: "prefetch" },
    ]);
    const source = new RegExp(`^${matcher.source}$`);
    expect(source.test("/support")).toBe(true);
    expect(source.test("/_next/static/chunk.js")).toBe(false);
    expect(source.test("/api/upload")).toBe(false);
  });
});
