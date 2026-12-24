import type React from "react";
import type { Mock } from "vitest";
import { ManageDraftProvider } from "@/components/manage/manage-draft-context";
import { ManageSectionPage } from "@/components/manage/manage-section-page";
import { ManageShell } from "@/components/manage/manage-shell";
import { ManageOverview } from "@/components/manage/overview";
import { NoSuchPage } from "@/components/manage/section-gate";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// DIAAT-547, manageother-30-parity-a11y-pack: what the Manage gate's tests share. The pages are the
// real components in the real Manage shell; only the API (`apiClient.request`) is a fake that
// answers as the API does for a seeded jurisdiction. The `vi.mock` calls cannot live here (they are
// hoisted per file), so the gate file holds them.

/** A caller who holds every section of the area (the Overview shows every tile). */
export const ALL_SECTIONS: MeResponse = {
  ...ME.sysadminOnly,
  permissions: [
    "app.access",
    "admin.access",
    "templates.manage",
    "legal_text.manage",
    "users.manage",
    "access.approve",
    "role_audit.read",
    "jurisdictions.manage",
    "jurisdiction.create",
    "jurisdiction_admin.assign",
    "accounts.manage",
    "jurisdiction_super_admin.assign",
    "feature_flags.manage",
    "feedback.read",
  ],
};

export interface ManagePage {
  name: string;
  /** The `PAGE_ROUTES` entry (lib/page-routes.ts) this page is. */
  route: string;
  /** The Manage section it belongs to, when it is one. */
  section?: string;
  /** The address the page is on. */
  pathname: string;
  /** The persona that holds the section's permission (tests/a11y/routes.ts says the same). */
  persona: keyof typeof ME | "all";
  element: () => React.ReactElement;
  /** True once the page has drawn what it shows (not its loading line). */
  ready: (container: HTMLElement) => boolean;
}

const inShell = (body: React.ReactNode) => (
  <ManageDraftProvider>
    <ManageShell>{body}</ManageShell>
  </ManageDraftProvider>
);

const has = (container: HTMLElement, selector: string) =>
  container.querySelector(selector) !== null;
const text = (container: HTMLElement, pattern: RegExp) =>
  pattern.test(container.textContent ?? "");

export const MANAGE_PAGES: ManagePage[] = [
  {
    name: "Overview /manage",
    route: "/manage",
    pathname: "/manage",
    persona: "all",
    element: () => inShell(<ManageOverview />),
    ready: (c) =>
      has(c, '[data-overview-tile="requests"]') &&
      !has(c, '[role="status"]:not(:empty)') &&
      text(c, /\d+ people|\d+ lists|waiting/i),
  },
  {
    name: "People /manage/people",
    route: "/manage/people",
    section: "people",
    pathname: "/manage/people",
    persona: "jurisdictionAdministrator",
    element: () => inShell(<ManageSectionPage id="people" />),
    ready: (c) => has(c, "table tbody tr"),
  },
  {
    name: "Access requests /manage/requests",
    route: "/manage/requests",
    section: "requests",
    pathname: "/manage/requests",
    persona: "jurisdictionAdministrator",
    element: () => inShell(<ManageSectionPage id="requests" />),
    ready: (c) => text(c, /requester@example\.test/),
  },
  {
    name: "Access request /manage/requests/:id",
    route: "/manage/requests/:id",
    section: "requests",
    pathname: "/manage/requests/req-1",
    persona: "jurisdictionAdministrator",
    element: () => inShell(<ManageSectionPage id="requests" itemId="req-1" />),
    ready: (c) => text(c, /requester@example\.test/),
  },
  {
    name: "Jurisdictions /manage/jurisdictions",
    route: "/manage/jurisdictions",
    section: "jurisdictions",
    pathname: "/manage/jurisdictions",
    persona: "jurisdictionSuperAdministrator",
    element: () => inShell(<ManageSectionPage id="jurisdictions" />),
    ready: (c) => has(c, "table tbody tr"),
  },
  {
    name: "Add a jurisdiction /manage/jurisdictions/new",
    route: "/manage/jurisdictions/new",
    section: "jurisdictions",
    pathname: "/manage/jurisdictions/new",
    persona: "jurisdictionSuperAdministrator",
    element: () => inShell(<ManageSectionPage id="jurisdictions" mode="new" />),
    ready: (c) => has(c, "form") || has(c, "fieldset"),
  },
  {
    name: "Edit a jurisdiction /manage/jurisdictions/:id",
    route: "/manage/jurisdictions/:id",
    section: "jurisdictions",
    pathname: "/manage/jurisdictions/ET",
    persona: "jurisdictionSuperAdministrator",
    element: () =>
      inShell(<ManageSectionPage id="jurisdictions" itemId="ET" />),
    ready: (c) => has(c, "fieldset") && text(c, /Employment Tribunal/),
  },
  {
    name: "All accounts /manage/accounts",
    route: "/manage/accounts",
    section: "accounts",
    pathname: "/manage/accounts",
    persona: "jurisdictionSuperAdministrator",
    element: () => inShell(<ManageSectionPage id="accounts" />),
    ready: (c) => has(c, "table tbody tr"),
  },
  {
    name: "Super administrators /manage/admins",
    route: "/manage/admins",
    section: "admins",
    pathname: "/manage/admins",
    persona: "sysadminOnly",
    element: () => inShell(<ManageSectionPage id="admins" />),
    ready: (c) => has(c, "table tbody tr"),
  },
  {
    name: "Feature flags /manage/flags",
    route: "/manage/flags",
    section: "flags",
    pathname: "/manage/flags",
    persona: "sysadminOnly",
    element: () => inShell(<ManageSectionPage id="flags" />),
    ready: (c) => text(c, /Dictation/i) && has(c, '[role="switch"]'),
  },
  {
    name: "Feedback /manage/feedback",
    route: "/manage/feedback",
    section: "feedback",
    pathname: "/manage/feedback",
    persona: "sysadminOnly",
    element: () => inShell(<ManageSectionPage id="feedback" />),
    ready: (c) => text(c, /The page was slow/),
  },
  {
    name: "Content lists /manage/lists",
    route: "/manage/lists",
    section: "lists",
    pathname: "/manage/lists",
    persona: "legalTextManager",
    element: () => inShell(<ManageSectionPage id="lists" />),
    ready: (c) => text(c, /Hearing types/),
  },
  {
    name: "A content list /manage/lists/:id",
    route: "/manage/lists/:id",
    section: "lists",
    pathname: "/manage/lists/list-2",
    persona: "legalTextManager",
    element: () => inShell(<ManageSectionPage id="lists" itemId="list-2" />),
    ready: (c) => text(c, /Legal frameworks/) && has(c, "ol li"),
  },
  {
    name: "No such page /manage/:id",
    route: "/manage/:id",
    pathname: "/manage/no-such-page",
    persona: "jurisdictionAdministrator",
    element: () => inShell(<NoSuchPage />),
    ready: (c) => has(c, '[data-overview-tile="requests"]'),
  },
];

