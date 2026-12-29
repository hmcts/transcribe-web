import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-298, parity risk 5, spec 2.0.4 item 5: no judge text in `console`, `track()` analytics or
// telemetry, and this area adds no analytics event. The pattern of tests/unit/analytics-contract.test.ts.

const relayed = vi.hoisted(() => [] as unknown[]);
vi.mock("@/lib/telemetry-relay", () => ({
  telemetryRelay: { emit: (event: unknown) => relayed.push(event) },
}));
vi.mock("@/lib/analytics-consent", () => ({ hasAnalyticsConsent: () => true }));
vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => true,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import {
  addQuote,
  downloadDecision,
  previewDecision,
  saveBlock,
} from "@/lib/decision/api";
import { SAMPLES } from "../analytics-samples";

const SEED = "SEEDED-JUDGE-TEXT-7f3a";
const LIB = join(__dirname, "..", "..", "..", "lib", "decision");

describe("the decision client holds no telemetry", () => {
  const files = readdirSync(LIB).filter((f) => /\.tsx?$/.test(f));

  it("has files to scan", () => {
    expect(files).toEqual(
      expect.arrayContaining([
        "api.ts",
        "errors.ts",
        "paths.ts",
        "types.ts",
        "use-decision.ts",
      ])
    );
  });

  it.each(files)("%s does not log, track or relay", (file) => {
    const source = readFileSync(join(LIB, file), "utf8")
      // Comments may name them.
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(source).not.toMatch(/\bconsole\s*\./);
    expect(source).not.toMatch(/\btrack\s*\(/);
    expect(source).not.toMatch(
      /lib\/(analytics|telemetry|live-draft-telemetry)/
    );
    expect(source).not.toMatch(/telemetryRelay|captureException|appInsights/i);
  });

  it("adds no analytics event", () => {
    expect(
      Object.keys(SAMPLES).filter((name) => /decision/i.test(name))
    ).toEqual([]);
  });
});

describe("a call that carries judge text, and fails", () => {
  const logged: unknown[][] = [];
  beforeEach(() => {
    logged.length = 0;
    relayed.length = 0;
    for (const method of ["log", "info", "warn", "error", "debug"] as const)
      vi.spyOn(console, method).mockImplementation((...args) => {
        logged.push(args);
      });
  });
  afterEach(() => vi.restoreAllMocks());

  function refuse(status: number, body: unknown) {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status,
      headers: { get: () => null },
      json: async () => body,
    });
  }

  it("a refused preview, save, quote and download never put the text in a log or a relay event", async () => {
    refuse(400, {
      detail: {
        code: "template_values_invalid",
        message: "Some answers are wrong.",
      },
    });
    await previewDecision({
      template_id: "t",
      values: { Appellant: SEED },
      notes: SEED,
    }).catch(() => undefined);
    await saveBlock("h", "Reasons", [SEED], 1).catch(() => undefined);
    await addQuote("h", { job_id: "j", segment_id: "s" }).catch(
      () => undefined
    );
    await downloadDecision({
      kind: "draft",
      inputs: { template_id: "t", transcript: [SEED] },
    }).catch(() => undefined);
    global.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    await saveBlock("h", "Reasons", [SEED], 1).catch(() => undefined);

    expect(JSON.stringify(logged)).not.toContain(SEED);
    expect(JSON.stringify(relayed)).not.toContain(SEED);
    expect(relayed).toEqual([]);
  });
});
