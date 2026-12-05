import type { APIRequestContext } from "@playwright/test";
import { expect, test } from "./support/preview-user";

type Pair = { jurisdiction: { code: string } | null; role: string };

async function permissions(api: APIRequestContext) {
  const response = await api.get("/api/me/permissions");
  expect(response.status()).toBe(200);
  return response.json();
}

async function actAs(api: APIRequestContext, pair: Pair): Promise<string[]> {
  const switched = await api.post("/auth/context", {
    data: { jurisdiction: pair.jurisdiction?.code ?? null, role: pair.role },
  });
  expect(switched.status()).toBe(200);
  return (await permissions(api)).permissions as string[];
}

// Each test switches role, so each signs in a session of its own (ownSession).
test.describe("roles, through the web's session", () => {
  // DIAAT-403: the preview user holds every role and the SystemAdministrator role. Switched to
  // Judge, they have a Judge's permissions only: no admin tab is offered and the API refuses it.
  test("gives a user with every role, switched to Judge, nothing of their other roles", async ({
    ownSession: api,
  }) => {
    const me = await permissions(api);
    const system = { jurisdiction: null, role: "SystemAdministrator" };
    expect(me.assignments).toContainEqual(system);
    const judge = me.assignments.find(
      (a: Pair) => a.role === "Judge" && a.jurisdiction
    );
    expect(judge).toBeTruthy();

    const judgeMe = await actAs(api, judge);
    expect((await permissions(api)).active).toMatchObject({ role: "Judge" });
    expect(judgeMe).toContain("dictation.use");
    for (const admin of [
      "admin.access",
      "jurisdiction_super_admin.assign",
      "jurisdiction_admin.assign",
      "feature_flags.manage",
      "users.manage",
    ]) {
      expect(judgeMe).not.toContain(admin);
    }
    expect((await api.get("/api/admin/feature-flags")).status()).toBe(403);

    const systemMe = await actAs(api, system);
    expect((await permissions(api)).active).toEqual(system);
    expect(systemMe).toContain("feature_flags.manage");
    expect(systemMe).not.toContain("dictation.use");
  });

  // DIAAT-406: each role's responsibilities. The preview user holds every role; acting in each,
  // they have only what that role does, and the API refuses the rest.
  test("gives the super administrator jurisdictions only, the jurisdiction administrator its users, templates and approvals, and the legal text manager legal text only", async ({
    ownSession: api,
  }) => {
    const me = await permissions(api);
    const find = (role: string) =>
      me.assignments.find((a: Pair) => a.role === role) as Pair | undefined;

    const superAdmin = find("JurisdictionSuperAdministrator");
    expect(superAdmin).toBeTruthy();
    const asSuper = await actAs(api, superAdmin as Pair);
    expect(asSuper).toContain("jurisdictions.manage");
    expect(asSuper).toContain("jurisdiction_admin.assign");
    for (const gone of [
      "users.manage",
      "access.approve",
      "templates.manage",
      "legal_text.manage",
    ]) {
      expect(asSuper).not.toContain(gone);
    }
    expect((await api.get("/api/admin/jurisdictions")).status()).toBe(200);
    expect(
      (await api.get("/api/admin/access-requests?status=pending")).status()
    ).toBe(403);
    expect(asSuper).toContain("accounts.manage");
    expect((await api.get("/api/admin/role-history")).status()).toBe(200);
    expect([404, 405]).toContain(
      (await api.get("/api/jurisdictions/wording")).status()
    );

    const administrator = find("JurisdictionAdministrator");
    expect(administrator?.jurisdiction).toBeTruthy();
    const asAdministrator = await actAs(api, administrator as Pair);
    for (const kept of ["users.manage", "access.approve", "templates.manage"]) {
      expect(asAdministrator).toContain(kept);
    }
    for (const gone of [
      "jurisdictions.manage",
      "jurisdiction.wording.edit",
      "legal_text.manage",
    ]) {
      expect(asAdministrator).not.toContain(gone);
    }
    expect((await api.get("/api/admin/jurisdictions")).status()).toBe(403);
    const code = administrator?.jurisdiction?.code as string;
    expect(
      (await api.get(`/api/admin/jurisdictions/${code}/templates`)).status()
    ).toBe(200);

    const legal = find("LegalTextManager");
    expect(legal?.jurisdiction).toBeTruthy();
    const asLegal = await actAs(api, legal as Pair);
    expect(asLegal).toContain("legal_text.manage");
    expect(asLegal).not.toContain("templates.manage");
    expect(asLegal).not.toContain("users.manage");
  });
});
