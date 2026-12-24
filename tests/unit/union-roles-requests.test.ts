import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postContext } from "@/lib/access/api";
import { activeRolesOf, type MeResponse } from "@/lib/access/types";
import { setUnionRoles, unionRolesOn } from "@/lib/flags/union-roles";
import { jurisdictionHeaders, setTabContext } from "@/lib/jurisdiction-session";
import { withTabJurisdiction } from "@/lib/recording/browser-fetch";
import { ET_REF, IAC_REF, ME } from "../access-helpers";

// DIAAT-551b, DIAAT-555, D1 (shell-28-union-roles-web): with `union_roles` on, what the web
// sends does not name a role for a jurisdiction. With it off, nothing changes.

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ME.judge,
  });
  vi.stubGlobal("fetch", fetchMock);
  window.sessionStorage.clear();
  setUnionRoles(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setUnionRoles(null);
  window.sessionStorage.clear();
});

const sentBody = () => JSON.parse(String(fetchMock.mock.calls[0][1].body));

describe("unionRolesOn", () => {
  it("is off when nothing is set anywhere", () => {
    expect(unionRolesOn()).toBe(false);
  });

  it("is the deploy-time default NEXT_PUBLIC_UNION_ROLES until the API has said", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_UNION_ROLES", "true");
    expect(unionRolesOn()).toBe(true);
  });

  it("follows the API once it has been read, even against the deploy default", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_UNION_ROLES", "true");
    setUnionRoles(false);
    expect(unionRolesOn()).toBe(false);
    setUnionRoles(true);
    expect(unionRolesOn()).toBe(true);
    setUnionRoles(null);
    expect(unionRolesOn()).toBe(true);
  });
});

describe("PUT /api/me/context, through this app's /auth/context", () => {
  it("with the flag off sends the jurisdiction and the role, exactly as before", async () => {
    await postContext({ jurisdiction: "ET", role: "Judge" });

    expect(fetchMock.mock.calls[0][0]).toBe("/auth/context");
    expect(fetchMock.mock.calls[0][1].body).toBe(
      JSON.stringify({ jurisdiction: "ET", role: "Judge" })
    );
  });

  it("with the flag on sends the jurisdiction and no role", async () => {
    setUnionRoles(true);

    await postContext({ jurisdiction: "ET", role: "Judge" });

    expect(sentBody()).toEqual({ jurisdiction: "ET", union_roles: true });
    expect("role" in sentBody()).toBe(false);
    expect(fetchMock.mock.calls[0][1].body).not.toContain("Judge");
  });

  it("with the flag on still sends the role for the global roles: a null jurisdiction needs one", async () => {
    setUnionRoles(true);

    await postContext({
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });

    expect(sentBody()).toEqual({
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
  });
});

describe("X-Role and the audio query", () => {
  it("with the flag off names the jurisdiction and the role, as today", () => {
    setTabContext({ jurisdiction: "ET", role: "Judge" });
    expect(jurisdictionHeaders()).toEqual({
      "X-Jurisdiction": "ET",
      "X-Role": "Judge",
    });
    expect(withTabJurisdiction("/api/audio/1")).toBe(
      "/api/audio/1?jurisdiction=ET&role=Judge"
    );
  });

  it("with the flag on drops the stale X-Role for a jurisdiction (BD-11-8) and keeps X-Jurisdiction", () => {
    setUnionRoles(true);
    setTabContext({ jurisdiction: "ET", role: "Judge" });

    expect(jurisdictionHeaders()).toEqual({ "X-Jurisdiction": "ET" });
    expect(withTabJurisdiction("/api/audio/1")).toBe(
      "/api/audio/1?jurisdiction=ET"
    );
  });

  it("with the flag on still names the role of a global context, where the role is the context", () => {
    setUnionRoles(true);
    setTabContext({
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });

    expect(jurisdictionHeaders()).toEqual({
      "X-Jurisdiction": "-",
      "X-Role": "JurisdictionSuperAdministrator",
    });
  });

  it("sends nothing before the tab's context is known, flag on or off", () => {
    expect(jurisdictionHeaders()).toEqual({});
    setUnionRoles(true);
    expect(jurisdictionHeaders()).toEqual({});
  });
});

describe("activeRolesOf", () => {
  const withRoles = (over: Partial<MeResponse>): MeResponse => ({
    ...ME.manyJurisdictions,
    ...over,
  });

  it("is the API's active_roles when it sent them, in its order", () => {
    expect(
      activeRolesOf(withRoles({ active_roles: ["Judge", "LegalTextManager"] }))
    ).toEqual(["Judge", "LegalTextManager"]);
  });

  it("falls back to the roles held in the active jurisdiction when an older API sent none", () => {
    expect(activeRolesOf(ME.manyJurisdictions)).toEqual([
      "Judge",
      "LegalTextManager",
    ]);
    expect(activeRolesOf(ME.sysadminMultiAsSuper)).toEqual([
      "JurisdictionSuperAdministrator",
    ]);
  });

  it("falls back the same way for an empty or malformed list, and ignores entries that are not text", () => {
    expect(activeRolesOf(withRoles({ active_roles: [] }))).toEqual([
      "Judge",
      "LegalTextManager",
    ]);
    expect(
      activeRolesOf(
        withRoles({ active_roles: ["Judge", 5 as never, null as never] })
      )
    ).toEqual(["Judge"]);
    expect(
      activeRolesOf(withRoles({ active_roles: "Judge" as never }))
    ).toEqual(["Judge", "LegalTextManager"]);
  });

  it("is the active role alone when the assignments do not list it, and empty with no active pair", () => {
    expect(
      activeRolesOf({
        active: { jurisdiction: IAC_REF, role: "Judge" },
        assignments: [{ jurisdiction: ET_REF, role: "Judge" }],
      })
    ).toEqual(["Judge"]);
    expect(activeRolesOf(ME.choose)).toEqual([]);
    expect(activeRolesOf(null)).toEqual([]);
  });
});