// ---------------------------------------------------------------------------------------------
// The fake API.
// ---------------------------------------------------------------------------------------------

const IAC_REF = { code: "IAC", name: "Immigration and Asylum Chamber" };
const ET_REF = { code: "ET", name: "Employment Tribunal" };

interface FakeAssignment {
  id: string;
  jurisdiction: { code: string; name: string } | null;
  role: string;
  tester?: boolean;
}
interface FakeUser {
  id: string;
  email: string;
  name: string | null;
  is_active: boolean;
  pending: boolean;
  assignments: FakeAssignment[];
}

const user = (
  id: string,
  email: string,
  over: Partial<FakeUser> = {}
): FakeUser => ({
  id,
  email,
  name: null,
  is_active: true,
  pending: false,
  assignments: [],
  ...over,
});

const USERS = [
  user("u-anna", "anna@example.test", {
    name: "Anna Judge",
    assignments: [
      { id: "a1", jurisdiction: IAC_REF, role: "Judge", tester: true },
      { id: "a2", jurisdiction: IAC_REF, role: "LegalTextManager" },
    ],
  }),
  user("u-bob", "bob@example.test", {
    assignments: [
      { id: "a3", jurisdiction: IAC_REF, role: "JurisdictionAdministrator" },
    ],
  }),
  user("u-gone", "gone@example.test", {
    is_active: false,
    assignments: [{ id: "a4", jurisdiction: IAC_REF, role: "Judge" }],
  }),
  user("p-1", "later@example.test", {
    pending: true,
    assignments: [{ id: "a5", jurisdiction: IAC_REF, role: "Judge" }],
  }),
];

const SUPERS = [
  user("u-super", "super@example.test", {
    name: "Sam Super",
    assignments: [
      {
        id: "s1",
        jurisdiction: null,
        role: "JurisdictionSuperAdministrator",
      },
    ],
  }),
];

