import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DA-3, parity risk 4: every decision route is under `/api/decisions`. Caddy sends the paths of its
// `@next_api` list to the Next BFF, which has no decision routes: a browser call that matches the list
// 404s once deployed and passes locally. This fails the day someone routes decisions through the BFF.

vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => true,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import {
  addQuote,
  createDecision,
  downloadDecision,
  getDecision,
  getVersion,
  listVersions,
  previewDecision,
  removeQuote,
  resetBlock,
  restoreVersion,
  saveBlock,
  setDecisionStatus,
} from "@/lib/decision/api";
import { decisionPaths } from "@/lib/decision/paths";

const CADDYFILE = join(__dirname, "..", "..", "..", "Caddyfile");

/** The `@next_api path ...` matcher's patterns. */
function nextApiPatterns(): string[] {
  const line = readFileSync(CADDYFILE, "utf8")
    .split("\n")
    .find((l) => l.trim().startsWith("@next_api path"));
  if (!line) throw new Error("no `@next_api path` matcher in the Caddyfile");
  return line.trim().split(/\s+/).slice(2);
}

/** Caddy's path matcher: no `*` is an exact match, a `*` matches any run of characters. */
function caddyMatches(pattern: string, path: string): boolean {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}$`).test(path);
}

const HEARING = "7a1e0000-0000-4000-8000-000000000001";

describe("the Caddyfile's Next list", () => {
  it("is read, and holds the routes that must not carry decisions", () => {
    const patterns = nextApiPatterns();
    expect(patterns).toEqual(
      expect.arrayContaining(["/api/hearings/*", "/api/jobs/*"])
    );
  });

  it("matches as Caddy does: exact without a star, below with `/*`", () => {
    expect(caddyMatches("/api/jobs", "/api/jobs")).toBe(true);
    expect(caddyMatches("/api/jobs", "/api/jobs/1")).toBe(false);
    expect(caddyMatches("/api/jobs/*", "/api/jobs/1/x")).toBe(true);
    expect(caddyMatches("/api/jobs/*", "/api/jobs")).toBe(false);
    expect(
      caddyMatches("/api/hearings/*", `/api/hearings/${HEARING}/decision`)
    ).toBe(true);
  });
});

describe("decision paths", () => {
  const sample = [
    decisionPaths.preview(),
    decisionPaths.document(),
    decisionPaths.hearing(HEARING),
    decisionPaths.hearingDocument(HEARING),
    decisionPaths.status(HEARING),
    decisionPaths.block(HEARING, "Reasons"),
    decisionPaths.blockEdit(HEARING, "Reasons"),
    decisionPaths.versions(HEARING),
    decisionPaths.version(HEARING, 3),
    decisionPaths.restore(HEARING, 3),
    decisionPaths.quotes(HEARING),
    decisionPaths.quote(HEARING, "q-1"),
  ].map((endpoint) => `/api${endpoint}`);

  it("are all under /api/decisions", () => {
    for (const path of sample) expect(path).toMatch(/^\/api\/decisions(\/|$)/);
  });

  it("none matches the Next list", () => {
    const patterns = nextApiPatterns();
    for (const path of sample)
      for (const pattern of patterns)
        expect(caddyMatches(pattern, path), `${path} matches ${pattern}`).toBe(
          false
        );
  });

  it("encode what they are given, so an id or a tag cannot change the route", () => {
    expect(decisionPaths.block("a/b", "Case ref/1")).toBe(
      "/decisions/a%2Fb/blocks/Case%20ref%2F1"
    );
    expect(decisionPaths.hearing("..")).toBe("/decisions/%2E%2E");
    expect(decisionPaths.hearing(".")).toBe("/decisions/%2E");
    expect(decisionPaths.hearing("a.b")).toBe("/decisions/a.b");
    expect(decisionPaths.hearing("../hearings/x")).toBe(
      "/decisions/..%2Fhearings%2Fx"
    );
    expect(`/api${decisionPaths.hearing("x/../../hearings/1")}`).toMatch(
      /^\/api\/decisions\/[^/]+$/
    );
  });
});

describe("what the client really calls", () => {
  const urls: string[] = [];
  beforeEach(() => {
    global.fetch = vi.fn(async (url: string | URL | Request) => {
      urls.push(new URL(String(url)).pathname);
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ versions: [] }),
        blob: async () => new Blob(["x"]),
      } as unknown as Response;
    }) as unknown as typeof fetch;
    urls.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends every function to /api/decisions, and none to a path the Next list holds", async () => {
    await previewDecision({ template_id: "t" });
    await getDecision(HEARING);
    await createDecision(HEARING);
    await setDecisionStatus(HEARING, "ready", 1);
    await saveBlock(HEARING, "Reasons", ["x"], 1);
    await resetBlock(HEARING, "Reasons", 1);
    await listVersions(HEARING);
    await getVersion(HEARING, 2);
    await restoreVersion(HEARING, 2, 3);
    await addQuote(HEARING, { job_id: "j", segment_id: "s" });
    await removeQuote(HEARING, "q-1");
    await downloadDecision({ kind: "hearing", hearingId: HEARING });
    await downloadDecision({ kind: "draft", inputs: { template_id: "t" } });

    expect(urls).toHaveLength(13);
    const patterns = nextApiPatterns();
    for (const path of urls) {
      expect(path).toMatch(/^\/api\/decisions(\/|$)/);
      for (const pattern of patterns)
        expect(caddyMatches(pattern, path), `${path} matches ${pattern}`).toBe(
          false
        );
    }
  });
});
