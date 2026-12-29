import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SUBMISSION_CONTENT_TYPE,
  SUBMISSION_PATH,
} from "@/lib/dictation-submission";
import { underMutationTesting } from "../mutation-testing";

// Front Door's WAF admits the submission only as application/octet-stream
// (DIAAT-360's allow rule); Caddy sets it back to application/json for the API.
// Read from the files themselves, so the test fails if they drift apart.
describe("the submission's content type on its way to the API", () => {
  const read = (file: string) =>
    readFileSync(path.resolve(__dirname, "../..", file), "utf8");

  it("is set back to application/json by Caddy, for that POST only, before the API", () => {
    const caddyfile = read("Caddyfile");
    const matcher = caddyfile.match(/@submission \{([^}]*)\}/);
    expect(matcher).not.toBeNull();
    const lines = (matcher?.[1] ?? "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    expect(lines).toEqual(["method POST", `path ${SUBMISSION_PATH}`]);

    const rewrite = caddyfile.indexOf(
      "request_header @submission Content-Type application/json"
    );
    const backend = caddyfile.indexOf("handle @backend_api");
    expect(rewrite).toBeGreaterThan(backend);
    expect(rewrite).toBeLessThan(
      caddyfile.indexOf("reverse_proxy {$BACKEND_INTERNAL_URL", backend)
    );
  });

  it("is exactly application/octet-stream, for Front Door's WAF", () => {
    expect(SUBMISSION_CONTENT_TYPE).toBe("application/octet-stream");
  });

  it("is what the record page sends", ({ skip }) => {
    if (underMutationTesting) skip();
    // The page's body moved to the dictation workspace (DIAAT-547, workspace-12).
    const page = read("components/workspace/dictation/use-dictation.tsx");
    expect(page).toContain("fetch(SUBMISSION_PATH, {");
    expect(page).toContain('"Content-Type": SUBMISSION_CONTENT_TYPE');
    expect(page).not.toContain('fetch("/api/live-transcription/submission"');
  });
});
