import { describe, expect, it } from "vitest";
import { PAGE_ROUTES } from "@/lib/page-routes";
import { A11Y_ROUTES, A11Y_SKIPPED, a11yPath } from "./routes";
import { seedAnswer, withFlagsOn } from "./seeds";

// Runs without a browser and without axe: a page added to lib/page-routes.ts
// fails here until the accessibility route list says what to do with it.
describe("the accessibility route list", () => {
  const scanned = A11Y_ROUTES.map((entry) => entry.route);
  const skipped = A11Y_SKIPPED.map((entry) => entry.route);
  const known = new Set(PAGE_ROUTES);

  it("holds every page, scanned or skipped with a reason", () => {
    const missing = PAGE_ROUTES.filter(
      (route) => !scanned.includes(route) && !skipped.includes(route)
    );
    expect(
      missing,
      `Add each of these to A11Y_ROUTES (tests/a11y/routes.ts), or to A11Y_SKIPPED with a reason: ${missing.join(", ")}`
    ).toEqual([]);
  });

  it("holds nothing that is not a page", () => {
    const unknown = [...scanned, ...skipped].filter(
      (route) => !known.has(route)
    );
    expect(
      unknown,
      `Not in PAGE_ROUTES (lib/page-routes.ts): ${unknown.join(", ")}`
    ).toEqual([]);
  });

  it("lists a page once, in one list (a scanned page once for each seed)", () => {
    const all = [
      ...A11Y_ROUTES.map((entry) => `${entry.route}|${entry.seed ?? ""}`),
      ...skipped.map((route) => `${route}|`),
    ];
    const twice = all.filter((route, at) => all.indexOf(route) !== at);
    expect(twice).toEqual([]);
    // A skipped page is not also scanned.
    expect(skipped.filter((route) => scanned.includes(route))).toEqual([]);
  });

  it("scans a seeded entry beside the same route unseeded, never alone", () => {
    for (const entry of A11Y_ROUTES.filter((e) => e.seed)) {
      expect(
        A11Y_ROUTES.some((e) => e.route === entry.route && !e.seed),
        `${entry.route} with ${entry.seed} has no unseeded row`
      ).toBe(true);
    }
  });

  it("gives every skipped page a reason", () => {
    for (const entry of A11Y_SKIPPED) {
      expect(entry.reason.trim(), entry.route).not.toBe("");
    }
  });

  it("scans every Manage page as an administrator persona, the Overview strict", () => {
    const manage = PAGE_ROUTES.filter(
      (route) => route === "/manage" || route.startsWith("/manage/")
    );
    expect(manage.length).toBeGreaterThan(0);
    for (const route of manage) {
      const entry = A11Y_ROUTES.find((e) => e.route === route);
      expect(entry, `${route} is not in A11Y_ROUTES`).toBeDefined();
      expect(["jadmin-iac", "legal-iac", "jsuper", "sysadmin"]).toContain(
        entry?.persona
      );
      expect(entry?.status, route).toBe(
        route === "/manage" ? "strict" : "ratchet"
      );
    }
  });

  it("scans the Decision tab (gate phase-3 B13), not skips it, on the live dictation", () => {
    expect(A11Y_SKIPPED.map((entry) => entry.route)).not.toContain(
      "/hearing/:id/decision"
    );
    const rows = A11Y_ROUTES.filter(
      (entry) => entry.route === "/hearing/:id/decision"
    );
    expect(rows.map((entry) => entry.seed)).toEqual([undefined, "ask-on"]);
    for (const row of rows) {
      expect(row.persona).toBe("judge-iac");
      expect(row.sample).toBe("current");
      expect(a11yPath(row)).toBe("/hearing/current/decision");
      // Flag off, the tab redirects to Notes, which is scanned too: the visit must say so.
      expect(row.stays).toBe(true);
    }
  });

  it("gives every page that takes an id a sample to visit", () => {
    for (const entry of A11Y_ROUTES) {
      expect(() => a11yPath(entry), entry.route).not.toThrow();
      expect(a11yPath(entry), entry.route).not.toContain(":");
    }
  });

  it("fills an id and leaves a route without one alone", () => {
    expect(
      a11yPath({
        route: "/recording/jobs/:id",
        persona: "judge-iac",
        status: "ratchet",
        sample: "a b",
      })
    ).toBe("/recording/jobs/a%20b");
    expect(
      a11yPath({ route: "/help", persona: "judge-iac", status: "strict" })
    ).toBe("/help");
  });

  it("refuses a route with an id and no sample", () => {
    expect(() =>
      a11yPath({
        route: "/recording/jobs/:id",
        persona: "judge-iac",
        status: "ratchet",
      })
    ).toThrow(/sample/);
  });
});

describe("the ask-on seed", () => {
  const answer = seedAnswer("ask-on");

  it("answers the flags request, and only a GET of it", () => {
    expect(answer.method).toBe("GET");
    expect(answer.path.test("/api/flags")).toBe(true);
    expect(answer.path.test("/api/flags?x=1")).toBe(true);
    expect(answer.path.test("/api/flags/other")).toBe(false);
  });

  it("switches hearing_records and hearing_assistant on and keeps the rest of the answer", () => {
    const real = {
      dictation_enabled: true,
      decision_tab: true,
      hearing_records: false,
    };
    expect(answer.patch?.(real)).toEqual({
      dictation_enabled: true,
      decision_tab: true,
      hearing_records: true,
      hearing_assistant: true,
    });
  });

  it("does not turn decision_tab on: the server under test says whether it is", () => {
    expect(withFlagsOn({}, ["hearing_assistant"])).toEqual({
      hearing_assistant: true,
    });
    expect(answer.patch?.({})).not.toHaveProperty("decision_tab");
  });

  it("answers a body that is not an object with the flags alone", () => {
    expect(withFlagsOn(null, ["hearing_assistant"])).toEqual({
      hearing_assistant: true,
    });
    expect(withFlagsOn([1], ["hearing_assistant"])).toEqual({
      hearing_assistant: true,
    });
  });
});
