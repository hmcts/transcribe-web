#!/usr/bin/env node
/**
 * A tiny stand-in for transcribe-api, for local development and for checking
 * the web app against the authorisation contract (DIAAT-373) without the real
 * API. DEVELOPMENT ONLY: it signs nothing, stores nothing on disk and trusts
 * every caller. Never deploy it and never point a real environment at it.
 *
 * It implements the contract (authz-contract.md, section 3) for the ten local
 * personas (section 4), with in-memory state that lasts until it is restarted, so
 * every admin screen can be driven end to end:
 *
 *   POST   /api/auth/session            X-Dev-Persona, or Bearer mock-entra:<persona>
 *   GET    /api/me/permissions          PUT /api/me/context
 *   DELETE /api/me/jurisdictions/{code}
 *   GET    /api/jurisdictions/public    GET /api/jurisdictions/current (see Amendments)
 *   POST   /api/access-requests, GET /api/access-requests/mine, POST .../{id}/withdraw
 *   GET    /api/flags                   (dictation_enabled, redesign and the 16 flags that follow it)
 *   GET    /api/admin/roles
 *   GET    /api/admin/users             POST /api/admin/assignments
 *   DELETE /api/admin/assignments/{id}  POST /api/admin/users/{id}/deactivate|reactivate
 *   GET    /api/admin/role-history
 *   GET    /api/admin/access-requests?status=pending
 *   POST   /api/admin/access-requests/{id}/approve|reject
 *   GET    /api/admin/jurisdictions     PUT /api/admin/jurisdictions/{code}
 *   GET    /api/admin/jurisdictions/wording-keys
 *   /api/admin/jurisdictions/{code}/templates, .../content-lists, .../base-templates: the
 *          Templates screens' routes (list, upload, inspect, save, delete, form, preview,
 *          preview-blocks, history, restore, discard, from-base), in scripts/dev-mock-templates.mjs,
 *          with Decision and reasons, Case management directions (IAC) and a shared ET template.
 *          MOCK_REDESIGN (default true) is the one redesign switch; MOCK_TEMPLATE_VERSIONING (default true),
 *          MOCK_HEARING_RECORDS, MOCK_UNION_ROLES, MOCK_HEARING_DRAFT_ROUTES, MOCK_TRANSCRIPT_EXPORT, MOCK_DECISION_TAB and
 *          MOCK_HEARING_ASSISTANT (default false) are the settings of the seven flags that need a sign-off, each on only
 *          while the redesign is.
 *   GET    /api/admin/feature-flags     PUT /api/admin/feature-flags/{name}
 *   GET    /api/translation/languages   POST /api/translation/sessions   (live translation; `live_translation` is
 *          on unless MOCK_LIVE_TRANSLATION=false. The ticket works with scripts/dev-mock-translation.mjs on :8001)
 *   GET    /api/admin/feedback          (none kept)
 *   GET    /api/v1/jobs, /api/v1/jobs/{id}, /api/v1/jobs/{id}/history   (two seeded recordings)
 *   POST   /api/decisions/preview, GET /api/decisions/{hearing}   (the Decision tab's document, from the fixtures
 *          of tests/fixtures/decision-documents.json, in scripts/dev-mock-decision.mjs; needs MOCK_DECISION_TAB=true)
 *   GET    /api/admin/me, /api/templates, /api/transcriptions-metadata (empty; 403 dictation_disabled
 *          with the flag off)
 *
 * Checked against the real API (phase 7): response shapes, status codes and refusal codes of the
 * endpoints above match it, except that this mock keeps its state in memory, signs nothing, and
 * does not implement the rest of the API (dictation, uploads, document content...: 404
 * `mock_not_implemented`).
 *
 * The assignment rules of section 1 are enforced as the real API will (DIAAT-406): a
 * jurisdiction administrator assigns Judge and LegalTextManager in the active
 * jurisdiction only; a super administrator assigns JurisdictionAdministrator, in any
 * jurisdiction; the system administrator assigns JurisdictionSuperAdministrator only.
 * Giving or removing a role for yourself follows the same rules as for anyone (a super
 * administrator may appoint and remove themselves as a jurisdiction administrator);
 * nobody deactivates themselves, and nobody grants SystemAdministrator. A jurisdiction
 * administrator's Judge and LegalTextManager roles are stored assignments like anyone's,
 * never derived from the administrator role. The super administrator (accounts.manage)
 * deactivates and reactivates any account but its own, and reads the role history of
 * every jurisdiction; a jurisdiction administrator deactivates only people whose every
 * role is Judge or LegalTextManager in its jurisdiction, and reads its own history.
 * Nobody deactivates or reactivates a SystemAdministrator, though the user list does
 * not mark one (DIAAT-407). Acting as SystemAdministrator nobody asks for access.
 * The role history takes `user=<id>` for the changes made to one person.
 *
 * "Tokens" are `mock.<base64url JSON>`: the claims of section 2, unsigned. As in
 * the real API, what a token may do is what it carried when it was minted: a role
 * given or removed reaches the user at their next mint. Run with a short lifetime
 * to see that quickly:
 *
 *   node scripts/dev-mock-api.mjs                       # http://127.0.0.1:8000
 *   PORT=8001 node scripts/dev-mock-api.mjs
 *   APP_JWT_TTL_SECONDS=75 node scripts/dev-mock-api.mjs   # the web re-mints 60 s before expiry
 *
 * Advisory headers are checked as the real API does: X-Jurisdiction / X-Role
 * that differ from the token's context answer 409 context_changed. Every route
 * other than the no-context ones answers 403 context_required without a context.
 *
 * Seeded so the screens have something to show: two pending access requests (their
 * ids are printed at start-up, for `/admin?tab=approvals&request=<id>`), a little role
 * history, and one recording each for judge-et and judge-iac with an audit history.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createDecisionMock, DECISION_MOCK_HEARINGS } from "./dev-mock-decision.mjs";
import { createTemplatesMock } from "./dev-mock-templates.mjs";

const PORT = Number(process.env.PORT ?? 8000);
const TTL_SECONDS = Number(process.env.APP_JWT_TTL_SECONDS ?? 300);

// ---- reference data ----------------------------------------------------------
const ET = { code: "ET", name: "Employment Tribunal" };
const IAC = { code: "IAC", name: "Immigration and Asylum Chamber" };
const SSCS = { code: "SSCS", name: "Social Security and Child Support" };

/** Jurisdiction records. `version` changes on every save (a stale save is a 409). */
const jurisdictions = [
  { ...ET, enabled: true, template: null, hearing_recordings: true, wording: {}, version: "v1" },
  { ...IAC, enabled: true, template: "iac_decision", hearing_recordings: true, wording: {}, version: "v1" },
  { ...SSCS, enabled: true, template: null, hearing_recordings: false, wording: {}, version: "v1" },
];
const refOf = (code) => {
  const j = jurisdictions.find((x) => x.code === code);
  return j ? { code: j.code, name: j.name } : null;
};

