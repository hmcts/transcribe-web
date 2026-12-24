import { describe, expect, it } from "vitest";
import { REDESIGN_FLAGS } from "@/lib/flags/redesign-flags";
import { PAGE_ROUTES } from "@/lib/page-routes";
import {
  carryQuery,
  KEPT_ROUTES,
  LEGACY_ROUTES,
  legacyRouteOf,
  legacyRow,
  redirectFor,
  targetOf,
} from "@/lib/routes/redirects";

// DIAAT-553, D18: the legacy route registry and its pure functions.

describe("LEGACY_ROUTES", () => {
  it("covers every legacy address of the integration branch: a row, or marked kept", () => {
    const legacy = [
      "/admin",
      "/decisions",
      "/record",
      "/recording",
      "/recording/jobs/:id",
      "/request-access",
      "/speech-demo",
      "/support",
      "/unauthorised",
      "/upload",
      "/coming-soon",
    ];
    const rows = new Set(LEGACY_ROUTES.map((row) => row.from));
    const kept = new Set(KEPT_ROUTES.map((row) => row.path));
    // Their pages were deleted (shell-17): the address is only a redirect now.
    const retired = ["/speech-demo", "/support", "/unauthorised"];
    for (const address of legacy) {
      expect(rows.has(address) || kept.has(address), address).toBe(true);
      // and it is a page the app has today, or a retired one (the registry is not about
      // addresses that never existed)
      if (retired.includes(address))
        expect(PAGE_ROUTES, address).not.toContain(address);
      else expect(PAGE_ROUTES, address).toContain(address);
    }
  });

  it("has one row per address, and never lists a kept address as a redirect", () => {
    const froms = LEGACY_ROUTES.map((row) => row.from);
    expect(new Set(froms).size).toBe(froms.length);
    for (const kept of KEPT_ROUTES) expect(froms).not.toContain(kept.path);
  });

  it("names only flags the redesign knows, and never gives a flagged row to the proxy", () => {
    for (const row of LEGACY_ROUTES) {
      if (row.when !== null) {
        expect(REDESIGN_FLAGS as readonly string[], row.from).toContain(
          row.when
        );
        expect(row.via, row.from).toBe("page");
      }
    }
  });

  it("holds the table of the spec, row by row", () => {
    const table = Object.fromEntries(
      LEGACY_ROUTES.map((row) => [row.from, [row.to, row.when, row.via]])
    );
    expect(table).toEqual({
      "/support": ["/help", null, "proxy"],
      "/unauthorised": ["/", null, "proxy"],
      "/speech-demo": ["/", null, "proxy"],
      "/upload": ["/hearings/add-recording", "redesign_add_recording", "page"],
      "/decisions": ["/hearings?type=dictation", "redesign_hearings", "page"],
      // BD-shell-23-2: the hearings spec's flag, not the table's
      "/recording": [
        "/hearings?type=recording",
        "redesign_add_recording",
        "page",
      ],
      "/record": ["/hearing/current/notes", "hearing_workspace", "page"],
      "/recording/jobs/:id": [
        "/hearing/:id/transcript",
        "hearing_workspace",
        "page",
      ],
      "/admin": [null, "redesign_manage", "page"],
      "/request-access": ["/account", null, "page"],
    });
  });

  it("keeps /admin for the life of the service, and names its owner (the approvers' email link)", () => {
    const row = legacyRouteOf("/admin");
    expect(row?.owner).toContain("manageother-3");
    expect(row?.via).toBe("page");
    expect(row?.note).toContain("approvals&request=");
  });
});

describe("redirectFor, the proxy's side", () => {
  it.each([
    ["/support", "/help"],
    ["/unauthorised", "/"],
    ["/speech-demo", "/"],
  ])("sends %s to %s", (from, to) => {
    expect(redirectFor(from)?.location).toBe(to);
  });

  it("matches a trailing slash", () => {
    expect(redirectFor("/support/")?.location).toBe("/help");
  });

  it("keeps the query", () => {
    expect(redirectFor("/support", "?topic=login")?.location).toBe(
      "/help?topic=login"
    );
  });

  it("leaves every flagged and page row to its page", () => {
    for (const path of [
      "/upload",
      "/decisions",
      "/recording",
      "/record",
      "/recording/jobs/abc",
      "/admin",
      "/request-access",
    ]) {
      expect(redirectFor(path), path).toBeNull();
    }
  });

  it("does not redirect the approvers' email link, whatever its query", () => {
    expect(redirectFor("/admin", "?tab=approvals&request=abc")).toBeNull();
  });

  it("does not redirect the kept pages, or a path that only starts like a row", () => {
    for (const path of [
      "/",
      "/help",
      "/cookies",
      "/privacy",
      "/your-details",
      "/coming-soon",
      "/support/extra",
      "/supports",
      "/speech-demo/x",
    ]) {
      expect(redirectFor(path), path).toBeNull();
    }
  });

  it("never applies a row that names a flag, even one wrongly marked as the proxy's", () => {
    // The shape the registry allows: a proxy row with a flag is not applied until the
    // proxy can read named flags (the spec's possible shell-28).
    const row = legacyRouteOf("/decisions");
    expect(row?.when).toBe("redesign_hearings");
    expect(redirectFor("/decisions")).toBeNull();
  });
});

describe("targetOf", () => {
  it("fills :id from the address, encoded", () => {
    const row = legacyRouteOf("/recording/jobs/abc-123");
    expect(row && targetOf(row, "/recording/jobs/abc-123")).toBe(
      "/hearing/abc-123/transcript"
    );
    expect(row && targetOf(row, "/recording/jobs/a%20b")).toBe(
      "/hearing/a%2520b/transcript"
    );
  });

  it("is null where the owner works the target out", () => {
    const row = legacyRouteOf("/admin");
    expect(row && targetOf(row, "/admin")).toBeNull();
  });
});

describe("carryQuery", () => {
  it("returns the target when there is no query", () => {
    expect(carryQuery("/hearings?type=dictation", "")).toBe(
      "/hearings?type=dictation"
    );
    expect(carryQuery("/hearings?type=dictation", "?")).toBe(
      "/hearings?type=dictation"
    );
  });

  it("adds the old query to a target without one", () => {
    expect(carryQuery("/account", "?x=1&y=2")).toBe("/account?x=1&y=2");
    expect(carryQuery("/account", "x=1")).toBe("/account?x=1");
  });

  it("keeps the target's own parameters, which win over the same name", () => {
    expect(carryQuery("/hearings?type=dictation", "?type=other&q=smith")).toBe(
      "/hearings?type=dictation&q=smith"
    );
  });
});

describe("legacyRow", () => {
  it("returns the row with its target, and throws for an address with no row or no target", () => {
    expect(legacyRow("/upload").to).toBe("/hearings/add-recording");
    expect(() => legacyRow("/nowhere")).toThrow();
    expect(() => legacyRow("/admin")).toThrow();
  });
});