const JURISDICTION = (code: string, name: string, over = {}) => ({
  code,
  name,
  display_name: null,
  service: null,
  stage: "live",
  sign_off: { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" },
  problems: [],
  enabled: true,
  settings: {
    wording: {},
    features: { hearing_recordings: false },
    case_reference: { name: "Case reference", example: "AB/12345/2026" },
  },
  resolved_settings: { case_reference_name: "Case reference" },
  member_count: 3,
  version: "v1",
  ...over,
});

const JURISDICTIONS = [
  JURISDICTION("IAC", "Immigration and Asylum Chamber"),
  JURISDICTION("ET", "Employment Tribunal", {
    stage: "draft",
    sign_off: null,
    problems: ["Add what a case reference is called."],
  }),
];

const LISTS = [
  {
    id: "list-1",
    name: "Hearing types",
    parts: [{ id: "p-body", name: "Body", tag: "Body", kind: "long_text" }],
    items: [
      {
        id: "i1",
        title: "Case management",
        values: { "p-body": "Some wording." },
        retired: false,
      },
      { id: "i2", title: "Final hearing", values: {}, retired: false },
    ],
    used_by: ["Decision and reasons"],
    parts_used_by: {},
  },
  {
    id: "list-2",
    name: "Legal frameworks",
    parts: [{ id: "p-body", name: "Body", tag: "Body", kind: "long_text" }],
    items: [
      {
        id: "i3",
        title: "Immigration Rules",
        values: { "p-body": "The rules." },
        retired: false,
      },
    ],
    used_by: [],
    parts_used_by: {},
  },
];

const FLAGS = [
  {
    name: "dictation_enabled",
    value: true,
    description: "Dictation for judges.",
    updated_at: "2026-12-01T10:00:00Z",
    updated_by: "admin@example.test",
  },
  {
    name: "hearing_workspace",
    value: false,
    description: "The hearing workspace.",
    updated_at: null,
    updated_by: null,
  },
  {
    name: "decision_tab",
    value: true,
    description: "The Decision tab.",
    updated_at: null,
    updated_by: null,
    requires: ["hearing_workspace"],
    in_effect: false,
  },
];

const FEEDBACK = {
  reports: [
    {
      id: "f1",
      received_at: new Date().toISOString(),
      sender: { name: "Pat Judge", email: "pat@example.test" },
      may_contact: true,
      kind: "problem",
      impact: "stuck",
      description: "The page was slow to open.",
      recording: null,
      technical: { page: "Hearings" },
    },
    {
      id: "f2",
      received_at: new Date(Date.now() - 86_400_000).toISOString(),
      sender: { name: null, email: null },
      may_contact: false,
      kind: "idea",
      impact: null,
      description: "A quicker way to add a person.",
      recording: null,
      technical: null,
    },
  ],
  counts: { all: 2, problem: 1, idea: 1, praise: 0 },
  page: 1,
  page_size: 50,
  retention_days: 30,
};

const REQUESTS = [
  {
    id: "req-1",
    jurisdiction: IAC_REF,
    roles: ["Judge"],
    status: "pending",
    created_at: "2026-12-10T09:00:00Z",
    decided_at: null,
    reason: null,
    requester: {
      id: "u-r",
      email: "requester@example.test",
      name: "Rae Quester",
    },
  },
  {
    id: "req-2",
    jurisdiction: ET_REF,
    roles: ["Judge", "LegalTextManager"],
    status: "pending",
    created_at: "2026-12-11T09:00:00Z",
    decided_at: null,
    reason: null,
    requester: { id: "u-s", email: "second@example.test", name: null },
  },
];

const HISTORY = {
  items: [
    {
      id: "h1",
      timestamp: "2026-12-11T10:00:00Z",
      actor: { id: "u-bob", email: "bob@example.test" },
      actor_context: { jurisdiction: "IAC", role: "JurisdictionAdministrator" },
      target: { id: "u-anna", email: "anna@example.test" },
      change: "assignment.added",
      jurisdiction: "IAC",
      role: "Judge",
    },
  ],
  total: 1,
};

type Answer = { data?: unknown; error?: string; status?: number };

/** Answers `apiClient.request` for the paths the Manage pages read. An unknown path fails the test. */
export function serveManageApi(request: Mock) {
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit): Promise<Answer> => {
      const method = options?.method ?? "GET";
      const [path, query = ""] = endpoint.split("?");
      const params = new URLSearchParams(query);
      if (method !== "GET") throw new Error(`Unexpected ${method} ${endpoint}`);
      if (path === "/admin/roles") {
        return {
          data: {
            roles: ["Judge", "LegalTextManager"],
            tester_roles: ["Judge", "LegalTextManager"],
          },
        };
      }
      if (path === "/admin/users") {
        const role = params.get("role");
        const rows =
          role === "JurisdictionSuperAdministrator"
            ? SUPERS
            : params.get("tester") === "true"
              ? USERS.filter((u) => u.assignments.some((a) => a.tester))
              : USERS;
        const search = (params.get("search") ?? "").toLowerCase();
        const found = rows.filter((u) => u.email.includes(search));
        return {
          data: {
            items: found,
            total: found.length,
            page: 1,
            page_size: Number(params.get("page_size") ?? 25),
          },
        };
      }
      if (path === "/admin/role-history") return { data: HISTORY };
      if (path === "/admin/access-requests") return { data: REQUESTS };
      if (path === "/admin/jurisdictions") return { data: JURISDICTIONS };
      if (path === "/admin/jurisdictions/wording-keys") {
        return {
          data: {
            keys: {
              "records.column_title": "What a case reference is called",
              "help.subtitle": "Under the service name",
            },
          },
        };
      }
      if (/^\/admin\/jurisdictions\/[A-Z]+\/templates$/.test(path)) {
        return {
          data: [
            {
              id: "t1",
              name: "Decision and reasons",
              stage: "live",
              problems: [],
            },
            { id: "t2", name: "Directions", stage: "draft", problems: ["a"] },
          ],
        };
      }
      if (path === "/admin/document-content/lists") {
        return { data: { lists: LISTS } };
      }
      if (path === "/admin/feature-flags") return { data: { flags: FLAGS } };
      if (path === "/admin/feedback") return { data: FEEDBACK };
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}