// The contract's role map (section 1, as DIAAT-406 changed it). Mock copy: the real API owns it.
const BASIC = ["app.access", "context.switch", "access.request"];
const JUDGE = [...BASIC, "translation.use", "dictation.use", "recording.upload", "recording.own", "documents.export", "recording.audit.read", "document_content.read", "hearing.own"];
const LEGAL = [...BASIC, "admin.access", "legal_text.manage", "document_content.read", "document_content.write"];
const JADMIN = [...BASIC, "admin.access", "users.manage", "access.approve", "role_audit.read", "templates.manage"];
const JSUPER = [...BASIC, "admin.access", "jurisdictions.manage", "jurisdiction.create", "jurisdiction_admin.assign", "jurisdiction.wording.edit", "jurisdiction.features", "accounts.manage", "role_audit.read"];
const SYSADMIN = ["admin.access", "feature_flags.manage", "system.settings", "security.alert_test", "jurisdiction_super_admin.assign", "feedback.read"];
const ROLE_PERMISSIONS = {
  Judge: JUDGE,
  LegalTextManager: LEGAL,
  JurisdictionAdministrator: JADMIN,
  JurisdictionSuperAdministrator: JSUPER,
};
const STORED_ROLES = Object.keys(ROLE_PERMISSIONS);
const REQUESTABLE = ["Judge", "LegalTextManager"];

const a = (code, role) => ({ id: randomUUID(), jurisdiction: code ? refOf(code) : null, role });
const PERSONAS = {
  "judge-et": { assignments: [["ET", "Judge"]], sysadmin: false },
  "judge-iac": { assignments: [["IAC", "Judge"]], sysadmin: false },
  multi: { assignments: [["ET", "Judge"], ["IAC", "JurisdictionAdministrator"]], sysadmin: false },
  "jadmin-iac": { assignments: [["IAC", "JurisdictionAdministrator"]], sysadmin: false },
  "jadmin-et": { assignments: [["ET", "JurisdictionAdministrator"]], sysadmin: false },
  "legal-iac": { assignments: [["IAC", "LegalTextManager"]], sysadmin: false },
  // DIAAT-406: roles in several jurisdictions, in any combination.
  many: {
    assignments: [["IAC", "Judge"], ["ET", "Judge"], ["ET", "LegalTextManager"], ["SSCS", "JurisdictionAdministrator"]],
    sysadmin: false,
  },
  jsuper: { assignments: [[null, "JurisdictionSuperAdministrator"]], sysadmin: false },
  sysadmin: { assignments: [], sysadmin: true },
  "no-role": { assignments: [], sysadmin: false },
};

// ---- state (in memory) --------------------------------------------------------
/** Every user who has signed in (the seed creates the personas as signed in). */
const users = new Map();
for (const [persona, seed] of Object.entries(PERSONAS)) {
  users.set(persona, {
    id: randomUUID(),
    email: `${persona}@localhost.test`,
    name: persona,
    assignments: seed.assignments.map(([code, role]) => a(code, role)),
    sysadmin: seed.sysadmin,
    is_active: true,
    requests: [],
  });
}
const userFor = (persona) => users.get(persona);
const userById = (id) => [...users.values()].find((u) => u.id === id);
const userByEmail = (email) => [...users.values()].find((u) => u.email === email.toLowerCase());

/** Assignments given by email to someone who has not signed in: claimed at first sign-in. */
const pendingByEmail = new Map(); // email -> { id, email, assignments: [] }

/** Role-change history, newest last (served newest first). */
const roleHistory = [];
function recordChange(claims, change, target, jurisdictionCode, role) {
  const actor = claims ? userFor(claims.persona) : null;
  roleHistory.push({
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    // A change made through the system administrator's own permissions names no
    // person, as the real API does: `actor.id` is null.
    actor: actor && !actingAsSystem(claims) ? { id: actor.id, email: actor.email } : { id: null, email: "system administrator" },
    actor_context: claims?.ctx && !actingAsSystem(claims) ? { jurisdiction: claims.ctx.jurisdiction?.code ?? null, role: claims.ctx.role } : null,
    target: { id: target.id ?? null, email: target.email },
    change,
    jurisdiction: jurisdictionCode ?? null,
    role: role ?? null,
  });
}

/** An env value that switches a mock flag off ("false", "0", "off", "no"); unset is on. */
const isOff = (value) => ["false", "0", "off", "no"].includes((value ?? "").trim().toLowerCase());

/** An env value that switches a mock flag on ("true", "1", "on", "yes"); unset is off. */
const isOn = (value) => ["true", "1", "on", "yes"].includes((value ?? "").trim().toLowerCase());

