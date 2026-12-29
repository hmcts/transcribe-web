import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// DIAAT-547 phase-close B3: the Manage Playwright journeys change data in the target (a pending
// person, a jurisdiction that cannot be deleted, administrators, a global flag) and have never been
// run, while the `journeys` project picks up every e2e/**/*.spec.ts under `yarn test:functional`
// on every preview. They must stay opt-in (MANAGE_JOURNEYS=1). The real proof is
// `playwright test --project=journeys --no-deps tests/e2e/manage-journeys.spec.ts`, which lists the
// five journeys as skipped by default; this guards the guard from being removed.
const spec = readFileSync(
  join(process.cwd(), "tests/e2e/manage-journeys.spec.ts"),
  "utf8"
);

describe("Manage journeys are opt-in", () => {
  it("skips the whole describe unless MANAGE_JOURNEYS=1", () => {
    const describeAt = spec.indexOf('test.describe("Manage journeys');
    expect(describeAt).toBeGreaterThan(-1);
    const afterDescribe = spec.slice(describeAt);
    const firstTestAt = afterDescribe.indexOf("  test(");
    const beforeFirstTest = afterDescribe.slice(0, firstTestAt);
    expect(beforeFirstTest).toContain("test.skip(");
    expect(beforeFirstTest).toContain('process.env.MANAGE_JOURNEYS !== "1"');
  });

  it("keeps MANAGE_JOURNEYS_STRICT=1 meaning that a missing precondition fails", () => {
    expect(spec).toContain('process.env.MANAGE_JOURNEYS_STRICT === "1"');
    expect(spec).toContain(
      "MANAGE_JOURNEYS_STRICT=1 and the journey cannot run"
    );
  });

  it("says so in the header comment", () => {
    const header = spec.slice(0, spec.indexOf("const STRICT"));
    expect(header).toContain("OPT-IN");
    expect(header).toContain("MANAGE_JOURNEYS=1");
  });
});
