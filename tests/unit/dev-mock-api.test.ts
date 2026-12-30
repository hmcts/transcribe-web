import { type ChildProcess, spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { A11Y_ROUTES, a11yPath } from "../a11y/routes";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  FIXTURE_TEMPLATE_ID,
  incompleteDocument,
  issuedDocument,
  twoDayDocument,
} from "../fixtures/decision-document";

// scripts/dev-mock-api.mjs is the stand-in for transcribe-api that the screens are
// driven against (DIAAT-373). These tests hold it to the contract's assignment
// rules and shapes, so a screen checked against it is checked against something
// that refuses what the real API will refuse.

let child: ChildProcess;
let base = "";

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [join(__dirname, "../../scripts/dev-mock-api.mjs")], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("mock did not start")), 10_000);
    child.stdout?.on("data", (chunk: Buffer) => {
      if (String(chunk).includes("dev mock API")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
});
afterAll(() => {
  child.kill();
});

/** Start another mock on its own port, with the environment given (the settings of the real API's flags). */
async function startMock(env: Record<string, string>): Promise<{ origin: string; child: ChildProcess }> {
  const port = await freePort();
  const proc = spawn(process.execPath, [join(__dirname, "../../scripts/dev-mock-api.mjs")], {
    env: { ...process.env, PORT: String(port), ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("mock did not start")), 10_000);
    proc.stdout?.on("data", (chunk: Buffer) => {
      if (String(chunk).includes("dev mock API")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  return { origin: `http://127.0.0.1:${port}`, child: proc };
}

// What GET /api/flags says with the redesign on and nothing needing a sign-off set (the mock's default), and with it off.
const PAGES = [
  "redesign_shell",
  "redesign_front_door",
  "redesign_hearings",
  "redesign_today",
  "redesign_add_recording",
  "redesign_new_hearing",
  "redesign_manage",
  "hearing_workspace",
  "templates_redesign",
];
const SIGN_OFF = [
  "hearing_records",
  "union_roles",
  "hearing_draft_routes",
  "transcript_export",
  "decision_tab",
  "hearing_assistant",
  "template_versioning",
];
function flagsBody(redesign: boolean, dictation = true, on: string[] = ["template_versioning"]) {
  return {
    dictation_enabled: dictation,
    redesign,
    ...Object.fromEntries(PAGES.map((name) => [name, redesign])),
    ...Object.fromEntries(SIGN_OFF.map((name) => [name, redesign && on.includes(name)])),
    live_translation: true,
  };
}

async function session(persona: string, context?: string) {
  const response = await fetch(`${base}/api/auth/session`, {
    method: "POST",
    headers: { "X-Dev-Persona": persona, ...(context ? { "X-Requested-Context": context } : {}) },
  });
  return (await response.json()) as { token: string; me: { user: { id: string } } };
}

async function call(token: string, method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

describe("the mock API: who may assign what", () => {
  it("offers a jurisdiction administrator Judge and LegalTextManager only", async () => {
    const { token } = await session("jadmin-iac");
    expect((await call(token, "GET", "/api/admin/roles")).body).toEqual({ roles: ["Judge", "LegalTextManager"] });
  });

  it("offers a super administrator JurisdictionAdministrator only (DIAAT-406)", async () => {
    const { token } = await session("jsuper");
    expect((await call(token, "GET", "/api/admin/roles")).body.roles).toEqual(["JurisdictionAdministrator"]);
  });

  it("lets a super administrator appoint and remove themselves as a jurisdiction administrator, anywhere (DIAAT-406)", async () => {
    const boss = await session("jsuper");
    const own = await call(boss.token, "POST", "/api/admin/assignments", {
      user_id: boss.me.user.id,
      jurisdiction: "ET",
      role: "JurisdictionAdministrator",
    });
    expect(own.status).toBe(201);
    expect((await call(boss.token, "DELETE", `/api/admin/assignments/${own.body.id}`)).status).toBe(204);
    const judge = await call(boss.token, "POST", "/api/admin/assignments", {
      email: "x@example.test",
      jurisdiction: "ET",
      role: "Judge",
    });
    expect([judge.status, judge.body.detail.code]).toEqual([403, "assignment_not_allowed"]);
  });

  it("lists everyone to a super administrator, with their JurisdictionAdministrator assignments only (DIAAT-406)", async () => {
    const boss = await session("jsuper");
    const items = (await call(boss.token, "GET", "/api/admin/users")).body.items as {
      email: string;
      assignments: { role: string }[];
    }[];
    expect(items.map((u) => u.email)).toContain("judge-et@localhost.test");
    expect(items.flatMap((u) => u.assignments.map((a) => a.role)).every((r) => r === "JurisdictionAdministrator")).toBe(true);
    expect(items.find((u) => u.email === "jadmin-iac@localhost.test")?.assignments).toHaveLength(1);
  });

  it("offers a system administrator the super administrator role only, and never SystemAdministrator", async () => {
    const { token } = await session("sysadmin");
    const { roles } = (await call(token, "GET", "/api/admin/roles")).body;
    expect(roles).toEqual(["JurisdictionSuperAdministrator"]);
    expect(JSON.stringify(roles)).not.toMatch(/SystemAdministrator/);
  });

  it("refuses a jurisdiction administrator giving JurisdictionAdministrator (403 assignment_not_allowed)", async () => {
    const { token } = await session("jadmin-iac");
    const result = await call(token, "POST", "/api/admin/assignments", {
      user_id: null,
      email: "judge-et@localhost.test",
      jurisdiction: "IAC",
      role: "JurisdictionAdministrator",
    });
    expect(result.status).toBe(403);
    expect(result.body.detail.code).toBe("assignment_not_allowed");
  });

  it("refuses a jurisdiction administrator in another jurisdiction, and nobody grants SystemAdministrator", async () => {
    const { token } = await session("jadmin-iac");
    const elsewhere = await call(token, "POST", "/api/admin/assignments", {
      email: "x@example.test",
      jurisdiction: "ET",
      role: "Judge",
    });
    expect(elsewhere.status).toBe(403);
    const sys = await session("sysadmin");
    const grant = await call(sys.token, "POST", "/api/admin/assignments", {
      email: "x@example.test",
      jurisdiction: null,
      role: "SystemAdministrator",
    });
    expect(grant.status).toBe(403);
  });

  it("lets a jurisdiction administrator add a user by email as pending, then lists and removes it", async () => {
    const { token } = await session("jadmin-iac");
    const added = await call(token, "POST", "/api/admin/assignments", {
      email: "Pending.Person@Example.test",
      jurisdiction: "IAC",
      role: "Judge",
    });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ jurisdiction: { code: "IAC" }, role: "Judge" });

    const list = await call(token, "GET", "/api/admin/users?search=pending.person");
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ email: "pending.person@example.test", pending: true });

    expect((await call(token, "DELETE", `/api/admin/assignments/${added.body.id}`)).status).toBe(204);
    expect((await call(token, "GET", "/api/admin/users?search=pending.person")).body.items).toHaveLength(0);
  });

  it("scopes a jurisdiction administrator's list to their jurisdiction, but lets a search find anyone who signed in", async () => {
    const { token } = await session("jadmin-iac");
    const emails = (await call(token, "GET", "/api/admin/users")).body.items.map((u: { email: string }) => u.email);
    expect(emails).toContain("judge-iac@localhost.test");
    expect(emails).not.toContain("judge-et@localhost.test");
    const found = (await call(token, "GET", "/api/admin/users?search=judge-et")).body.items;
    expect(found).toHaveLength(1);
    expect(found[0].assignments).toEqual([]); // only assignments in the caller's jurisdictions
  });

  it("lets a system administrator give themselves JurisdictionSuperAdministrator, and nobody give themselves a role at or above their own", async () => {
    const sys = await session("sysadmin");
    const own = await call(sys.token, "POST", "/api/admin/assignments", {
      user_id: sys.me.user.id,
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
    expect(own.status).toBe(201);
    const supers = await call(sys.token, "GET", "/api/admin/users?role=JurisdictionSuperAdministrator");
    expect(supers.body.items.map((u: { email: string }) => u.email)).toContain("sysadmin@localhost.test");
    expect((await call(sys.token, "DELETE", `/api/admin/assignments/${own.body.id}`)).status).toBe(204);

    const boss = await session("jsuper");
    const same = await call(boss.token, "POST", "/api/admin/assignments", {
      user_id: boss.me.user.id,
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
    expect(same.status).toBe(403);
    const sysJurisdictionRole = await call(sys.token, "POST", "/api/admin/assignments", {
      user_id: sys.me.user.id,
      jurisdiction: "ET",
      role: "JurisdictionAdministrator",
    });
    expect(sysJurisdictionRole.status).toBe(403);
  });

  it("refuses everyone but a system administrator the super administrator role", async () => {
    const boss = await session("jsuper");
    const result = await call(boss.token, "POST", "/api/admin/assignments", {
      email: "x@example.test",
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
    expect(result.status).toBe(403);
  });
});

describe("the mock API: deactivation, history, requests, flags, recordings", () => {
  it("lets a super administrator deactivate and reactivate anyone but itself, administrators and many-jurisdiction users included (DIAAT-406)", async () => {
    const boss = await session("jsuper");
    const admin = await session("jadmin-iac");
    const many = await session("many", "ET:Judge");
    for (const target of [admin.me.user.id, many.me.user.id]) {
      expect((await call(boss.token, "POST", `/api/admin/users/${target}/deactivate`)).status).toBe(204);
      expect((await call(boss.token, "POST", `/api/admin/users/${target}/reactivate`)).status).toBe(204);
    }
    const self = await call(boss.token, "POST", `/api/admin/users/${boss.me.user.id}/deactivate`);
    expect([self.status, self.body.detail.code]).toEqual([403, "cannot_deactivate_self"]);
  });

  it("refuses to deactivate or reactivate a SystemAdministrator (DIAAT-407)", async () => {
    const boss = await session("jsuper");
    const sys = await session("sysadmin");
    for (const action of ["deactivate", "reactivate"]) {
      const refused = await call(boss.token, "POST", `/api/admin/users/${sys.me.user.id}/${action}`);
      expect([refused.status, refused.body.detail.code]).toEqual([403, "assignment_not_allowed"]);
    }
  });

  it("refuses an access request while acting as SystemAdministrator (DIAAT-407)", async () => {
    const sys = await session("sysadmin");
    const refused = await call(sys.token, "POST", "/api/access-requests", { jurisdiction: "IAC", roles: ["Judge"] });
    expect([refused.status, refused.body.detail.code]).toEqual([403, "permission_denied"]);
    const noRole = await session("no-role");
    expect((await call(noRole.token, "POST", "/api/access-requests", { jurisdiction: "IAC", roles: ["Judge"] })).status).toBe(201);
  });

  it("lets a jurisdiction administrator deactivate only people whose every role is Judge or LegalTextManager there (DIAAT-406)", async () => {
    const admin = await session("jadmin-iac");
    const many = await session("many", "ET:Judge");
    const other = await session("multi", "IAC:JurisdictionAdministrator");
    expect((await call(admin.token, "POST", `/api/admin/users/${many.me.user.id}/deactivate`)).body.detail.code).toBe(
      "assignment_not_allowed"
    );
    expect((await call(admin.token, "POST", `/api/admin/users/${other.me.user.id}/deactivate`)).body.detail.code).toBe(
      "assignment_not_allowed"
    );
  });

  it("gives a super administrator every jurisdiction's role history, and narrows it to one user with user= (DIAAT-406)", async () => {
    const boss = await session("jsuper");
    const all = (await call(boss.token, "GET", "/api/admin/role-history")).body.items as {
      jurisdiction: string | null;
      target: { id: string };
    }[];
    expect(new Set(all.map((e) => e.jurisdiction)).size).toBeGreaterThan(1);
    const judge = await session("judge-iac");
    const theirs = (await call(boss.token, "GET", `/api/admin/role-history?user=${judge.me.user.id}`)).body.items as {
      target: { id: string };
    }[];
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.every((e) => e.target.id === judge.me.user.id)).toBe(true);

    const admin = await session("jadmin-et");
    const scoped = (await call(admin.token, "GET", `/api/admin/role-history?user=${judge.me.user.id}`)).body.items as {
      jurisdiction: string | null;
    }[];
    expect(scoped.every((e) => e.jurisdiction === "ET")).toBe(true);
    const sys = await session("sysadmin");
    expect((await call(sys.token, "GET", "/api/admin/role-history")).status).toBe(403);
  });

  it("deactivates and reactivates, refuses self-deactivation, and refuses a deactivated user's sign-in", async () => {
    const admin = await session("jadmin-et");
    const target = await session("judge-et");
    const self = await call(admin.token, "POST", `/api/admin/users/${admin.me.user.id}/deactivate`);
    expect(self.status).toBe(403);
    expect((await call(admin.token, "POST", `/api/admin/users/${target.me.user.id}/deactivate`)).status).toBe(204);
    // A token minted earlier is refused at once; a new sign-in too.
    expect((await call(target.token, "GET", "/api/me/permissions")).status).toBe(403);
    const again = await fetch(`${base}/api/auth/session`, { method: "POST", headers: { "X-Dev-Persona": "judge-et" } });
    expect(again.status).toBe(403);
    expect((await call(admin.token, "POST", `/api/admin/users/${target.me.user.id}/reactivate`)).status).toBe(204);
    expect((await fetch(`${base}/api/auth/session`, { method: "POST", headers: { "X-Dev-Persona": "judge-et" } })).status).toBe(200);
  });

  it("records changes in the role history, newest first, scoped to the caller's jurisdiction", async () => {
    const admin = await session("jadmin-iac");
    const history = await call(admin.token, "GET", "/api/admin/role-history");
    expect(history.status).toBe(200);
    expect(history.body.total).toBeGreaterThan(0);
    expect(history.body.items.every((e: { jurisdiction: string | null }) => e.jurisdiction === "IAC")).toBe(true);
    expect(history.body.items[0]).toEqual(
      expect.objectContaining({ id: expect.any(String), timestamp: expect.any(String), change: expect.any(String) })
    );
    const judge = await session("judge-et");
    expect((await call(judge.token, "GET", "/api/admin/role-history")).status).toBe(403);
  });

  it("lists pending requests in scope, approves one (giving the roles at the next mint) and rejects another", async () => {
    const admin = await session("jadmin-iac");
    const queue = (await call(admin.token, "GET", "/api/admin/access-requests?status=pending")).body;
    expect(queue.every((r: { jurisdiction: { code: string } }) => r.jurisdiction.code === "IAC")).toBe(true);
    const mine = queue.find((r: { requester: { email: string } }) => r.requester.email === "legal-iac@localhost.test");
    expect(mine.requester).toEqual({ id: expect.any(String), email: "legal-iac@localhost.test", name: expect.any(String) });

    const decided = await call(admin.token, "POST", `/api/admin/access-requests/${mine.id}/approve`, { reason: "ok" });
    expect(decided.body).toMatchObject({ status: "approved", reason: "ok" });
    expect((await call(admin.token, "POST", `/api/admin/access-requests/${mine.id}/approve`, {})).status).toBe(409);
    const next = await session("legal-iac");
    expect((next.me as unknown as { assignments: { role: string }[] }).assignments.map((a) => a.role).sort()).toEqual([
      "Judge",
      "LegalTextManager",
    ]);

    // Another jurisdiction's request is not theirs; only a jurisdiction administrator decides any (DIAAT-406).
    const sys = await session("sysadmin");
    expect((await call(sys.token, "GET", "/api/admin/access-requests?status=pending")).status).toBe(403);
    const boss = await session("jsuper");
    expect((await call(boss.token, "GET", "/api/admin/access-requests?status=pending")).status).toBe(403);
  });

  it("serves flags to anyone, and lets only a system administrator change them", async () => {
    const judge = await session("judge-et");
    expect((await call(judge.token, "GET", "/api/flags")).body).toEqual(flagsBody(true));
    expect((await call(judge.token, "GET", "/api/admin/feature-flags")).status).toBe(403);
    expect((await call(judge.token, "PUT", "/api/admin/feature-flags/dictation_enabled", { value: false })).status).toBe(403);

    const sys = await session("sysadmin");
    const put = await call(sys.token, "PUT", "/api/admin/feature-flags/dictation_enabled", { value: false });
    expect(put.status).toBe(200);
    expect(put.body.flags[0]).toMatchObject({ name: "dictation_enabled", value: false, updated_by: "sysadmin@localhost.test" });
    expect((await call(judge.token, "GET", "/api/flags")).body).toEqual(flagsBody(true, false));
    await call(sys.token, "PUT", "/api/admin/feature-flags/dictation_enabled", { value: true });
  });

  it("leaves jurisdictions to the super administrator: a jurisdiction administrator neither lists, edits nor creates one (DIAAT-406)", async () => {
    const admin = await session("jadmin-iac");
    expect((await call(admin.token, "GET", "/api/admin/jurisdictions")).status).toBe(403);
    expect((await call(admin.token, "GET", "/api/admin/jurisdictions/wording-keys")).status).toBe(403);
    const body = { name: "New One", settings: {}, version: "" };
    expect((await call(admin.token, "PUT", "/api/admin/jurisdictions/NEW", body)).status).toBe(403);
    expect((await call(admin.token, "PUT", "/api/admin/jurisdictions/IAC", { ...body, version: "v1" })).status).toBe(403);
    const boss = await session("jsuper");
    const list = await call(boss.token, "GET", "/api/admin/jurisdictions");
    expect(list.body.map((j: { code: string }) => j.code)).toEqual(["ET", "IAC", "SSCS"]);
    expect(JSON.stringify(list.body)).not.toContain("auto_enrol");
    expect((await call(boss.token, "PUT", "/api/admin/jurisdictions/NEW", body)).status).toBe(200);
    expect((await call(boss.token, "GET", "/api/jurisdictions/public")).body.map((j: { code: string }) => j.code)).toContain("NEW");
    const sys = await session("sysadmin");
    expect((await call(sys.token, "PUT", "/api/admin/jurisdictions/NEW", { ...body, version: "v1" })).status).toBe(403);
  });

  it("answers a recording's history only to its owner acting with recording.audit.read, without transcript text", async () => {
    const judge = await session("judge-et");
    const jobs = await call(judge.token, "GET", "/api/v1/jobs");
    const id = jobs.body.jobs[0].job_id;
    const history = await call(judge.token, "GET", `/api/v1/jobs/${id}/history?page=1&page_size=2`);
    expect(history.status).toBe(200);
    expect(history.body.items).toHaveLength(2);
    expect(history.body.total).toBeGreaterThan(2);
    expect(Object.keys(history.body.items[0]).sort()).toEqual(["action", "actor_label", "actor_role", "id", "outcome", "timestamp"]);
    const other = await session("judge-iac");
    expect((await call(other.token, "GET", `/api/v1/jobs/${id}/history`)).status).toBe(404);
    const admin = await session("jadmin-iac");
    expect((await call(admin.token, "GET", `/api/v1/jobs/${id}/history`)).status).toBe(403);
  });
});

// Phase 7: each of these was checked against the real API (transcribe-api at 438a03a) and the mock
// was changed to answer the same.
describe("the mock API: refusals as the real API gives them", () => {
  const code = (r: { body: { detail?: { code?: string } } }) => r.body.detail?.code;

  it("lists the requestable roles with each public jurisdiction", async () => {
    const { token } = await session("no-role");
    const list = (await call(token, "GET", "/api/jurisdictions/public")).body;
    expect(list[0]).toEqual({ code: expect.any(String), name: expect.any(String), roles: ["Judge", "LegalTextManager"] });
  });

  it("lists only stored roles, in any combination of jurisdictions, with nothing derived (DIAAT-406)", async () => {
    const many = await session("many");
    const me = (await call(many.token, "GET", "/api/me/permissions")).body;
    expect(me.status).toBe("choose");
    expect(me.assignments.map((a: { jurisdiction: { code: string } | null; role: string }) => `${a.jurisdiction?.code}:${a.role}`)).toEqual([
      "IAC:Judge",
      "ET:Judge",
      "ET:LegalTextManager",
      "SSCS:JurisdictionAdministrator",
    ]);
    const admin = (await call((await session("jadmin-iac")).token, "GET", "/api/me/permissions")).body;
    expect(admin.assignments).toEqual([{ jurisdiction: { code: "IAC", name: "Immigration and Asylum Chamber" }, role: "JurisdictionAdministrator" }]);
    expect(admin.permissions).not.toContain("jurisdictions.manage");
    const legal = (await call((await session("legal-iac", "IAC:LegalTextManager")).token, "GET", "/api/me/permissions")).body;
    expect(legal.permissions).toContain("legal_text.manage");
    expect(legal.permissions).not.toContain("templates.manage");
    const boss = (await call((await session("jsuper")).token, "GET", "/api/me/permissions")).body;
    expect(boss.permissions).toContain("jurisdiction_admin.assign");
    expect(boss.permissions).toContain("accounts.manage");
    expect(boss.permissions).toContain("role_audit.read");
    for (const gone of ["users.manage", "access.approve", "templates.manage"]) {
      expect(boss.permissions).not.toContain(gone);
    }
  });

  it("takes an access request from a user who holds roles, but not for a role held there (409 already_assigned)", async () => {
    const { token } = await session("many", "ET:Judge");
    const held = await call(token, "POST", "/api/access-requests", { jurisdiction: "ET", roles: ["Judge"] });
    expect([held.status, code(held)]).toEqual([409, "already_assigned"]);
    const more = await call(token, "POST", "/api/access-requests", { jurisdiction: "IAC", roles: ["LegalTextManager"] });
    expect(more.status).toBe(201);
    await call(token, "POST", `/api/access-requests/${more.body.id}/withdraw`);
  });

  it("refuses an access request with duplicate_request, jurisdiction_not_found or roles_required", async () => {
    const { token } = await session("no-role");
    const ask = (jurisdiction: string, roles: string[]) =>
      call(token, "POST", "/api/access-requests", { jurisdiction, roles });
    expect((await ask("ET", ["LegalTextManager"])).status).toBe(201);
    const again = await ask("ET", ["LegalTextManager"]);
    expect([again.status, code(again)]).toEqual([409, "duplicate_request"]);
    const unknown = await ask("ZZ", ["Judge"]);
    expect([unknown.status, code(unknown)]).toEqual([404, "jurisdiction_not_found"]);
    const none = await ask("ET", []);
    expect([none.status, code(none)]).toEqual([400, "roles_required"]);
    const bad = await ask("ET", ["JurisdictionAdministrator"]);
    expect([bad.status, code(bad)]).toEqual([400, "role_not_requestable"]);
  });

  it("answers no_jurisdiction to a global role asking for a jurisdiction's material, context_required to no context", async () => {
    const boss = await session("jsuper");
    expect(code(await call(boss.token, "GET", "/api/jurisdictions/current"))).toBe("no_jurisdiction");
    // DIAAT-406: the in-jurisdiction wording route is gone; wording is edited under Jurisdictions.
    expect((await call(boss.token, "GET", "/api/jurisdictions/wording")).status).toBe(404);
    const sys = await session("sysadmin");
    expect(code(await call(sys.token, "GET", "/api/jurisdictions/current"))).toBe("permission_denied");
    expect(code(await call(sys.token, "GET", "/api/admin/role-history"))).toBe("permission_denied");
    // What a role has, asked for with no context at all: context_required, not permission_denied.
    const undecided = await session("multi");
    expect(code(await call(undecided.token, "GET", "/api/admin/role-history"))).toBe("context_required");
    const judge = await session("judge-et");
    expect(code(await call(judge.token, "GET", "/api/admin/role-history"))).toBe("permission_denied");
  });

  it("lists a system administrator's own context and grants its permissions only while acting in it (DIAAT-403)", async () => {
    const sys = await session("sysadmin");
    const me = (await call(sys.token, "GET", "/api/me/permissions")).body;
    expect(me.assignments).toEqual([{ jurisdiction: null, role: "SystemAdministrator" }]);
    expect(me.active).toEqual({ jurisdiction: null, role: "SystemAdministrator" });
    expect(me.permissions).toContain("feature_flags.manage");
    const judge = await session("judge-et");
    expect(code(await call(judge.token, "PUT", "/api/me/context", { jurisdiction: null, role: "SystemAdministrator" }))).toBe(
      "context_not_available"
    );
  });

  it("gives a system administrator switched to Judge a Judge's permissions only, and the system ones back as system administrator", async () => {
    const sys = await session("sysadmin");
    const boss = await session("jadmin-et");
    const given = await call(boss.token, "POST", "/api/admin/assignments", {
      user_id: sys.me.user.id,
      jurisdiction: "ET",
      role: "Judge",
    });
    expect(given.status).toBe(201);
    try {
      const asJudge = await session("sysadmin", "ET:Judge");
      const judgeMe = (await call(asJudge.token, "GET", "/api/me/permissions")).body;
      expect(judgeMe.active).toMatchObject({ role: "Judge" });
      expect(judgeMe.permissions).toContain("dictation.use");
      expect(judgeMe.permissions).not.toContain("feature_flags.manage");
      expect(judgeMe.permissions).not.toContain("admin.access");
      expect((await call(asJudge.token, "GET", "/api/admin/feature-flags")).status).toBe(403);

      const back = await call(asJudge.token, "PUT", "/api/me/context", { jurisdiction: null, role: "SystemAdministrator" });
      expect(back.status).toBe(200);
      expect(back.body.me.permissions).toContain("feature_flags.manage");
      expect(back.body.me.permissions).not.toContain("dictation.use");
      expect((await call(back.body.token, "GET", "/api/admin/feature-flags")).status).toBe(200);
    } finally {
      expect((await call(boss.token, "DELETE", `/api/admin/assignments/${given.body.id}`)).status).toBe(204);
    }
  });

  it("tells who the admin is, and lists roles only to those who may assign", async () => {
    const admin = await session("jadmin-iac");
    expect((await call(admin.token, "GET", "/api/admin/me")).body).toEqual({
      email: "jadmin-iac@localhost.test",
      role: "JurisdictionAdministrator",
      user_id: expect.any(String),
    });
    const judge = await session("judge-et");
    expect(code(await call(judge.token, "GET", "/api/admin/roles"))).toBe("permission_denied");
  });

  it("refuses dictation routes with dictation_disabled while the flag is off", async () => {
    const judge = await session("judge-et");
    const sys = await session("sysadmin");
    expect((await call(judge.token, "GET", "/api/transcriptions-metadata")).status).toBe(200);
    await call(sys.token, "PUT", "/api/admin/feature-flags/dictation_enabled", { value: false });
    const refused = await call(judge.token, "GET", "/api/transcriptions-metadata");
    expect([refused.status, code(refused)]).toEqual([403, "dictation_disabled"]);
    await call(sys.token, "PUT", "/api/admin/feature-flags/dictation_enabled", { value: true });
    expect((await call(judge.token, "GET", "/api/transcriptions-metadata")).status).toBe(200);
  });
});

describe("the mock API: the review-fix refusals (own_request, self-assignment, rename rule, 401 shape)", () => {
  const code = (r: { body?: { detail?: { code?: string } } }) => r.body?.detail?.code;

  it("lets you give yourself a role below your own only (DIAAT-403)", async () => {
    const admin = await session("jadmin-iac");
    const below = await call(admin.token, "POST", "/api/admin/assignments", {
      user_id: admin.me.user.id,
      jurisdiction: "IAC",
      role: "Judge",
    });
    expect(below.status).toBe(201);
    expect((await call(admin.token, "DELETE", `/api/admin/assignments/${below.body.id}`)).status).toBe(204);
    const same = await call(admin.token, "POST", "/api/admin/assignments", {
      user_id: admin.me.user.id,
      jurisdiction: "IAC",
      role: "JurisdictionAdministrator",
    });
    expect([same.status, code(same)]).toEqual([403, "assignment_not_allowed"]);
    const sys = await session("sysadmin");
    const mine = await call(sys.token, "POST", "/api/admin/assignments", {
      user_id: sys.me.user.id,
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
    expect(mine.status).toBe(201);
    await call(sys.token, "DELETE", `/api/admin/assignments/${mine.body.id}`);
  });

  it("refuses deciding your own access request (403 own_request), and lets another administrator", async () => {
    const admin = await session("jadmin-iac");
    // The administrator asks to be a judge in ET (any requestable role, anywhere) ...
    const made = await call(admin.token, "POST", "/api/access-requests", { jurisdiction: "IAC", roles: ["LegalTextManager"] });
    expect(made.status).toBe(201);
    // ... and cannot decide it.
    const own = await call(admin.token, "POST", `/api/admin/access-requests/${made.body.id}/approve`, { reason: null });
    expect([own.status, code(own)]).toEqual([403, "own_request"]);
    const other = await session("multi", "IAC:JurisdictionAdministrator");
    expect((await call(other.token, "POST", `/api/admin/access-requests/${made.body.id}/reject`, { reason: null })).status).toBe(200);
  });

  it("refuses a sixth pending request (409 too_many_pending_requests)", async () => {
    const { token } = await session("jadmin-et");
    const asks: [string, string[]][] = [
      ["ET", ["Judge"]],
      ["ET", ["LegalTextManager"]],
      ["ET", ["Judge", "LegalTextManager"]],
      ["IAC", ["Judge"]],
      ["IAC", ["LegalTextManager"]],
    ];
    for (const [jurisdiction, roles] of asks) {
      expect((await call(token, "POST", "/api/access-requests", { jurisdiction, roles })).status).toBe(201);
    }
    const sixth = await call(token, "POST", "/api/access-requests", { jurisdiction: "IAC", roles: ["Judge", "LegalTextManager"] });
    expect([sixth.status, code(sixth)]).toEqual([409, "too_many_pending_requests"]);
  });

  it("lets a super administrator change settings, name and enabled", async () => {
    const { token } = await session("jsuper");
    const current = (await call(token, "GET", "/api/admin/jurisdictions")).body.find(
      (j: { code: string }) => j.code === "SSCS"
    );
    const same = await call(token, "PUT", `/api/admin/jurisdictions/${current.code}`, {
      name: current.name,
      enabled: current.enabled,
      settings: current.settings,
      version: current.version,
    });
    expect(same.status).toBe(200);
    const renamed = await call(token, "PUT", `/api/admin/jurisdictions/${current.code}`, {
      name: "Another name",
      enabled: false,
      settings: current.settings,
      version: same.body.version,
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: "Another name", enabled: false });
    const back = await call(token, "PUT", `/api/admin/jurisdictions/${current.code}`, {
      name: current.name,
      enabled: true,
      settings: current.settings,
      version: renamed.body.version,
    });
    expect(back.status).toBe(200);
  });

  it("serves a jurisdiction's templates to its administrator only, in the jurisdiction they work in (DIAAT-406)", async () => {
    const admin = await session("jadmin-iac");
    expect((await call(admin.token, "GET", "/api/admin/jurisdictions/IAC/templates")).status).toBe(200);
    const elsewhere = await call(admin.token, "GET", "/api/admin/jurisdictions/ET/templates");
    expect([elsewhere.status, code(elsewhere)]).toEqual([403, "jurisdiction_not_in_scope"]);
    const legal = await session("legal-iac", "IAC:LegalTextManager");
    expect(code(await call(legal.token, "GET", "/api/admin/jurisdictions/IAC/templates"))).toBe("permission_denied");
    const boss = await session("jsuper");
    expect(code(await call(boss.token, "GET", "/api/admin/jurisdictions/IAC/templates"))).toBe("permission_denied");
  });

  it("answers a 401 as {code, message}", async () => {
    const none = await fetch(`${base}/api/me/permissions`);
    expect(none.status).toBe(401);
    expect((await none.json()).detail).toEqual({ code: "not_authenticated", message: expect.any(String) });
    const bad = await fetch(`${base}/api/me/permissions`, { headers: { Authorization: "Bearer nonsense" } });
    expect((await bad.json()).detail.code).toBe("invalid_token");
  });
});

// ---- the Templates screens' routes (DIAAT-563, templates-12) ---------------------------------
// Built to the contracts of the API units in specs/templates.md (3 to 10 and 32), not to the API
// code: the shapes and refusal texts the web units will meet.

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** An uncompressed zip: enough of a .docx for the mock to read its content controls. */
function zip(entries: [string, string][]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const data = Buffer.from(text);
    const nameBytes = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, nameBytes, data);
    central.push(entry, nameBytes);
    offset += local.length + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
type Control = { tag: string; kind?: "text" | "dropdown" | "date"; options?: string[]; shown?: string };
function docx(controls: Control[]): Buffer {
  const sdt = ({ tag, kind = "text", options = [], shown = "x" }: Control) =>
    `<w:sdt><w:sdtPr>${tag ? `<w:tag w:val="${tag}"/>` : ""}${
      kind === "dropdown"
        ? `<w:dropDownList>${options.map((o) => `<w:listItem w:displayText="${o}" w:value="${o}"/>`).join("")}</w:dropDownList>`
        : kind === "date"
          ? "<w:date/>"
          : ""
    }</w:sdtPr><w:sdtContent><w:r><w:t>${shown}</w:t></w:r></w:sdtContent></w:sdt>`;
  return zip([
    ["[Content_Types].xml", "<Types/>"],
    [
      "word/document.xml",
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>${controls.map(sdt).join("")}</w:p></w:body></w:document>`,
    ],
  ]);
}

describe("the mock API: the Templates screens' routes", () => {
  const T = "/api/admin/jurisdictions/IAC/templates";
  let token = "";
  beforeAll(async () => {
    token = (await session("jadmin-iac")).token;
  });

  /** A save or an upload goes as application/octet-stream, as the web sends it. */
  async function raw(method: string, path: string, body?: string | Buffer, headers: Record<string, string> = {}, who = token, origin = base) {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${who}`, "Content-Type": "application/octet-stream", ...headers },
      body: body === undefined ? undefined : typeof body === "string" ? body : new Uint8Array(body),
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString("utf8");
    let json: any;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    return { status: response.status, body: json, bytes, headers: response.headers };
  }
  const list = async () => (await call(token, "GET", T)).body as any[];
  const find = async (id: string) => (await list()).find((t) => t.id === id);
  const detailOf = (r: { body?: any }) => r.body?.detail;
  const codeOf = (r: { body?: any }) => r.body?.detail?.code;
  const sendSave = (record: any, change: Record<string, unknown> = {}, who = token, origin = base) =>
    raw(
      "PUT",
      `${T}/${record.id}`,
      JSON.stringify({
        name: record.name,
        service: record.service,
        fields: record.fields,
        stage: record.stage,
        version: record.version,
        ...change,
      }),
      {},
      who,
      origin
    );
  /** A draft copy of Decision and reasons (a template of our own to change). */
  async function copy(): Promise<any> {
    const made = await call(token, "POST", `${T}/from-base`, { template_id: "iac-dr" });
    expect(made.status).toBe(201);
    return made.body;
  }
  const signOff = { service_lead: "A. Lead (service lead)", confirmed: true };
  async function liveCopy(): Promise<any> {
    const draft = await copy();
    const live = await sendSave(draft, { stage: "live", sign_off: signOff });
    expect(live.status).toBe(200);
    return live.body;
  }

  it("seeds every template the accessibility scan visits, so it sees a loaded page and not 'Template not found' (a11y route list)", async () => {
    const seeded = new Set((await list()).map((t) => t.id));
    const scanned = A11Y_ROUTES.filter(
      (entry) => entry.persona === "jadmin-iac" && entry.route.startsWith("/admin/templates/:id")
    );
    expect(scanned.map((entry) => entry.route)).toEqual([
      "/admin/templates/:id",
      "/admin/templates/:id/fields",
      "/admin/templates/:id/preview",
      "/admin/templates/:id/publish",
    ]);
    for (const entry of scanned) {
      const id = decodeURIComponent(a11yPath(entry).split("/")[3] ?? "");
      expect(seeded.has(id), `${entry.route}: the sample "${id}" is not a template the mock seeds for IAC`).toBe(true);
    }
    // It is the Live one with every kind of field, which is the page worth scanning.
    expect((await find("iac-dr")).stage).toBe("live");
  });

  it("lists to the system administrator only the flags that can be set: the redesign (on by default), dictation and live translation", async () => {
    const sys = await session("sysadmin");
    const flags = (await call(sys.token, "GET", "/api/admin/feature-flags")).body.flags as { name: string; value: boolean }[];
    expect(flags.map((f) => f.name)).toEqual(["dictation_enabled", "redesign", "live_translation"]);
    expect(flags.find((f) => f.name === "redesign")).toMatchObject({ value: true });
    // the 16 that follow it cannot be set
    for (const name of [...PAGES, ...SIGN_OFF]) {
      expect((await call(sys.token, "PUT", `/api/admin/feature-flags/${name}`, { value: true })).status).toBe(404);
    }
  });

  it("serves live translation's languages and tickets to a judge, and refuses them with the flag off", async () => {
    const judge = await session("judge-iac");
    const languages = await call(judge.token, "GET", "/api/translation/languages");
    expect(languages.body.languages.map((l: { code: string }) => l.code)).toEqual(["sq", "ro", "pl", "ar", "ku"]);
    const ticket = await call(judge.token, "POST", "/api/translation/sessions", { language: "ar" });
    expect(ticket.status).toBe(200);
    expect(ticket.body).toMatchObject({ websocketPath: "/translation/ws", language: { code: "ar", rtl: true } });
    expect(ticket.body.ticket).toMatch(/^mock-ticket\./);
    expect((await call(judge.token, "POST", "/api/translation/sessions", { language: "xx" })).status).toBe(422);
    expect((await call((await session("jadmin-iac")).token, "GET", "/api/translation/languages")).status).toBe(403);

    const sys = await session("sysadmin");
    await call(sys.token, "PUT", "/api/admin/feature-flags/live_translation", { value: false });
    const off = await call(judge.token, "POST", "/api/translation/sessions", { language: "sq" });
    expect([off.status, off.body.detail.code]).toEqual([403, "translation_disabled"]);
    await call(sys.token, "PUT", "/api/admin/feature-flags/live_translation", { value: true });
  });

  it("serves templates_redesign and template_versioning from the redesign switch", async () => {
    const sys = await session("sysadmin");
    const judge = await session("judge-et");
    const body = (await call(judge.token, "GET", "/api/flags")).body;
    expect(body).toMatchObject({ templates_redesign: true, template_versioning: true });
    await call(sys.token, "PUT", "/api/admin/feature-flags/redesign", { value: false });
    try {
      expect((await call(judge.token, "GET", "/api/flags")).body).toMatchObject(flagsBody(false));
    } finally {
      await call(sys.token, "PUT", "/api/admin/feature-flags/redesign", { value: true });
    }
  });

  it("lists the persona's jurisdiction's templates by name, with the prototype's fixtures", async () => {
    const all = (await list()).filter((t) => ["iac-dr", "iac-cmd"].includes(t.id));
    expect(all.map((t) => t.name)).toEqual(["Case management directions", "Decision and reasons"]);
    const dr = all[1];
    expect(dr).toMatchObject({
      id: "iac-dr",
      stage: "live",
      service: "Protection appeals",
      file_name: "iac-decision-and-reasons-v4.docx",
      shared_as_base: true,
      started_from: null,
      version_number: 4,
      live_version: null,
      revision_stage: null,
      sign_off: { service_lead: "A. Whitmore (service lead)", signed_off_at: "2026-12-02T10:12:00.000Z" },
      updated_at: "2026-12-02T10:12:00.000Z",
      problems: [],
      problem_items: [],
      proposals: {},
    });
    expect(dr.version).toEqual(expect.any(String));
    // One field of each of the 11 types, in three groups.
    const types = new Set(dr.fields.map((f: { type: string }) => f.type));
    expect([...types].sort()).toEqual(
      ["date", "dictated", "dropdown", "from_list", "long_text", "multi_select", "number", "same_as", "text", "written", "yes_no"]
    );
    expect(new Set(dr.fields.map((f: { group?: string }) => f.group).filter(Boolean))).toEqual(new Set(["Case", "Parties", "Decision"]));
    expect(dr.fields.filter((f: { type: string }) => f.type === "dictated")).toHaveLength(3);
    const issues = dr.fields.find((f: { tag: string }) => f.tag === "LegalIssues");
    expect(issues).toMatchObject({ type: "multi_select", content_list: "legal-frameworks", print_as: "comma" });
    expect(dr.fields.find((f: { tag: string }) => f.tag === "NoticeText").rules).toHaveLength(3);
    expect(dr.fields.find((f: { tag: string }) => f.tag === "Appellant2")).toMatchObject({ type: "same_as", same_as: "Appellant" });
    expect(dr.boxes.find((b: { key: string }) => b.key === "CaseNumber")).toMatchObject({ kind: "text", count: 2 });
    // A field is stored without the settings it does not use.
    expect(dr.fields.find((f: { tag: string }) => f.tag === "CaseNumber")).not.toHaveProperty("rules");
  });

  it("gives the draft its two problems, in the API's words, and proposes a field for the box with none", async () => {
    const cmd = await find("iac-cmd");
    expect(cmd.stage).toBe("draft");
    expect(cmd.problems).toEqual([
      "The box “DirectionsDue” (DirectionsDue) has no field linked to it.",
      "“Hearing centre” needs at least one option, or a content list to choose from.",
    ]);
    expect(cmd.problem_items).toEqual([
      { tag: "DirectionsDue", setting: "field", message: cmd.problems[0] },
      { tag: "Centre", setting: "options", message: cmd.problems[1] },
    ]);
    expect(cmd.proposals).toEqual({ DirectionsDue: expect.objectContaining({ tag: "DirectionsDue", type: "date" }) });
  });

  it("shows each administrator their own jurisdiction's templates and the templates others share", async () => {
    const et = await session("jadmin-et");
    const own = await call(et.token, "GET", "/api/admin/jurisdictions/ET/templates");
    expect(own.body.map((t: { id: string }) => t.id)).toEqual(["et-1mj"]);
    const shared = (await call(token, "GET", "/api/admin/jurisdictions/IAC/base-templates")).body as {
      id: string;
      jurisdiction: string;
      jurisdiction_name: string;
      field_count: number;
    }[];
    // The live list offers every shared template, the jurisdiction's own included.
    expect(shared.map((s) => s.id)).toEqual(expect.arrayContaining(["et-1mj", "iac-dr"]));
    expect(shared.find((s) => s.id === "et-1mj")).toEqual({
      id: "et-1mj",
      name: "One-member judgment",
      service: "England and Wales",
      jurisdiction: "ET",
      jurisdiction_name: "Employment Tribunal",
      field_count: 7,
    });
    const lists = (await call(token, "GET", "/api/admin/jurisdictions/IAC/content-lists")).body;
    expect(lists.map((l: { id: string }) => l.id)).toEqual(["hearing-types", "legal-frameworks", "anonymity"]);
    expect(lists[1]).toMatchObject({ parts: [{ id: "content", kind: "long_text" }, { id: "issues", kind: "lines" }], items: expect.any(Array) });
    expect(lists[1].items[0]).toEqual({ id: "pn", title: "Asylum Post-NABA", retired: false });
    const notMine = await call(token, "GET", "/api/admin/jurisdictions/ET/content-lists");
    expect([notMine.status, codeOf(notMine)]).toEqual([403, "jurisdiction_not_in_scope"]);
    const judge = await session("judge-iac");
    expect(codeOf(await call(judge.token, "GET", "/api/admin/jurisdictions/IAC/base-templates"))).toBe("permission_denied");
  });

  it("starts a draft from a shared template, and says where it came from", async () => {
    const made = await call(token, "POST", `${T}/from-base`, { template_id: "et-1mj" });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      name: "One-member judgment",
      stage: "draft",
      sign_off: null,
      shared_as_base: false,
      started_from: { template_id: "et-1mj", name: "One-member judgment", jurisdiction: "ET", jurisdiction_name: "Employment Tribunal" },
    });
    const gone = await call(token, "POST", `${T}/from-base`, { template_id: "nothing" });
    expect([gone.status, gone.body.detail]).toEqual([404, "That template is no longer shared as a base."]);
  });

  describe("save", () => {
    it("takes the JSON as application/octet-stream and refuses a stale version", async () => {
      const draft = await copy();
      const saved = await sendSave(draft, { name: "Renamed", service: "A service" });
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ name: "Renamed", service: "A service", stage: "draft" });
      expect(saved.body.version).not.toBe(draft.version);
      const stale = await sendSave(draft, { name: "Again" });
      expect([stale.status, detailOf(stale)]).toEqual([
        409,
        { code: "edit_conflict", message: "The template was changed meanwhile. Reload it and make your change again." },
      ]);
      expect((await find(draft.id)).name).toBe("Renamed");
      // Another Content-Type is refused as the API refuses it.
      const wrong = await raw("PUT", `${T}/${draft.id}`, "{}", { "Content-Type": "text/plain" });
      expect(wrong.status).toBe(415);
      const empty = await sendSave(saved.body, { name: "  " });
      expect([empty.status, detailOf(empty)]).toEqual([400, "The template's name must be 1 to 200 characters."]);
      const missing = await raw("PUT", `${T}/${draft.id}`, JSON.stringify({ name: "x", fields: [] }));
      expect(missing.status).toBe(422);
      expect((await raw("PUT", `${T}/nothing`, "{}")).status).toBe(404);
    });

    it("keeps a Draft with problems and refuses Test and Live with the list of what is missing", async () => {
      const draft = await copy();
      const broken = draft.fields.map((f: { tag: string }) => (f.tag === "Appellant2" ? { ...f, same_as: "Nobody" } : f));
      const kept = await sendSave(draft, { fields: broken });
      expect(kept.status).toBe(200);
      expect(kept.body.problems).toEqual(["“Appellant’s name (notice of decision)” prints the same as Nobody, which is not a box of this template: choose another."]);
      expect(kept.body.problem_items).toEqual([expect.objectContaining({ tag: "Appellant2", setting: "same_as" })]);

      for (const stage of ["test", "live"]) {
        const refused = await sendSave(kept.body, { stage, sign_off: signOff });
        expect([refused.status, codeOf(refused)]).toEqual([400, "template_not_ready"]);
        expect(detailOf(refused)).toMatchObject({
          message: `The template cannot be saved yet. ${kept.body.problems[0]}`,
          problems: kept.body.problems,
          problem_items: kept.body.problem_items,
          proposals: {},
        });
      }
      expect((await find(draft.id)).stage).toBe("draft");
    });

    it("names the box that has no field and proposes one", async () => {
      const cmd = await find("iac-cmd");
      const refused = await sendSave(cmd, { stage: "test" });
      expect(codeOf(refused)).toBe("template_not_ready");
      expect(detailOf(refused).problems).toHaveLength(2);
      expect(detailOf(refused).proposals).toEqual({ DirectionsDue: expect.objectContaining({ type: "date" }) });
    });

    it("moves a template to Live only with the service lead's sign-off, and clears it on leaving Live", async () => {
      const draft = await copy();
      const without = await sendSave(draft, { stage: "live" });
      expect([without.status, codeOf(without)]).toEqual([400, "sign_off_required"]);
      expect(detailOf(without).message).toContain("service lead's sign-off");
      const unticked = await sendSave(draft, { stage: "live", sign_off: { service_lead: "A. Lead", confirmed: false } });
      expect(unticked.status).toBe(422);
      const live = await sendSave(draft, { stage: "live", sign_off: signOff });
      expect(live.body).toMatchObject({ stage: "live", enabled: true, sign_off: { service_lead: "A. Lead (service lead)" } });
      expect(live.body.sign_off.signed_off_at).toEqual(expect.any(String));
      // Saved again while Live, it asks for no new sign-off and keeps the one it has.
      const again = await sendSave(live.body, { name: "Live and renamed" });
      expect([again.status, again.body.sign_off.service_lead]).toEqual([200, "A. Lead (service lead)"]);
    });
  });

  describe("delete", () => {
    it("deletes a Draft only, and keeps the others with the API's message", async () => {
      const live = await liveCopy();
      const refused = await call(token, "DELETE", `${T}/${live.id}`);
      expect([refused.status, refused.body.detail]).toEqual([
        400,
        { code: "template_not_draft", message: `“${live.name}” can only be deleted while it is a draft. Move it to Draft first.` },
      ]);
      const draft = await copy();
      expect((await call(token, "DELETE", `${T}/${draft.id}`)).status).toBe(204);
      expect(await find(draft.id)).toBeUndefined();
      expect((await call(token, "DELETE", `${T}/${draft.id}`)).status).toBe(404);
    });
  });

  describe("the form, the preview and the preview blocks", () => {
    it("serves the judge's form: the asked boxes with their options, a Same as copy and the dictated sections", async () => {
      const form = (await call(token, "GET", `${T}/iac-dr/form`)).body;
      expect(form).toMatchObject({ id: "iac-dr", name: "Decision and reasons", service: "Protection appeals", revision: expect.any(String) });
      expect(form.sections).toEqual([
        { tag: "Background", label: "Background" },
        { tag: "Evidence", label: "The evidence" },
        { tag: "Findings", label: "Findings and reasons" },
      ]);
      const tags = form.fields.map((f: { tag: string }) => f.tag);
      expect(tags).not.toContain("Tribunal");
      expect(tags).not.toContain("HearingText");
      const byTag = (tag: string) => form.fields.find((f: { tag: string }) => f.tag === tag);
      expect(byTag("LegalIssues").options[0]).toEqual({ value: "pn", label: "Asylum Post-NABA" });
      expect(byTag("DocumentType").options).toEqual([{ value: "Decision", label: "Decision" }, { value: "Other", label: "Other" }]);
      expect(byTag("JudgeName")).toMatchObject({ prefill: "judge_name", group: "Case" });
      expect(byTag("Appellant2")).toMatchObject({ type: "text", same_as: "Appellant", required: false });
      expect((await call(token, "GET", `${T}/nothing/form`)).status).toBe(404);
    });

    it("makes a small .docx with a Content-Disposition, from the saved copy", async () => {
      const dr = await find("iac-dr");
      const made = await raw("POST", `${T}/iac-dr/preview`, JSON.stringify({ values: { CaseNumber: "PA/01234/2026", LegalIssues: ["pn", "a3"] }, version: dr.version }));
      expect(made.status).toBe(200);
      expect(made.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      expect(made.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''Preview%20-%20Decision%20and%20reasons.docx");
      expect(made.bytes.subarray(0, 2).toString()).toBe("PK");
      // It is a .docx of its own: the mock reads it back like any upload, and it holds the sample.
      expect(made.bytes.toString("latin1")).toContain("word/document.xml");
      expect(made.bytes.toString("utf8")).toContain("PA/01234/2026");
      // A content list's answers print as titles, not ids.
      expect(made.bytes.toString("utf8")).toContain("Asylum Post-NABA, Article 3 – Deliberate Harm");
      const stale = await raw("POST", `${T}/iac-dr/preview`, JSON.stringify({ values: {}, version: "old" }));
      expect([stale.status, codeOf(stale)]).toEqual([409, "edit_conflict"]);
    });

    it("refuses a preview while a box has no field, in plain words with the problems", async () => {
      const cmd = await find("iac-cmd");
      const refused = await raw("POST", `${T}/iac-cmd/preview`, JSON.stringify({ values: {}, version: cmd.version }));
      expect([refused.status, codeOf(refused)]).toEqual([400, "template_not_ready"]);
      expect(detailOf(refused).message).toMatch(/^The template cannot be previewed yet\. /);
      expect(detailOf(refused).problems).toEqual(cmd.problems);
    });

    it("gives the document as blocks, dictated sections marked", async () => {
      const dr = await find("iac-dr");
      const blocks = await raw("POST", `${T}/iac-dr/preview-blocks`, JSON.stringify({ values: { CaseNumber: "PA/1", Outcome: "Allowed", Appellant: "A. Name" }, version: dr.version }));
      expect(blocks.status).toBe(200);
      expect(blocks.body.dictated_tags).toEqual(["Background", "Evidence", "Findings"]);
      expect(blocks.body.blocks[0]).toEqual({ kind: "heading", level: 1, text: "Decision and reasons" });
      const text = blocks.body.blocks.map((b: { text: string }) => b.text);
      expect(text).toContain("Appeal number: PA/1");
      expect(text).toContain("The appeal of A. Name is allowed.");
      const listed = await raw("POST", `${T}/iac-dr/preview-blocks`, JSON.stringify({ values: { HearingType: "f2f", Anonymity: "made" }, version: dr.version }));
      const titles = listed.body.blocks.map((b: { text: string }) => b.text).join("\n");
      expect(titles).not.toMatch(/Hearing type: f2f|Anonymity order: made/);
      expect(titles).toMatch(/Hearing type: \S/);
      expect(text).toContain("This is where the judge's dictation for “Background” goes.");
      // The block is marked and names its section, as the real API's is (the Preview step reads both).
      expect(blocks.body.blocks.find((b: { dictated?: boolean; tag?: string }) => b.dictated && b.tag === "Background")).toBeTruthy();
      // A box left empty is left out, as the .docx leaves its line out.
      expect(text.some((t: string) => t.startsWith("Hearing date"))).toBe(false);
      const stale = await raw("POST", `${T}/iac-dr/preview-blocks`, JSON.stringify({ values: {}, version: "old" }));
      expect(codeOf(stale)).toBe("edit_conflict");
      const cmd = await find("iac-cmd");
      expect(codeOf(await raw("POST", `${T}/iac-cmd/preview-blocks`, JSON.stringify({ values: {}, version: cmd.version })))).toBe("template_not_ready");
    });
  });

  describe("inspect and upload", () => {
    const upload = (file: Buffer | string, name: string, headers: Record<string, string> = {}, path = `${T}/inspect`) =>
      raw("POST", path, file, { "X-Upload-Filename": encodeURIComponent(name), ...headers });
    const good = () =>
      docx([
        { tag: "CaseNumber" },
        { tag: "CaseNumber" },
        { tag: "Centre", kind: "dropdown", options: ["Taylor House", "Field House"] },
        { tag: "HearingDate", kind: "date" },
        { tag: "Background" },
      ]);

    it("reports what a file holds and creates nothing", async () => {
      const before = (await list()).length;
      const report = await upload(good(), "Directions v2.docx");
      expect(report.status).toBe(200);
      expect(report.body).toMatchObject({
        file_name: "Directions v2.docx",
        size: good().length,
        name_suggestion: "Directions v2",
        counts: { text: 2, dropdown: 1, date: 1 },
      });
      expect(report.body.boxes).toEqual([
        { key: "CaseNumber", label: "CaseNumber", kind: "text", count: 2 },
        { key: "Centre", label: "Centre", kind: "dropdown", count: 1 },
        { key: "HearingDate", label: "HearingDate", kind: "date", count: 1 },
        { key: "Background", label: "Background", kind: "text", count: 1 },
      ]);
      expect(report.body.proposals.Centre).toMatchObject({ type: "dropdown", options: ["Taylor House", "Field House"] });
      expect(report.body.proposals.HearingDate.type).toBe("date");
      expect(report.body.proposals.Background.type).toBe("dictated");
      expect((await list()).length).toBe(before);
    });

    it("refuses a file BenchNotes cannot use with the API's texts, creating nothing", async () => {
      const before = (await list()).length;
      const refusal = async (r: Promise<{ status: number; body?: any }>) => {
        const out = await r;
        return [out.status, out.body?.detail];
      };
      expect(await refusal(upload(good(), "notes.pdf"))).toEqual([400, "Upload a Word document (.docx)."]);
      expect(await refusal(upload(Buffer.alloc(0), "empty.docx"))).toEqual([400, "The file is empty."]);
      expect(await refusal(upload("not a zip at all", "plain.docx"))).toEqual([400, "This is not a Word document (.docx)."]);
      expect(await refusal(upload(docx([]), "none.docx"))).toEqual([400, "The document has no fill-in boxes (content controls)."]);
      expect(await refusal(upload(docx([{ tag: "", shown: "Name here" }]), "untagged.docx"))).toEqual([
        400,
        "A fill-in box has no tag or title (it shows “Name here”). Give it a tag in Word.",
      ]);
      expect(await refusal(upload(Buffer.alloc(2 * 1024 * 1024 + 1), "big.docx"))).toEqual([413, "The file is larger than 2 MB."]);
      expect(await refusal(upload(good(), "ok.docx", { "Content-Type": "text/plain" }))).toEqual([415, "Send the file as application/octet-stream."]);
      expect((await list()).length).toBe(before);
    });

    it("creates with the name and service from the headers, URL-encoded, and refuses a name in use", async () => {
      const name = "Décision et motifs – “final”";
      const made = await upload(good(), "any.docx", { "X-Template-Name": encodeURIComponent(name), "X-Template-Service": encodeURIComponent("Appeals & more") }, T);
      expect(made.status).toBe(201);
      expect(made.body).toMatchObject({ name, service: "Appeals & more", file_name: "any.docx", stage: "draft", started_from: null });
      expect(made.body.fields.map((f: { tag: string; type: string }) => [f.tag, f.type])).toEqual([
        ["CaseNumber", "text"],
        ["Centre", "dropdown"],
        ["HearingDate", "date"],
        ["Background", "dictated"],
      ]);
      expect(made.body.problems).toEqual([]);
      const again = await upload(good(), "any.docx", { "X-Template-Name": encodeURIComponent(name) }, T);
      expect([again.status, again.body.detail]).toEqual([400, `There is already a template called “${name}” in this jurisdiction.`]);
      const blank = await upload(good(), "any.docx", { "X-Template-Name": "%20" }, T);
      expect(blank.status).toBe(400);
    });

    it("names a template by its file when none is given, and adds a number when that name is taken", async () => {
      const first = await upload(good(), "Auto named.docx", {}, T);
      const second = await upload(good(), "Auto named.docx", {}, T);
      expect([first.status, first.body.name, second.body.name]).toEqual([201, "Auto named", "Auto named (2)"]);
    });

    it("takes a new file for a template, keeping its fields for the boxes that remain", async () => {
      const made = await upload(good(), "replace-me.docx", { "X-Template-Name": "To replace" }, T);
      const newer = docx([{ tag: "CaseNumber" }, { tag: "Background" }, { tag: "Extra" }]);
      const stale = await upload(newer, "replace-me-v2.docx", {}, `${T}?replace=${made.body.id}&version=old`);
      expect(codeOf(stale)).toBe("edit_conflict");
      const replaced = await upload(newer, "replace-me-v2.docx", {}, `${T}?${new URLSearchParams({ replace: made.body.id, version: made.body.version })}`);
      expect(replaced.status).toBe(200);
      expect(replaced.body.file_name).toBe("replace-me-v2.docx");
      expect(replaced.body.fields.map((f: { tag: string }) => f.tag)).toEqual(["CaseNumber", "Background"]);
      expect(replaced.body.problems).toEqual(["The box “Extra” (Extra) has no field linked to it."]);
      expect(replaced.body.proposals).toEqual({ Extra: expect.objectContaining({ tag: "Extra", type: "text" }) });
      expect(replaced.body.stage).toBe("draft");
    });
  });

  describe("history", () => {
    it("lists the four seeded versions of Decision and reasons, newest first, with what each changed", async () => {
      const history = (await call(token, "GET", `${T}/iac-dr/history`)).body.versions as any[];
      expect(history.map((v) => v.number)).toEqual([4, 3, 2, 1]);
      expect(history[0]).toMatchObject({
        saved_at: "2026-12-02T10:12:00.000Z",
        saved_by: { name: "R. Lindqvist" },
        restored_from: null,
        first: false,
        content_as_now: true,
      });
      expect(history[0].changes).toEqual([
        { setting: "stage", before: "test", after: "live" },
        { setting: "signed_off_by", before: null, after: "A. Whitmore (service lead)" },
      ]);
      expect(history[3]).toMatchObject({ first: true, changes: [], content_as_now: false });
      // Version 3 added the field for the box Interpreter; version 2 was a new file.
      expect(history[1].changes.map((c: { setting: string }) => c.setting)).toEqual(expect.arrayContaining(["field_order", "fields.Interpreter.label"]));
      expect(history[2].changes.map((c: { setting: string }) => c.setting)).toContain("file");
    });

    it("goes back to an earlier version as a new one, and refuses a stale token", async () => {
      const draft = await copy();
      const renamed = await sendSave(draft, { name: "Second name" });
      const history = (await call(token, "GET", `${T}/${draft.id}/history`)).body.versions as any[];
      expect(history.map((v) => v.number)).toEqual([2, 1]);
      const stale = await call(token, "POST", `${T}/${draft.id}/history/1/restore`, { version: draft.version });
      expect(codeOf(stale)).toBe("edit_conflict");
      const back = await call(token, "POST", `${T}/${draft.id}/history/1/restore`, { version: renamed.body.version });
      expect(back.status).toBe(200);
      expect(back.body.name).toBe(draft.name);
      const after = (await call(token, "GET", `${T}/${draft.id}/history`)).body.versions as any[];
      expect(after[0]).toMatchObject({ number: 3, restored_from: 1, content_as_now: true });
      expect((await call(token, "POST", `${T}/${draft.id}/history/9/restore`, { version: back.body.version })).status).toBe(404);
    });
  });

  describe("versions in progress (template_versioning)", () => {
    it("starts a version on a save of a Live template, leaves its stage alone, and refuses a stage move", async () => {
      const live = await liveCopy();
      const started = await sendSave(live, { name: "Version two" });
      expect(started.status).toBe(200);
      expect(started.body).toMatchObject({ stage: "live", live_version: live.version_number, revision_stage: "draft", name: "Version two", version_number: live.version_number + 1 });
      expect(started.body.sign_off.service_lead).toBe("A. Lead (service lead)");
      // The save the web always sends: the stage unchanged is accepted; a different one is not.
      expect((await sendSave(started.body, { name: "Version two b" })).status).toBe(200);
      const current = await find(live.id);
      const moved = await sendSave(current, { stage: "test" });
      expect([moved.status, moved.body.detail]).toEqual([
        400,
        { code: "version_in_progress", message: `Discard version ${current.version_number} or publish it first.` },
      ]);
      const deleted = await call(token, "DELETE", `${T}/${live.id}`);
      expect(deleted.body.detail.message).toBe(
        `“Version two b” has a version in progress. Discard it, then move the template to Draft, then delete it.`
      );
    });

    it("refuses a delete with the version-in-progress message first, then the plain Draft one once it is discarded", async () => {
      const live = await liveCopy();
      const started = (await sendSave(live, { name: "In progress" })).body;
      const refused = await call(token, "DELETE", `${T}/${live.id}`);
      expect([refused.status, refused.body.detail]).toEqual([
        400,
        { code: "template_not_draft", message: "“In progress” has a version in progress. Discard it, then move the template to Draft, then delete it." },
      ]);
      const discarded = await call(token, "POST", `${T}/${live.id}/revision/discard`, { version: started.version });
      expect(discarded.status).toBe(200);
      const plain = await call(token, "DELETE", `${T}/${live.id}`);
      expect(plain.body.detail.message).toBe(`“${live.name}” can only be deleted while it is a draft. Move it to Draft first.`);
    });

    it("moves the version through Test and publishes it with a sign-off and no problems", async () => {
      const live = await liveCopy();
      const started = (await sendSave(live, { name: "New wording" })).body;
      const test = await sendSave(started, { revision_stage: "test" });
      expect(test.body).toMatchObject({ stage: "live", revision_stage: "test", live_version: live.version_number });
      // Each stage move is a numbered version, carrying the version's stage and the live version it started from.
      expect(test.body.version_number).toBe(started.version_number + 1);
      const trail = (await call(token, "GET", `${T}/${live.id}/history`)).body.versions as any[];
      expect(trail[0].changes).toEqual(expect.arrayContaining([{ setting: "stage", before: "draft", after: "test" }]));
      expect(trail[1].changes).toEqual(expect.arrayContaining([{ setting: "stage", before: "live", after: "draft" }]));
      const unsigned = await sendSave(test.body, { revision_stage: "live" });
      expect([unsigned.status, codeOf(unsigned)]).toEqual([400, "sign_off_required"]);
      const broken = test.body.fields.map((f: { tag: string }) => (f.tag === "Appellant2" ? { ...f, same_as: "Nobody" } : f));
      const withProblems = await sendSave(test.body, { revision_stage: "live", fields: broken, sign_off: signOff });
      expect(codeOf(withProblems)).toBe("template_not_ready");
      const published = await sendSave(test.body, { revision_stage: "live", sign_off: { service_lead: "B. Second (service lead)", confirmed: true } });
      expect(published.body).toMatchObject({ stage: "live", live_version: null, revision_stage: null, name: "New wording", sign_off: { service_lead: "B. Second (service lead)" } });
      expect(published.body.version_number).toBeGreaterThan(test.body.version_number);
    });

    it("discards a version, putting the live content back as a new version, and refuses when none is in progress", async () => {
      const live = await liveCopy();
      const none = await call(token, "POST", `${T}/${live.id}/revision/discard`, { version: live.version });
      expect([none.status, codeOf(none)]).toEqual([409, "edit_conflict"]);
      const started = (await sendSave(live, { name: "Unwanted" })).body;
      const stale = await call(token, "POST", `${T}/${live.id}/revision/discard`, { version: live.version });
      expect(codeOf(stale)).toBe("edit_conflict");
      const discarded = await call(token, "POST", `${T}/${live.id}/revision/discard`, { version: started.version });
      expect(discarded.status).toBe(200);
      expect(discarded.body).toMatchObject({ name: live.name, stage: "live", live_version: null, revision_stage: null });
      expect(discarded.body.version_number).toBeGreaterThan(started.version_number);
    });

    it("lets Go back start a Draft version from an earlier version that has problems", async () => {
      const live = await liveCopy();
      const broken = live.fields.map((f: { tag: string }) => (f.tag === "Appellant2" ? { ...f, same_as: "Nobody" } : f));
      const started = await sendSave(live, { fields: broken });
      expect(started.body).toMatchObject({ stage: "live", revision_stage: "draft" });
      expect(started.body.problems.length).toBeGreaterThan(0);
      const discarded = (await call(token, "POST", `${T}/${live.id}/revision/discard`, { version: started.body.version })).body;
      const back = await call(token, "POST", `${T}/${live.id}/history/${started.body.version_number}/restore`, { version: discarded.version });
      expect(back.status).toBe(200);
      expect(back.body).toMatchObject({ stage: "live", revision_stage: "draft", live_version: discarded.version_number });
      expect(back.body.problems.length).toBeGreaterThan(0);
    });

    it("starts a Draft version on Go back for a Live template", async () => {
      const live = await liveCopy();
      const changed = (await sendSave(live, { name: "Changed" })).body;
      const published = (await sendSave(changed, { revision_stage: "live", sign_off: signOff })).body;
      const back = await call(token, "POST", `${T}/${live.id}/history/${live.version_number}/restore`, { version: published.version });
      expect(back.body).toMatchObject({ name: live.name, stage: "live", revision_stage: "draft", live_version: published.version_number });
    });
  });

  describe("a malformed jurisdiction code", () => {
    it("is refused as a bad request and leaves the server running", async () => {
      const bad = await raw("GET", "/api/admin/jurisdictions/%E0%A4%A/templates");
      expect(bad.status).toBe(400);
      expect((await call(token, "GET", T)).status).toBe(200);
    });
  });

  describe("with the redesign off (the API the old editor talks to)", () => {
    let old: ChildProcess;
    let origin = "";
    let oldToken = "";
    beforeAll(async () => {
      const port = await freePort();
      origin = `http://127.0.0.1:${port}`;
      old = spawn(process.execPath, [join(__dirname, "../../scripts/dev-mock-api.mjs")], {
        env: { ...process.env, PORT: String(port), MOCK_REDESIGN: "false", MOCK_TEMPLATE_VERSIONING: "false" },
        stdio: ["ignore", "pipe", "inherit"],
      });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("mock did not start")), 10_000);
        old.stdout?.on("data", (chunk: Buffer) => {
          if (String(chunk).includes("dev mock API")) {
            clearTimeout(timer);
            resolve();
          }
        });
      });
      const response = await fetch(`${origin}/api/auth/session`, { method: "POST", headers: { "X-Dev-Persona": "jadmin-iac" } });
      oldToken = ((await response.json()) as { token: string }).token;
    });
    afterAll(() => {
      old.kill();
    });

    it("reports the redesign and every flag that follows it off", async () => {
      const response = await fetch(`${origin}/api/flags`, { headers: { Authorization: `Bearer ${oldToken}` } });
      expect(await response.json()).toEqual(flagsBody(false));
    });

    it("refuses a Draft with problems, and deletes a Live template as it did", async () => {
      const get = await raw("GET", T, undefined, {}, oldToken, origin);
      const cmd = get.body.find((t: { id: string }) => t.id === "iac-cmd");
      const refused = await sendSave(cmd, { name: "Draft with problems" }, oldToken, origin);
      expect([refused.status, codeOf(refused)]).toEqual([400, "template_not_ready"]);
      const dr = get.body.find((t: { id: string }) => t.id === "iac-dr");
      const removed = await raw("DELETE", `${T}/iac-dr`, undefined, {}, oldToken, origin);
      expect(removed.status).toBe(204);
      expect(dr.stage).toBe("live");
    });

    it("saves a Live template in place, with no version started", async () => {
      const base = await raw("POST", `${T}/from-base`, JSON.stringify({ template_id: "et-1mj" }), {}, oldToken, origin);
      const live = await sendSave(base.body, { stage: "live", sign_off: signOff }, oldToken, origin);
      expect(live.body.stage).toBe("live");
      const changed = await sendSave(live.body, { name: "Changed in place" }, oldToken, origin);
      expect(changed.body).toMatchObject({ name: "Changed in place", live_version: null, revision_stage: null });
    });
  });

  it("keeps the other admin screens' routes where they were", async () => {
    // A path under /templates that is not one of the screens' routes is not served.
    const unknown = await call(token, "GET", `${T}/iac-dr`);
    expect(codeOf(unknown)).toBe("mock_not_implemented");
    expect((await call(token, "GET", "/api/admin/jurisdictions/wording-keys")).status).toBe(403);
  });
});

// DIAAT-562 (decision-10-web-client): the Decision tab's document, served from the fixtures the unit
// tests use, to the contract of specs/decision-ask.md 2.2.
describe("the mock API: the decision documents", () => {
  let judge: { token: string };

  async function send(token: string, method: string, path: string, body?: unknown, type = "application/octet-stream") {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": type }) },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }
  // The Decision tab is not settable in the app (the real API: its setting AND the redesign), so "on" is a second mock
  // started with MOCK_DECISION_TAB=true; setFlag(true) points the calls at it, setFlag(false) back at the default mock.
  let defaultBase = "";
  let tabOn: { origin: string; child: ChildProcess };
  const setFlag = async (value: boolean) => {
    base = value ? tabOn.origin : defaultBase;
    judge = await session("judge-iac");
  };

  beforeAll(async () => {
    defaultBase = base;
    tabOn = await startMock({ MOCK_DECISION_TAB: "true" });
    await setFlag(false);
  });
  afterAll(() => {
    base = defaultBase;
    tabOn.child.kill();
  });

  it("is off by default: the flag is false and every decision route is 404 decision_tab_off", async () => {
    await setFlag(false);
    expect((await call(judge.token, "GET", "/api/flags")).body.decision_tab).toBe(false);
    const preview = await send(judge.token, "POST", "/api/decisions/preview", { template_id: FIXTURE_TEMPLATE_ID });
    expect(preview.status).toBe(404);
    expect(preview.body.detail.code).toBe("decision_tab_off");
    const read = await send(judge.token, "GET", `/api/decisions/${FIXTURE_HEARING_IDS.complete}`);
    expect(read.body.detail.code).toBe("decision_tab_off");
  });

  it("gives hearing.own to a Judge only", async () => {
    await setFlag(true);
    expect((await call(judge.token, "GET", "/api/me/permissions")).body.permissions).toContain("hearing.own");
    const admin = await session("jadmin-iac");
    const refused = await send(admin.token, "GET", `/api/decisions/${FIXTURE_HEARING_IDS.complete}`);
    expect(refused.status).toBe(403);
    expect(refused.body.detail.code).toBe("permission_denied");
  });

  it("serves the fixture of each hearing, and 404 for any other", async () => {
    await setFlag(true);
    const read = (id: string) => send(judge.token, "GET", `/api/decisions/${id}`);
    expect((await read(FIXTURE_HEARING_IDS.complete)).body).toEqual(completeDocument());
    expect((await read(FIXTURE_HEARING_IDS.incomplete)).body).toEqual(incompleteDocument());
    expect((await read(FIXTURE_HEARING_IDS.issued)).body).toEqual(issuedDocument());
    expect((await read(FIXTURE_HEARING_IDS.twoDay)).body).toEqual(twoDayDocument());
    const missing = await read("7a1e0000-0000-4000-8000-0000000000ff");
    expect(missing.status).toBe(404);
    expect(missing.body.detail.code).toBe("hearing_not_found");
  });

  it("previews: no appellant gives the incomplete document, an appellant the complete one with it printed", async () => {
    await setFlag(true);
    const none = await send(judge.token, "POST", "/api/decisions/preview", { template_id: FIXTURE_TEMPLATE_ID, values: {} });
    expect(none.status).toBe(200);
    expect(none.body).toEqual(incompleteDocument());
    const given = await send(judge.token, "POST", "/api/decisions/preview", {
      template_id: FIXTURE_TEMPLATE_ID,
      values: { Appellant: "  Mr Test Person " },
    });
    expect(given.body.gaps).toEqual([]);
    expect(given.body.state).toBe("none");
    expect(given.body.blocks.Appellant.paragraphs).toEqual([{ text: "Mr Test Person" }]);
  });

  it("takes octet-stream and json bodies and refuses any other type (415), as the real routes do", async () => {
    await setFlag(true);
    const body = { template_id: FIXTURE_TEMPLATE_ID, values: {} };
    expect((await send(judge.token, "POST", "/api/decisions/preview", body, "application/octet-stream")).status).toBe(200);
    expect((await send(judge.token, "POST", "/api/decisions/preview", body, "application/json")).status).toBe(200);
    const text = await send(judge.token, "POST", "/api/decisions/preview", body, "text/plain");
    expect(text.status).toBe(415);
  });

  it("refuses an unknown template (404), no template id and answers that are not an object", async () => {
    await setFlag(true);
    const unknown = await send(judge.token, "POST", "/api/decisions/preview", { template_id: "11111111-1111-4111-8111-111111111111" });
    expect(unknown.status).toBe(404);
    expect(unknown.body.detail.code).toBe("template_not_available");
    expect((await send(judge.token, "POST", "/api/decisions/preview", { values: {} })).status).toBe(422);
    expect((await send(judge.token, "POST", "/api/decisions/preview", "not json")).status).toBe(422);
    const bad = await send(judge.token, "POST", "/api/decisions/preview", { template_id: FIXTURE_TEMPLATE_ID, values: ["x"] });
    expect(bad.status).toBe(400);
    expect(bad.body.detail.code).toBe("template_values_invalid");
  });

  it("does not implement the routes of the later units", async () => {
    await setFlag(true);
    const put = await send(judge.token, "PUT", `/api/decisions/${FIXTURE_HEARING_IDS.complete}`, "");
    expect(put.status).toBe(404);
    expect(put.body.detail.code).toBe("mock_not_implemented");
  });
});