// The flags an administrator can set, as the real API lists them (DIAAT-547): `dictation_enabled` and `redesign`,
// the one redesign switch. Default on here, so the redesigned screens can be checked; MOCK_REDESIGN=false serves the
// app as it was before the redesign.
const flags = [
  {
    name: "dictation_enabled",
    value: true,
    description: "Live dictation: the Dictation pages and the API's dictation routes.",
    updated_at: null,
    updated_by: null,
  },
  {
    name: "redesign",
    value: !isOff(process.env.MOCK_REDESIGN),
    description:
      "The redesign of BenchNotes. On: everyone gets the redesigned screens. Off: everyone gets the app as it was before the redesign, and nothing saved is deleted. Anything that still needs a sign-off is set separately for each environment.",
    requires: [],
    updated_at: null,
    updated_by: null,
  },
  {
    name: "live_translation",
    value: !isOff(process.env.MOCK_LIVE_TRANSLATION),
    description: "Live translation: the Live translation page and the translation service.",
    updated_at: null,
    updated_by: null,
  },
];
/** The nine page flags: each equals `redesign`, nothing else (as the real API computes them). */
const PAGE_FLAGS = [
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
/**
 * The seven flags that need a sign-off: each is on only when its environment setting is on (here MOCK_<NAME>=true;
 * template_versioning defaults on, as before, MOCK_TEMPLATE_VERSIONING=false turns it off) AND `redesign` is on.
 */
const SIGN_OFF_FLAGS = {
  hearing_records: isOn(process.env.MOCK_HEARING_RECORDS),
  union_roles: isOn(process.env.MOCK_UNION_ROLES),
  hearing_draft_routes: isOn(process.env.MOCK_HEARING_DRAFT_ROUTES),
  transcript_export: isOn(process.env.MOCK_TRANSCRIPT_EXPORT),
  decision_tab: isOn(process.env.MOCK_DECISION_TAB),
  hearing_assistant: isOn(process.env.MOCK_HEARING_ASSISTANT),
  template_versioning: !isOff(process.env.MOCK_TEMPLATE_VERSIONING),
};
/** Whether a flag is on, as the real API reads it: a settable flag by its value, the other 16 from `redesign`. */
const flagOn = (name) => {
  const redesign = flags.find((f) => f.name === "redesign")?.value === true;
  if (PAGE_FLAGS.includes(name)) return redesign;
  if (Object.hasOwn(SIGN_OFF_FLAGS, name)) return redesign && SIGN_OFF_FLAGS[name];
  return flags.find((f) => f.name === name)?.value === true;
};
/** A flag's row as the admin list shows it: `in_effect` is on with every flag it requires on. */
const flagRow = (f) => ({ ...f, ...(f.requires ? { in_effect: f.value && f.requires.every(flagOn) } : {}) });

const TRANSLATION_LANGUAGES = [
  { code: "sq", name: "Albanian", nativeName: "Shqip", speechLocale: "sq-AL", textCode: "sq", rtl: false, speechInput: true },
  { code: "ro", name: "Romanian", nativeName: "Română", speechLocale: "ro-RO", textCode: "ro", rtl: false, speechInput: true },
  { code: "pl", name: "Polish", nativeName: "Polski", speechLocale: "pl-PL", textCode: "pl", rtl: false, speechInput: true },
  { code: "ar", name: "Arabic", nativeName: "العربية", speechLocale: "ar-SA", textCode: "ar", rtl: true, speechInput: true },
  { code: "ku", name: "Kurdish Sorani", nativeName: "کوردیی ناوەندی", speechLocale: null, textCode: "ku", rtl: true, speechInput: false },
];

const SEED_REQUEST_IDS = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
function seedState() {
  const day = 24 * 3600 * 1000;
  const iso = (ago) => new Date(Date.now() - ago).toISOString();
  userFor("judge-iac").requests.push({
    id: SEED_REQUEST_IDS[0],
    jurisdiction: refOf("ET"),
    roles: ["LegalTextManager"],
    status: "pending",
    created_at: iso(day),
    decided_at: null,
    reason: null,
  });
  userFor("legal-iac").requests.push({
    id: SEED_REQUEST_IDS[1],
    jurisdiction: refOf("IAC"),
    roles: ["Judge"],
    status: "pending",
    created_at: iso(2 * day),
    decided_at: null,
    reason: null,
  });
  const push = (ago, actor, change, target, code, role) => {
    const [first] = PERSONAS[actor].assignments;
    const ctx = first ? { jurisdiction: refOf(first[0]), role: first[1] } : PERSONAS[actor].sysadmin ? SYSTEM_PAIR : null;
    recordChange({ persona: actor, sysadmin: PERSONAS[actor].sysadmin, ctx }, change, userFor(target), code, role);
    roleHistory[roleHistory.length - 1].timestamp = iso(ago);
  };
  push(3 * day, "jsuper", "assignment.added", "jadmin-iac", "IAC", "JurisdictionAdministrator");
  push(2 * day, "jadmin-iac", "assignment.added", "judge-iac", "IAC", "Judge");
  push(2 * day, "jadmin-iac", "assignment.added", "legal-iac", "IAC", "LegalTextManager");
}

// Two recordings, owned by judge-et and judge-iac, each with an audit history.
const jobs = [
  { id: "11111111-1111-4111-8111-000000000001", owner: "judge-et", jurisdiction: "ET", reference: "ET/1234/26" },
  { id: "11111111-1111-4111-8111-000000000002", owner: "judge-iac", jurisdiction: "IAC", reference: "IA/56789/2026" },
];
const jobHistory = new Map(); // job id -> entries, oldest first
function auditJob(job, action, actorLabel, role, outcome = "success", agoMs = 0) {
  const entries = jobHistory.get(job.id) ?? [];
  entries.push({
    id: randomUUID(),
    timestamp: new Date(Date.now() - agoMs).toISOString(),
    action,
    actor_label: actorLabel,
    actor_role: role,
    outcome,
  });
  jobHistory.set(job.id, entries);
}
function seedJobs() {
  const hour = 3600 * 1000;
  for (const job of jobs) {
    const who = job.owner === "judge-et" ? "J. Judge (you)" : "J. Judge (you)";
    auditJob(job, "job.submit", who, "Judge", "success", 30 * hour);
    auditJob(job, "transcript.view", who, "Judge", "success", 29 * hour);
    auditJob(job, "transcript.edit", who, "Judge", "success", 28 * hour);
    auditJob(job, "transcript.rollback", who, "Judge", "success", 27 * hour);
    auditJob(job, "audio.export", who, "Judge", "success", 26 * hour);
  }
}
const backendJob = (job) => ({
  job_id: job.id,
  status: "succeeded",
  created_at: new Date(Date.now() - 30 * 3600 * 1000).toISOString(),
  updated_at: new Date(Date.now() - 29 * 3600 * 1000).toISOString(),
  dialogue_entries: [
    { id: "d1", speaker: "Speaker 1", text: "This is a seeded segment of the mock transcript.", start_time: 0, end_time: 4, confidence: 0.95, words: [], alternatives: [], accepted: false, correction_history: [] },
    { id: "d2", speaker: "Speaker 2", text: "A second seeded segment, so the page has something to show.", start_time: 4, end_time: 9, confidence: 0.9, words: [], alternatives: [], accepted: false, correction_history: [] },
  ],
  accuracy: null,
  needs_review: null,
  error_message: null,
  metadata: { case_reference: job.reference, audio_file_name: "hearing.mp3" },
  audio_duration_seconds: 9,
  transcription_duration_seconds: 3,
  model_identifier: "mock",
  model_display_name: "Mock model",
});

const same = (x, y) => (x?.code ?? null) === (y?.code ?? null);
/** DIAAT-403: a system administrator's own context, offered after their assignments. */
const SYSTEM_PAIR = { jurisdiction: null, role: "SystemAdministrator" };
/** An assignment as the contract shows it in MeResponse (no id). */
const plain = (p) => ({ jurisdiction: p.jurisdiction, role: p.role });
const pairsOf = (user) => [...user.assignments.map(plain), ...(user.sysadmin ? [SYSTEM_PAIR] : [])];
const holds = (user, jurisdictionCode, role) =>
  pairsOf(user).some((p) => (p.jurisdiction?.code ?? null) === jurisdictionCode && p.role === role);
const actingAsSystem = (claims) => Boolean(claims?.sysadmin) && claims?.ctx?.role === SYSTEM_PAIR.role;

// ---- tokens --------------------------------------------------------------------
function sign(claims) {
  return `mock.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
}
function verify(header) {
  const token = /^Bearer (mock\.[\w-]+)$/.exec(header ?? "")?.[1];
  if (!token) return null;
  try {
    const claims = JSON.parse(Buffer.from(token.slice(5), "base64url").toString());
    return claims.exp * 1000 > Date.now() ? claims : null;
  } catch {
    return null;
  }
}

function mint(persona, requested) {
  const user = userFor(persona);
  const pairs = pairsOf(user);
  let ctx = null;
  if (requested) {
    const [code, role] = [requested.slice(0, requested.indexOf(":")), requested.slice(requested.indexOf(":") + 1)];
    if (holds(user, code === "-" ? null : code, role)) {
      ctx = pairs.find((p) => p.role === role && (p.jurisdiction?.code ?? "-") === code);
    }
  } else if (pairs.length === 1) {
    ctx = pairs[0];
  }
  const exp = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  return {
    token: sign({ sub: user.id, persona, sysadmin: user.sysadmin, assignments: pairs, ctx, exp }),
    expires_at: new Date(exp * 1000).toISOString(),
  };
}

/** The active context's permissions only (DIAAT-403): nothing from the other roles held. */
function permissionsOf(claims) {
  if (!claims.ctx) return [];
  if (claims.ctx.role === SYSTEM_PAIR.role) return claims.sysadmin ? SYSADMIN : [];
  return ROLE_PERMISSIONS[claims.ctx.role] ?? [];
}

/** `me` from what the token carries (as the API does), plus the user's live pending requests. */
function meOf(claims) {
  const user = userFor(claims.persona);
  const pairs = claims.assignments;
  const status = claims.ctx ? "ready" : pairs.length > 0 ? "choose" : "no_access";
  return {
    user: { id: user.id, email: user.email, name: user.name },
    status,
    assignments: pairs,
    active: claims.ctx,
    // A user with no context still holds access.request (any signed-in user).
    permissions: claims.ctx ? permissionsOf(claims) : ["access.request"],
    pending_requests: user.requests.filter((r) => r.status === "pending"),
  };
}
const tokenBody = (minted) => ({ token: minted.token, expires_at: minted.expires_at, me: meOf(verify(`Bearer ${minted.token}`)) });

function materialOf(code) {
  const j = jurisdictions.find((x) => x.code === code);
  return {
    code: j.code,
    name: j.name,
    template: j.template,
    features: { hearing_recordings: j.hearing_recordings },
    wording: j.wording,
  };
}

// ---- http helpers ------------------------------------------------------------------
function send(res, status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(text);
}
const refuse = (res, status, code, message) => send(res, status, { detail: { code, message } });
const notAllowed = (res, message) => refuse(res, 403, "assignment_not_allowed", message);

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const text = Buffer.concat(chunks).toString();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

const templates = createTemplatesMock({
  send,
  refuse,
  flagOn,
  jurisdictionName: (code) => refOf(code)?.name ?? code,
});

const decisions = createDecisionMock({ send, refuse, flagOn });

const log = (req, status) => console.log(`${req.method} ${req.url} -> ${status}`);
const intParam = (value, fallback) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/**
 * The user rows the contract's list returns, for what `claims` may see: a jurisdiction
 * administrator the assignments in their jurisdiction; a super administrator everyone,
 * with their JurisdictionAdministrator assignments only; the system administrator
 * everyone, with their JurisdictionSuperAdministrator assignments only (DIAAT-406).
 */
function activeChangeRefusal(claims, target) {
  const perms = permissionsOf(claims);
  if (!perms.includes("users.manage") && !perms.includes("accounts.manage")) {
    return [403, "assignment_not_allowed", "You cannot deactivate or reactivate accounts"];
  }
  if (target.id === userFor(claims.persona).id) return [403, "cannot_deactivate_self", "You cannot deactivate yourself"];
  if (!perms.includes("accounts.manage")) {
    const here = claims.ctx?.jurisdiction?.code;
    if (!target.assignments.some((p) => p.jurisdiction?.code === here)) return [404, "user_not_found", "No such user"];
    if (!target.assignments.every((p) => p.jurisdiction?.code === here && REQUESTABLE.includes(p.role))) {
      return [403, "assignment_not_allowed", "That person holds a role you cannot give"];
    }
  }
  // DIAAT-407: nobody deactivates or reactivates a SystemAdministrator.
  if (target.sysadmin) return [403, "assignment_not_allowed", "You cannot deactivate or reactivate this account"];
  return null;
}

function listUsers(claims, search, jurisdictionFilter, roleFilter) {
  const perms = permissionsOf(claims);
  const shownRole = perms.includes("jurisdiction_super_admin.assign")
    ? "JurisdictionSuperAdministrator"
    : perms.includes("jurisdiction_admin.assign")
      ? "JurisdictionAdministrator"
      : null;
  const scope = shownRole ? null : claims.ctx?.jurisdiction?.code ?? "";
  const needle = (search ?? "").trim().toLowerCase();
  const rows = [];
  const view = (assignments) =>
    assignments
      .filter((p) => shownRole === null || p.role === shownRole)
      .filter((p) => scope === null || (p.jurisdiction?.code ?? null) === scope)
      .filter((p) => !jurisdictionFilter || (p.jurisdiction?.code ?? null) === jurisdictionFilter)
      .map((p) => ({ id: p.id, jurisdiction: p.jurisdiction, role: p.role }));
  for (const user of users.values()) {
    if (needle && !user.email.includes(needle)) continue;
    const shown = view(user.assignments);
    // A scoped caller lists the people in their jurisdiction; a search reaches
    // anyone who has signed in, so they can be added.
    if (!needle && scope !== null && shown.length === 0) continue;
    if (jurisdictionFilter && shown.length === 0 && !needle) continue;
    if (roleFilter && !shown.some((p) => p.role === roleFilter)) continue;
    rows.push({ id: user.id, email: user.email, name: user.name, is_active: user.is_active, assignments: shown, pending: false });
  }
  for (const pending of pendingByEmail.values()) {
    if (needle && !pending.email.includes(needle)) continue;
    const shown = view(pending.assignments);
    if (shown.length === 0) continue;
    if (roleFilter && !shown.some((p) => p.role === roleFilter)) continue;
    rows.push({ id: pending.id, email: pending.email, name: null, is_active: true, assignments: shown, pending: true });
  }
  return rows.sort((x, y) => x.email.localeCompare(y.email));
}

const server = createServer(async (req, res) => {
  const finish = res.end.bind(res);
  res.end = (...args) => {
    log(req, res.statusCode);
    return finish(...args);
  };
  const url = new URL(req.url ?? "/", "http://mock");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = req.method ?? "GET";
  const q = url.searchParams;

  if (path === "/health" || path === "/api/health") return send(res, 200, { status: "ok", mock: true });
  if (path === "/api/version") return send(res, 200, { version: "mock" });

  // The only route that takes an identity rather than a BenchNotes token.
  if (method === "POST" && path === "/api/auth/session") {
    const persona =
      req.headers["x-dev-persona"] ?? /^Bearer mock-entra:([\w-]+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (typeof persona !== "string" || !PERSONAS[persona]) {
      return refuse(res, 401, "invalid_token", "Unknown persona, or not an identity this mock accepts");
    }
    if (!userFor(persona).is_active) return refuse(res, 403, "user_deactivated", "This user has been deactivated");
    const minted = mint(persona, req.headers["x-requested-context"]);
    return send(res, 200, tokenBody(minted));
  }

  const claims = verify(req.headers.authorization);
  if (!claims) return refuse(res, 401, req.headers.authorization ? "invalid_token" : "not_authenticated", "Missing, expired or malformed token");

  // A user deactivated after the token was minted is refused at once.
  const user = userFor(claims.persona);
  if (!user.is_active) return refuse(res, 403, "user_deactivated", "This user has been deactivated");

  // Advisory headers: a tab whose context differs from the session's is stale.
  const advisoryJurisdiction = req.headers["x-jurisdiction"];
  const advisoryRole = req.headers["x-role"];
  if (advisoryJurisdiction !== undefined || advisoryRole !== undefined) {
    const ctx = claims.ctx;
    const tabJurisdiction = advisoryJurisdiction === "-" ? null : advisoryJurisdiction;
    if (
      (advisoryJurisdiction !== undefined && tabJurisdiction !== (ctx?.jurisdiction?.code ?? null)) ||
      (advisoryRole !== undefined && advisoryRole !== (ctx?.role ?? undefined))
    ) {
      return refuse(res, 409, "context_changed", "Your working context changed in another tab");
    }
  }

  const permissions = claims.ctx ? permissionsOf(claims) : ["access.request"];

  // ---- no-context endpoints -------------------------------------------------
  if (method === "GET" && path === "/api/me/permissions") return send(res, 200, meOf(claims));

  if (method === "PUT" && path === "/api/me/context") {
    const body = await readBody(req);
    const code = body.jurisdiction ?? null;
    if (typeof body.role !== "string" || !holds(user, code, body.role)) {
      return refuse(res, 403, "context_not_available", "You do not hold that jurisdiction and role");
    }
    return send(res, 200, tokenBody(mint(claims.persona, `${code ?? "-"}:${body.role}`)));
  }

  const leave = /^\/api\/me\/jurisdictions\/([^/]+)$/.exec(path);
  if (method === "DELETE" && leave) {
    const code = decodeURIComponent(leave[1]);
    if (!user.assignments.some((p) => p.jurisdiction?.code === code)) {
      return refuse(res, 404, "not_a_member", "You hold no role there");
    }
    for (const p of user.assignments.filter((x) => x.jurisdiction?.code === code)) {
      recordChange(claims, "membership.leave", user, code, p.role);
    }
    user.assignments = user.assignments.filter((p) => p.jurisdiction?.code !== code);
    const stillActive = claims.ctx && (claims.ctx.jurisdiction?.code ?? null) !== code;
    return send(res, 200, tokenBody(mint(claims.persona, stillActive ? `${claims.ctx.jurisdiction?.code ?? "-"}:${claims.ctx.role}` : undefined)));
  }

  if (method === "GET" && path === "/api/jurisdictions/public") {
    // `roles`: the requestable roles, as the real API sends them (contract amendment A1).
    return send(res, 200, jurisdictions.filter((j) => j.enabled).map((j) => ({ code: j.code, name: j.name, roles: [...REQUESTABLE] })));
  }

  if (method === "POST" && path === "/api/access-requests") {
    // DIAAT-407: in a context, asking needs access.request (the SystemAdministrator context has not got it).
    if (!permissions.includes("access.request")) return refuse(res, 403, "permission_denied", "Your role does not allow this");
    const body = await readBody(req);
    const jurisdiction = jurisdictions.find((j) => j.code === body.jurisdiction);
    const roles = Array.isArray(body.roles) ? body.roles : [];
    if (!jurisdiction) return refuse(res, 404, "jurisdiction_not_found", "No such jurisdiction");
    if (roles.length === 0) return refuse(res, 400, "roles_required", "Ask for at least one role");
    if (roles.some((r) => !REQUESTABLE.includes(r))) {
      return refuse(res, 400, "role_not_requestable", "Only Judge and LegalTextManager can be requested");
    }
    // DIAAT-406: a user with roles may ask for more, but not for one they hold there.
    if (roles.some((r) => holds(user, jurisdiction.code, r))) {
      return refuse(res, 409, "already_assigned", "You already have that role in that jurisdiction");
    }
    const duplicate = user.requests.find(
      (r) => r.status === "pending" && r.jurisdiction.code === jurisdiction.code && [...r.roles].sort().join() === [...roles].sort().join()
    );
    if (duplicate) return refuse(res, 409, "duplicate_request", "You have already asked for that, and it is waiting to be decided.");
    if (user.requests.filter((r) => r.status === "pending").length >= 5) {
      return refuse(res, 409, "too_many_pending_requests", "You already have 5 requests waiting to be decided: withdraw one first.");
    }
    const request = {
      id: randomUUID(),
      jurisdiction: refOf(jurisdiction.code),
      roles,
      status: "pending",
      created_at: new Date().toISOString(),
      decided_at: null,
      reason: null,
    };
    user.requests.push(request);
    console.log(`access request ${request.id}: ${user.email} -> ${jurisdiction.code} ${roles.join("+")} (link: /admin?tab=approvals&request=${request.id})`);
    return send(res, 201, request);
  }
  if (method === "GET" && path === "/api/access-requests/mine") return send(res, 200, user.requests);
  const withdraw = /^\/api\/access-requests\/([^/]+)\/withdraw$/.exec(path);
  if (method === "POST" && withdraw) {
    const request = user.requests.find((r) => r.id === withdraw[1]);
    if (!request) return refuse(res, 404, "not_found", "No such request");
    if (request.status === "pending") {
      request.status = "withdrawn";
      request.decided_at = new Date().toISOString();
    }
    return send(res, 200, request);
  }
  if (method === "GET" && path === "/api/flags") {
    return send(res, 200, {
      dictation_enabled: flagOn("dictation_enabled"),
      redesign: flagOn("redesign"),
      ...Object.fromEntries([...PAGE_FLAGS, ...Object.keys(SIGN_OFF_FLAGS)].map((name) => [name, flagOn(name)])),
      live_translation: flagOn("live_translation"),
    });
  }

  // ---- everything else needs a context, a system administrator's included ----------
  if (!claims.ctx) {
    return refuse(res, 403, "context_required", "Choose where and as what you are working first");
  }
  const denied = (what) => refuse(res, 403, "permission_denied", `Needs ${what}`);
  const need = (permission) => {
    if (permissions.includes(permission)) return true;
    denied(permission);
    return false;
  };
  const needAny = (...list) => {
    if (list.some((p) => permissions.includes(p))) return true;
    denied(list.join(" or "));
    return false;
  };

  if (method === "GET" && path === "/api/jurisdictions/current") {
    // As the real API: `app.access`, then a global role is `no_jurisdiction`.
    if (!need("app.access")) return;
    if (!claims.ctx.jurisdiction) return refuse(res, 403, "no_jurisdiction", "The role you are working as has no jurisdiction.");
    return send(res, 200, materialOf(claims.ctx.jurisdiction.code));
  }
  if (method === "GET" && path === "/api/templates") {
    if (!need("document_content.read")) return;
    return send(res, 200, { templates: [] });
  }
  if (method === "GET" && path === "/api/user/onboarding-status") {
    if (!need("app.access")) return;
    return send(res, 200, {
      has_completed_onboarding: true,
      force_onboarding_override: false,
      should_show_onboarding: false,
      should_show_coming_soon: false,
      user_id: user.id,
      environment: "local",
    });
  }
  if (method === "GET" && (path === "/api/users/me" || path === "/api/user/profile")) {
    if (!need("app.access")) return;
    return send(res, 200, { id: user.id, email: user.email, has_completed_onboarding: true, role: null });
  }
  // ---- live translation (the contract in benchnotes-translation-design.md) ----
  if (path === "/api/translation/languages" || path === "/api/translation/sessions") {
    if (!need("translation.use")) return;
    if (!flagOn("live_translation")) {
      return refuse(res, 403, "translation_disabled", "Live translation is switched off.");
    }
    if (method === "GET" && path === "/api/translation/languages") {
      return send(res, 200, { languages: TRANSLATION_LANGUAGES });
    }
    if (method === "POST" && path === "/api/translation/sessions") {
      const body = await readBody(req);
      const language = TRANSLATION_LANGUAGES.find((l) => l.code === body?.language);
      if (!language) return refuse(res, 422, "unknown_language", "Unknown language");
      const sessionId = randomUUID();
      const claims64 = Buffer.from(
        JSON.stringify({ sub: user.id, sid: sessionId, lang: language.code, exp: Date.now() + 60_000 })
      ).toString("base64url");
      return send(res, 200, {
        sessionId,
        ticket: `mock-ticket.${claims64}`,
        websocketPath: "/translation/ws",
        language,
      });
    }
  }
  if (method === "GET" && path === "/api/transcriptions-metadata") {
    if (!need("dictation.use")) return;
    // As the real API with the dictation flag off (contract amendment A2).
    if (!flags.find((f) => f.name === "dictation_enabled").value) {
      return refuse(res, 403, "dictation_disabled", "Dictation is switched off.");
    }
    return send(res, 200, []);
  }

  // ---- recordings (two seeded ones, owned by judge-et and judge-iac) ---------
  const mine = (job) => job.owner === claims.persona && job.jurisdiction === claims.ctx?.jurisdiction?.code;
  if (method === "GET" && path === "/api/v1/jobs") {
    if (!need("recording.own")) return;
    const list = jobs.filter(mine).map(backendJob);
    return send(res, 200, { jobs: list, total: list.length, limit: 20, offset: 0 });
  }
  const jobRoute = /^\/api\/v1\/jobs\/([^/]+)(\/history)?$/.exec(path);
  if (method === "GET" && jobRoute) {
    if (!need("recording.own")) return;
    const job = jobs.find((j) => j.id === jobRoute[1]);
    if (!job || !mine(job)) return refuse(res, 404, "not_found", "Job not found");
    if (!jobRoute[2]) {
      auditJob(job, "transcript.view", `${user.name} (you)`, claims.ctx.role);
      return send(res, 200, backendJob(job));
    }
    // History: the recording's owner, acting with recording.audit.read; anyone else
    // is answered as for a recording they cannot see. No transcript text.
    if (!permissions.includes("recording.audit.read")) return refuse(res, 404, "not_found", "Job not found");
    const all = [...(jobHistory.get(job.id) ?? [])].reverse();
    const pageSize = intParam(q.get("page_size"), 50);
    const page = intParam(q.get("page"), 1);
    return send(res, 200, { items: all.slice((page - 1) * pageSize, page * pageSize), total: all.length });
  }

  // ---- admin -------------------------------------------------------------------------
  // What the caller may assign, from the permissions of the token's context (never
  // a system administrator role).
  const assignable = () => {
    const roles = [];
    if (permissions.includes("users.manage")) roles.push("Judge", "LegalTextManager");
    if (permissions.includes("jurisdiction_admin.assign")) roles.push("JurisdictionAdministrator");
    if (permissions.includes("jurisdiction_super_admin.assign")) roles.push("JurisdictionSuperAdministrator");
    return roles;
  };
  // Jurisdictions the caller works across: all for those who assign administrators,
  // else the active one.
  const reaches = (code) =>
    permissions.includes("jurisdiction_admin.assign") ||
    permissions.includes("jurisdiction_super_admin.assign") ||
    (claims.ctx?.jurisdiction?.code ?? null) === code;

  // The Decision tab's document (scripts/dev-mock-decision.mjs).
  if (await decisions.handle({ req, res, method, path, need })) return;

  if (method === "GET" && path === "/api/admin/me") {
    if (!need("admin.access")) return;
    return send(res, 200, { email: user.email, role: claims.ctx?.role ?? null, user_id: user.id });
  }
  if (method === "GET" && path === "/api/admin/roles") {
    if (!needAny("users.manage", "jurisdiction_admin.assign", "jurisdiction_super_admin.assign")) return;
    return send(res, 200, { roles: assignable() });
  }

  if (method === "GET" && path === "/api/admin/users") {
    if (!needAny("users.manage", "jurisdiction_admin.assign", "jurisdiction_super_admin.assign")) return;
    const rows = listUsers(claims, q.get("search"), q.get("jurisdiction"), q.get("role"));
    const pageSize = intParam(q.get("page_size"), 25);
    const page = intParam(q.get("page"), 1);
    return send(res, 200, { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, page_size: pageSize });
  }

  if (method === "POST" && path === "/api/admin/assignments") {
    if (!needAny("users.manage", "jurisdiction_admin.assign", "jurisdiction_super_admin.assign")) return;
    const body = await readBody(req);
    const role = body.role;
    const code = body.jurisdiction ?? null;
    if (!STORED_ROLES.includes(role)) return notAllowed(res, "That role cannot be given");
    if ((role === "JurisdictionSuperAdministrator") !== (code === null)) {
      return refuse(res, 400, "invalid_assignment", code === null ? "That role needs a jurisdiction" : "That role has no jurisdiction");
    }
    if (code !== null && !refOf(code)) return refuse(res, 404, "jurisdiction_not_found", "No such jurisdiction");
    let target = body.user_id ? userById(body.user_id) : body.email ? userByEmail(String(body.email)) : null;
    if (body.user_id && !target) return refuse(res, 404, "user_not_found", "No such user");
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!target && !/^[^\s@]+@[^\s@]+$/.test(email)) return refuse(res, 400, "invalid_email", "Enter a full email address");
    if (!assignable().includes(role)) return notAllowed(res, "You cannot give that role");
    if (code !== null && !reaches(code)) return notAllowed(res, "That is not your jurisdiction");
    if (code !== null && jurisdictions.find((j) => j.code === code)?.enabled === false) {
      return refuse(res, 409, "jurisdiction_disabled", "That jurisdiction is disabled: nobody can be given a role there.");
    }
    const holder = target ?? pendingByEmail.get(email) ?? { id: randomUUID(), email, assignments: [] };
    if (!target) pendingByEmail.set(email, holder);
    if (holder.assignments.some((p) => p.role === role && (p.jurisdiction?.code ?? null) === code)) {
      return refuse(res, 409, "assignment_exists", "They already have that role there");
    }
    const created = a(code, role);
    holder.assignments.push(created);
    recordChange(claims, "assignment.added", holder, code, role);
    return send(res, 201, { id: created.id, jurisdiction: created.jurisdiction, role });
  }

  const assignment = /^\/api\/admin\/assignments\/([^/]+)$/.exec(path);
  if (method === "DELETE" && assignment) {
    if (!needAny("users.manage", "jurisdiction_admin.assign", "jurisdiction_super_admin.assign")) return;
    const holders = [...users.values(), ...pendingByEmail.values()];
    const holder = holders.find((h) => h.assignments.some((p) => p.id === assignment[1]));
    const found = holder?.assignments.find((p) => p.id === assignment[1]);
    if (!holder || !found) return refuse(res, 404, "not_found", "No such assignment");
    const code = found.jurisdiction?.code ?? null;
    if (!assignable().includes(found.role)) return notAllowed(res, "You cannot remove that role");
    if (code !== null && !reaches(code)) return refuse(res, 404, "not_found", "No such assignment");
    holder.assignments = holder.assignments.filter((p) => p.id !== found.id);
    if (holder.assignments.length === 0 && pendingByEmail.get(holder.email) === holder) {
      pendingByEmail.delete(holder.email);
    }
    recordChange(claims, "assignment.removed", holder, code, found.role);
    return send(res, 204);
  }

  const setActive = /^\/api\/admin\/users\/([^/]+)\/(deactivate|reactivate)$/.exec(path);
  if (method === "POST" && setActive) {
    if (!needAny("users.manage", "accounts.manage")) return;
    const target = userById(setActive[1]);
    if (!target) return refuse(res, 404, "user_not_found", "No such user");
    const refusal = activeChangeRefusal(claims, target);
    if (refusal) return refuse(res, ...refusal);
    target.is_active = setActive[2] === "reactivate";
    recordChange(claims, target.is_active ? "user.reactivated" : "user.deactivated", target, claims.ctx?.jurisdiction?.code ?? null, null);
    return send(res, 204);
  }

  if (method === "GET" && path === "/api/admin/role-history") {
    if (!need("role_audit.read")) return;
    // A super administrator reads every jurisdiction's and the global rows; a
    // jurisdiction administrator its own jurisdiction's. `user=`: changes to that user.
    const everywhere = claims.ctx.jurisdiction === null;
    const scope = everywhere ? null : claims.ctx.jurisdiction.code;
    const wanted = q.get("jurisdiction");
    const about = q.get("user");
    const rows = roleHistory
      .filter((e) => scope === null || e.jurisdiction === scope)
      .filter((e) => !wanted || e.jurisdiction === wanted)
      .filter((e) => !about || e.target.id === about)
      .reverse();
    const pageSize = intParam(q.get("page_size"), 50);
    const page = intParam(q.get("page"), 1);
    return send(res, 200, { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length });
  }

  // Access requests: the queue of the caller's jurisdictions, and a decision.
  const requestsInScope = () =>
    [...users.values()].flatMap((u) =>
      u.requests.map((r) => ({ ...r, requester: { id: u.id, email: u.email, name: u.name } }))
    ).filter((r) => reaches(r.jurisdiction.code));
  if (method === "GET" && path === "/api/admin/access-requests") {
    if (!need("access.approve")) return;
    const status = q.get("status") ?? "pending";
    return send(res, 200, requestsInScope().filter((r) => r.status === status).sort((x, y) => x.created_at.localeCompare(y.created_at)));
  }
  const decide = /^\/api\/admin\/access-requests\/([^/]+)\/(approve|reject)$/.exec(path);
  if (method === "POST" && decide) {
    if (!need("access.approve")) return;
    const body = await readBody(req);
    const found = requestsInScope().find((r) => r.id === decide[1]);
    if (!found) return refuse(res, 404, "not_found", "No such request");
    const owner = userById(found.requester.id);
    const request = owner.requests.find((r) => r.id === found.id);
    if (request.status !== "pending") return refuse(res, 409, "request_not_pending", "That request has already been decided");
    if (owner.id === user.id) return refuse(res, 403, "own_request", "You cannot decide your own access request.");
    if (decide[2] === "approve" && jurisdictions.find((j) => j.code === request.jurisdiction.code)?.enabled === false) {
      return refuse(res, 409, "jurisdiction_disabled", "That jurisdiction is disabled: nobody can be given a role there.");
    }
    request.status = decide[2] === "approve" ? "approved" : "rejected";
    request.decided_at = new Date().toISOString();
    request.reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : null;
    for (const role of request.roles) {
      if (request.status === "approved" && !holds(owner, request.jurisdiction.code, role)) {
        owner.assignments.push(a(request.jurisdiction.code, role));
      }
      recordChange(claims, request.status === "approved" ? "access_request.approved" : "access_request.rejected", owner, request.jurisdiction.code, role);
    }
    return send(res, 200, request);
  }

  // Jurisdictions: settings behind jurisdictions.manage, creating behind jurisdiction.create.
  const adminShape = (j) => ({
    code: j.code,
    name: j.name,
    enabled: j.enabled,
    settings: { wording: j.wording, template: j.template, features: { hearing_recordings: j.hearing_recordings } },
    member_count: [...users.values()].filter((u) => u.assignments.some((p) => p.jurisdiction?.code === j.code)).length,
    version: j.version,
  });
  if (method === "GET" && path === "/api/admin/jurisdictions") {
    if (!needAny("jurisdictions.manage", "jurisdiction.create")) return;
    return send(res, 200, jurisdictions.filter((j) => reaches(j.code)).map(adminShape));
  }
  if (method === "GET" && path === "/api/admin/jurisdictions/wording-keys") {
    if (!need("jurisdictions.manage")) return;
    return send(res, 200, { keys: { "home.intro": "Introduction under the welcome heading", "help.subtitle": "Under the service name" } });
  }
  // Templates: the jurisdiction administrator's, in their own jurisdiction only (DIAAT-406).
  if (await templates.handle({ req, res, method, path, url, claims, user, permissions })) return;
  const putJurisdiction = /^\/api\/admin\/jurisdictions\/([^/]+)$/.exec(path);
  if (method === "PUT" && putJurisdiction) {
    const code = decodeURIComponent(putJurisdiction[1]).toUpperCase();
    const body = await readBody(req);
    const existing = jurisdictions.find((j) => j.code === code);
    if (!existing) {
      if (!need("jurisdiction.create")) return;
      if (body.version) return refuse(res, 409, "edit_conflict", "That jurisdiction changed meanwhile");
      const created = { code, name: String(body.name ?? code), enabled: body.enabled ?? true, template: body.settings?.template ?? null, hearing_recordings: !!body.settings?.features?.hearing_recordings, wording: body.settings?.wording ?? {}, version: "v1" };
      jurisdictions.push(created);
      return send(res, 200, adminShape(created));
    }
    if (!need("jurisdictions.manage")) return;
    if (!reaches(code)) return refuse(res, 403, "permission_denied", "That is not your jurisdiction");
    if (!body.version) return refuse(res, 409, "already_exists", `${code} already exists`);
    if (body.version !== existing.version) return refuse(res, 409, "edit_conflict", "That jurisdiction changed meanwhile");
    // Renaming or switching off needs jurisdiction.create; a jurisdiction administrator changes settings only.
    const renames = (body.name !== undefined && String(body.name) !== existing.name) || (typeof body.enabled === "boolean" && body.enabled !== existing.enabled);
    if (renames && !permissions.includes("jurisdiction.create")) {
      return refuse(res, 403, "permission_denied", "Only a JurisdictionSuperAdministrator changes a jurisdiction's name or whether it is enabled.");
    }
    existing.name = String(body.name ?? existing.name);
    if (typeof body.enabled === "boolean") existing.enabled = body.enabled;
    existing.template = body.settings?.template ?? null;
    existing.hearing_recordings = !!body.settings?.features?.hearing_recordings;
    existing.wording = body.settings?.wording ?? {};
    existing.version = `v${Number(existing.version.slice(1)) + 1}`;
    return send(res, 200, adminShape(existing));
  }

  // Feedback reports (system administrator, DIAAT-461): none are kept here.
  if (method === "GET" && path === "/api/admin/feedback") {
    if (!need("feedback.read")) return;
    return send(res, 200, {
      reports: [],
      counts: { all: 0, problem: 0, idea: 0, praise: 0 },
      page: Number(q.get("page") ?? 1),
      page_size: Number(q.get("page_size") ?? 50),
      retention_days: 30,
    });
  }

  // Feature flags (system administrator).
  if (method === "GET" && path === "/api/admin/feature-flags") {
    if (!need("feature_flags.manage")) return;
    return send(res, 200, { flags: flags.map(flagRow) });
  }
  const putFlag = /^\/api\/admin\/feature-flags\/([^/]+)$/.exec(path);
  if (method === "PUT" && putFlag) {
    if (!need("feature_flags.manage")) return;
    const flag = flags.find((f) => f.name === decodeURIComponent(putFlag[1]));
    if (!flag) return refuse(res, 404, "flag_not_found", "No such flag");
    const body = await readBody(req);
    if (typeof body.value !== "boolean") return refuse(res, 422, "invalid_value", "value must be true or false");
    flag.value = body.value;
    flag.updated_at = new Date().toISOString();
    flag.updated_by = user.email;
    return send(res, 200, { flags: flags.map(flagRow) });
  }

  if (method === "GET" && path === "/api/admin/document-content") {
    if (!need("legal_text.manage")) return;
    return send(res, 200, {
      jurisdiction: claims.ctx?.jurisdiction ?? null,
      has_legal_wording: false,
      hearing_types: [],
      legal_frameworks: [],
      anonymity: { statuses: [] },
    });
  }
  return refuse(res, 404, "mock_not_implemented", `The mock API does not implement ${method} ${path}`);
});

seedState();
seedJobs();
server.listen(PORT, "127.0.0.1", () => {
  console.log(`dev mock API (not the real one) on http://127.0.0.1:${PORT}`);
  console.log(`personas: ${Object.keys(PERSONAS).join(", ")}`);
  console.log(`token lifetime ${TTL_SECONDS}s`);
  console.log(`seeded requests: /admin?tab=approvals&request=${SEED_REQUEST_IDS[0]}  (judge-iac -> ET)`);
  console.log(`                 /admin?tab=approvals&request=${SEED_REQUEST_IDS[1]}  (legal-iac -> IAC)`);
  console.log(`decision hearings (MOCK_DECISION_TAB=true): ${Object.entries(DECISION_MOCK_HEARINGS).map(([k, v]) => `${k}: ${v}`).join("; ")}`);
  console.log(`seeded recordings: ${jobs.map((j) => `${j.owner}: /recording/jobs/${j.id}`).join("; ")}`);
});
