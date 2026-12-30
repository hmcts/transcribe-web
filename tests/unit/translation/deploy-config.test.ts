import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";

const root = join(__dirname, "../../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("Caddy: the translation WebSocket", () => {
  const caddy = read("Caddyfile");
  const start = caddy.indexOf("@translation path /translation/*");
  const block = caddy.slice(start, caddy.indexOf("\n\t\t}\n", start));

  it("proxies /translation/* to TRANSLATION_INTERNAL_URL, before the API and the catch-all", () => {
    expect(start).toBeGreaterThan(-1);
    expect(block).toContain(
      "reverse_proxy {$TRANSLATION_INTERNAL_URL:http://transcribe-api-translation}"
    );
    expect(start).toBeLessThan(caddy.indexOf("@backend_api path /api/*"));
    expect(start).toBeLessThan(
      caddy.indexOf("# Everything else goes to Next.js.")
    );
  });

  it("does not put forward_auth in front of it (the ticket is the auth)", () => {
    expect(block).not.toContain("forward_auth");
  });
});

describe("chart values", () => {
  it("point Caddy at the API release's translation Service", () => {
    expect(read("charts/transcribe-web/values.yaml")).toMatch(
      /^\s+TRANSLATION_INTERNAL_URL: http:\/\/transcribe-api-translation$/m
    );
  });

  it("point a preview, which has no translation service, at Next.js", () => {
    expect(read("charts/transcribe-web/values.preview.template.yaml")).toMatch(
      /^\s+TRANSLATION_INTERNAL_URL: http:\/\/localhost:3001$/m
    );
  });
});

describe("CSP connect-src", () => {
  afterEach(() => vi.unstubAllEnvs());

  const connectSrc = async () => {
    const res = await proxy(
      new NextRequest("https://benchnotes.example/translation")
    );
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    return csp.split("; ").find((d) => d.startsWith("connect-src")) ?? "";
  };

  it("allows the same-origin wss socket", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://benchnotes.aat.platform.hmcts.net");
    const directive = await connectSrc();
    expect(directive).toContain("'self'");
    expect(directive).toContain("wss://benchnotes.aat.platform.hmcts.net");
  });

  it("allows a local translation service on its own port", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "NEXT_PUBLIC_TRANSLATION_WS_URL",
      "ws://127.0.0.1:8001/translation/ws"
    );
    expect(await connectSrc()).toContain("ws://127.0.0.1:8001");
  });

  it("lets the worklet load from this origin (script-src 'self')", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await proxy(
      new NextRequest("https://benchnotes.example/translation")
    );
    expect(res.headers.get("Content-Security-Policy")).toMatch(
      /script-src [^;]*'self'/
    );
  });
});
