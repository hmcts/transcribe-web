import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { addRecordingHref } from "@/lib/hearings/routes";
import { DECISIONS_HREF, HEARING_RECORDINGS_HREF } from "@/lib/navigation";
import {
  carryQuery,
  LEGACY_ROUTES,
  type LegacyRoute,
  legacyRouteOf,
  targetOf,
} from "@/lib/routes/redirects";

// DIAAT-548, D18: the list cutover. Only redesign_hearings is on (Phase 1): what
// the registry then sends where, and that the Hearings page's "Add a recording"
// button (P-19) cannot loop back to the list.

const PHASE_1 = new Set(["redesign_hearings"]);

/** The row that applies to `pathname` with only the Phase 1 flag on, else undefined. */
function appliedRow(pathname: string, on = PHASE_1): LegacyRoute | undefined {
  const row = legacyRouteOf(pathname);
  if (!row) return undefined;
  return row.when === null || on.has(row.when) ? row : undefined;
}

describe("the Phase 1 cutover rows (redesign_hearings on only)", () => {
  it("sends /decisions to the Hearings list filtered to dictations", () => {
    const row = appliedRow(DECISIONS_HREF);
    expect(row).toBeDefined();
    expect(row && targetOf(row, DECISIONS_HREF)).toBe(
      "/hearings?type=dictation"
    );
  });

  it("is a runtime-flag page redirect (the proxy reads no flag but dictation), owned by hearings-10", () => {
    const row = legacyRouteOf(DECISIONS_HREF);
    expect(row?.when).toBe("redesign_hearings");
    expect(row?.via).toBe("page");
    expect(row?.owner).toBe("hearings-10");
  });

  it("keeps the other query of the old address", () => {
    expect(carryQuery("/hearings?type=dictation", "?q=smith")).toBe(
      "/hearings?type=dictation&q=smith"
    );
  });

  it("does not redirect /recording while redesign_add_recording is off", () => {
    expect(appliedRow(HEARING_RECORDINGS_HREF)).toBeUndefined();
    expect(legacyRouteOf(HEARING_RECORDINGS_HREF)?.when).toBe(
      "redesign_add_recording"
    );
  });

  it("redirects /recording once redesign_add_recording is on (hearings-11 owns the page side)", () => {
    const on = new Set(["redesign_hearings", "redesign_add_recording"]);
    expect(appliedRow(HEARING_RECORDINGS_HREF, on)?.to).toBe(
      "/hearings?type=recording"
    );
  });

  it("does not redirect /record or a recording job's page", () => {
    expect(appliedRow("/record")).toBeUndefined();
    expect(appliedRow("/recording/jobs/abc-123")).toBeUndefined();
  });

  it("applies no row at all to the Hearings list itself", () => {
    expect(appliedRow("/hearings")).toBeUndefined();
    expect(legacyRouteOf("/hearings")).toBeUndefined();
  });
});

describe("Add a recording in Phase 1 (P-19)", () => {
  it("points at the live /recording page, which no Phase 1 redirect row sends back to /hearings", () => {
    expect(HEARING_RECORDINGS_HREF).toBe("/recording");
    const row = appliedRow(HEARING_RECORDINGS_HREF);
    const target = row ? targetOf(row, HEARING_RECORDINGS_HREF) : null;
    expect(target?.startsWith("/hearings") ?? false).toBe(false);
  });

  it("is never a row's address that redirects to /hearings under redesign_hearings alone", () => {
    for (const row of LEGACY_ROUTES) {
      if (row.when !== "redesign_hearings") continue;
      // The one row this flag switches on is the Decisions list, not an upload page.
      expect(row.from).toBe("/decisions");
    }
  });

  it("with redesign_add_recording on, the button's target is the new page, not a redirected one", () => {
    const on = new Set(["redesign_hearings", "redesign_add_recording"]);
    const target = addRecordingHref();
    expect(target).toBe("/hearings/add-recording");
    expect(appliedRow(target, on)).toBeUndefined();
  });

  it("the live /recording page redirects itself through its own row, which waits for redesign_add_recording (hearings-11)", () => {
    const source = readFileSync(
      join(process.cwd(), "app/recording/page.tsx"),
      "utf8"
    );
    expect(source).toContain('legacyRow("/recording")');
    expect(source).toContain("<LegacyRedirect");
    // Never a row of its own flag: that would send the old button's target back to the list.
    expect(legacyRouteOf(HEARING_RECORDINGS_HREF)?.when).toBe(
      "redesign_add_recording"
    );
  });
});
