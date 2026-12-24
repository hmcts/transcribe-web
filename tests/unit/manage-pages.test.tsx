import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue, NEUTRAL } from "@/lib/jurisdiction-context";
import { MANAGE_SECTIONS } from "@/lib/manage/sections";
import { ME } from "../access-helpers";
import { ET, IAC } from "../jurisdiction-helpers";

// DIAAT-564 M-1, S-6.1, D18: the /manage routes mount the live panels, behind
// redesign_manage, and /admin hands over to them.

let persona: MeResponse = ME.jurisdictionAdministrator;
let flag = { enabled: true, loaded: true };
// templates_redesign, which decides what the Templates section mounts (DIAAT-563, D18).
let templatesFlag = { enabled: false, loaded: true };
let jurisdiction = jurisdictionContextValue(IAC, [IAC]);
const replace = vi.fn();
let search = "";
const redirected: string[] = [];

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("@/hooks/use-manage-flag", () => ({ useManageFlag: () => flag }));
vi.mock("@/hooks/use-templates-redesign", () => ({
  useTemplatesRedesign: () => templatesFlag,
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    redirected.push(to);
    throw new Error("NEXT_REDIRECT");
  },
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => "/manage",
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

// The live panels are tested on their own; here only that each is mounted, and with what.
// Access requests is re-skinned (manageother-11) and tested in manage-requests.test.tsx; it draws
// its own h1, so the mock does too.
vi.mock("@/components/manage/requests/requests-page", () => ({
  RequestsPage: ({ requestId }: { requestId?: string | null }) => (
    <>
      <h1>Access requests</h1>
      <p>panel:approvals:{requestId ?? "none"}</p>
    </>
  ),
}));
vi.mock("@/components/manage/content-lists", () => ({
  ManageLists: ({ code, listId }: { code: string | null; listId?: string }) => (
    <p>
      panel:lists:{code ?? "none"}:{listId ?? "none"}
    </p>
  ),
}));
vi.mock("@/components/manage/feature-flags-page", () => ({
  FeatureFlagsPage: () => <p>panel:flags</p>,
}));
vi.mock("@/components/admin/feedback-panel", () => ({
  FeedbackPanel: () => <p>panel:feedback</p>,
}));
// The Jurisdictions list, Add and Edit pages are tested on their own (manage-jurisdictions-*.test.tsx,
// manage-jurisdiction-edit.test.tsx); here only that the section page mounts them, and that they
// draw their own heading.
vi.mock("@/components/manage/jurisdictions/jurisdictions-list-page", () => ({
  JurisdictionsListPage: () => <h1>page:jurisdictions-list</h1>,
}));
vi.mock("@/components/manage/jurisdictions/jurisdiction-add-page", () => ({
  JurisdictionAddPage: () => <h1>page:jurisdictions-add</h1>,
}));
// All accounts and Super administrators are re-skinned (manageother-12) and tested in
// manage-accounts.test.tsx and manage-super-admins.test.tsx; each draws its own h1.
vi.mock("@/components/manage/admins/super-administrators-page", () => ({
  SuperAdministratorsPage: () => (
    <>
      <h1 tabIndex={-1}>Super administrators</h1>
      <p>panel:admins</p>
    </>
  ),
}));
vi.mock("@/components/manage/jurisdictions/jurisdiction-edit-page", () => ({
  JurisdictionEditPage: ({ code }: { code: string }) => (
    <h1>page:jurisdictions-edit:{code}</h1>
  ),
}));
vi.mock("@/components/admin/templates-editor", () => ({
  TemplatesEditor: ({ code }: { code: string }) => (
    <p>panel:templates:{code}</p>
  ),
}));
vi.mock("@/components/manage/accounts/accounts-page", () => ({
  AccountsPage: () => (
    <>
      <h1 tabIndex={-1}>All accounts</h1>
      <p>panel:accounts</p>
    </>
  ),
}));
// The Overview reads six endpoints and is tested on its own (manage-overview.test.tsx); here
// only that /manage and the notices mount it.
vi.mock("@/components/manage/overview", () => ({
  ManageOverview: () => <h1>Manage</h1>,
}));
vi.mock("@/components/manage/people/people-page", () => ({
  PeoplePage: () => (
    <>
      <h1 tabIndex={-1}>People</h1>
      <p>panel:people</p>
    </>
  ),
}));

import ManageNoSuchPage from "@/app/manage/[...rest]/page";
import ManageLayout from "@/app/manage/layout";
import ManagePage from "@/app/manage/page";
import WordingPage from "@/app/manage/wording/page";
import { AdminToManage } from "@/components/manage/admin-to-manage";
import { ManageFlagGate } from "@/components/manage/manage-flag-gate";
import { ManageSectionPage } from "@/components/manage/manage-section-page";

const ROOT = join(__dirname, "../..");

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  flag = { enabled: true, loaded: true };
  templatesFlag = { enabled: false, loaded: true };
  jurisdiction = jurisdictionContextValue(IAC, [IAC]);
  search = "";
  redirected.length = 0;
  replace.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("ManageFlagGate", () => {
  it("shows the page with redesign_manage on", () => {
    render(
      <ManageFlagGate>
        <p>the page</p>
      </ManageFlagGate>
    );
    expect(screen.getByText("the page")).toBeTruthy();
  });

  it("is the not-found page with the flag off", () => {
    flag = { enabled: false, loaded: true };
    expect(() =>
      render(
        <ManageFlagGate>
          <p>the page</p>
        </ManageFlagGate>
      )
    ).toThrow("NEXT_NOT_FOUND");
  });

  it("waits, and flashes neither the page nor not-found, until the flags have been read", () => {
    flag = { enabled: false, loaded: false };
    render(
      <ManageFlagGate>
        <p>the page</p>
      </ManageFlagGate>
    );
    expect(screen.getByRole("status").textContent).toBe("Loading Manage…");
    expect(screen.queryByText("the page")).toBeNull();
  });
});

describe("the /manage layout", () => {
  const layout = (children: React.ReactNode) =>
    render(ManageLayout({ children }) as React.ReactElement);

  it("is not found with the flag off, whoever asks (not 'not available in your role')", () => {
    flag = { enabled: false, loaded: true };
    for (const who of [ME.judge, ME.jurisdictionAdministrator]) {
      persona = who;
      expect(() => layout(<p>Area content</p>)).toThrow("NEXT_NOT_FOUND");
    }
  });

  it("opens the area for a role with admin.access", () => {
    layout(<p>Area content</p>);
    expect(screen.getByText("Area content")).toBeTruthy();
  });

  it("says 'not available in your role' to a role without admin.access, with the flag on", () => {
    persona = ME.judge;
    layout(<p>Area content</p>);
    expect(screen.queryByText("Area content")).toBeNull();
    expect(
      screen.getByRole("heading", { name: /not available in your role/ })
    ).toBeTruthy();
  });
});

describe("/manage", () => {
  it("is the Overview (manage-overview.test.tsx has what it shows)", () => {
    render(<ManagePage />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Manage" })
    ).toBeTruthy();
  });
});

describe("a Manage section page", () => {
  // Each section: the persona who has it, and what the live panel was mounted with.
  const MOUNTS: Array<
    [(typeof MANAGE_SECTIONS)[number]["id"], MeResponse, string]
  > = [
    ["templates", ME.jurisdictionAdministrator, "panel:templates:IAC"],
    ["lists", ME.legalTextManager, "panel:lists:IAC:none"],
    ["people", ME.jurisdictionAdministrator, "panel:people"],
    ["requests", ME.jurisdictionAdministrator, "panel:approvals:none"],
    ["accounts", ME.jurisdictionSuperAdministrator, "panel:accounts"],
    ["admins", ME.sysadminOnly, "panel:admins"],
    ["flags", ME.sysadminOnly, "panel:flags"],
    ["feedback", ME.sysadminOnly, "panel:feedback"],
  ];

  it.each(
    MOUNTS
  )("%s mounts its live panel, under one h1 with the section's name", (id, who, panel) => {
    persona = who;
    render(<ManageSectionPage id={id} />);
    expect(screen.getByText(panel)).toBeTruthy();
    const label = MANAGE_SECTIONS.find((section) => section.id === id)?.label;
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual([label]);
  });

  // manageother-17 and 18: the Jurisdictions pages have their own headings (the `h1` with a
  // subtitle and an action, a breadcrumb), so the section page draws none.
  it.each([
    [undefined, undefined, "page:jurisdictions-list"],
    ["new", undefined, "page:jurisdictions-add"],
    [undefined, "ET", "page:jurisdictions-edit:ET"],
  ] as const)("jurisdictions (mode %s) mounts its page, which owns the one h1", (mode, itemId, text) => {
    persona = ME.jurisdictionSuperAdministrator;
    render(
      <ManageSectionPage id="jurisdictions" mode={mode} itemId={itemId} />
    );
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual([text]);
  });

  it("covers every section of the table", () => {
    expect([...MOUNTS.map(([id]) => id), "jurisdictions"].sort()).toEqual(
      MANAGE_SECTIONS.map((section) => section.id).sort()
    );
  });

  it.each(
    MANAGE_SECTIONS.map((section) => [section.id, section.label] as const)
  )("%s shows the 'You don’t have access' notice to a role that holds none of its permissions, and mounts nothing", (id, label) => {
    persona = ME.judge;
    render(<ManageSectionPage id={id} />);
    expect(screen.getByRole("status").textContent).toMatch(
      new RegExp(`^You don’t have access to ${label}`)
    );
    expect(screen.queryByText(/^panel:/)).toBeNull();
  });

  it("gives a jurisdiction super administrator who follows an old approvals link the notice, not an error, and the Overview", () => {
    persona = ME.jurisdictionSuperAdministrator;
    render(<ManageSectionPage id="requests" itemId="abc" />);
    expect(screen.getByRole("status").textContent).toBe(
      "You don’t have access to Access requests in Immigration and Asylum Chamber. Ask an administrator if you need it."
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/panel:approvals/)).toBeNull();
    expect(
      screen.getByRole("heading", { level: 1, name: "Manage" })
    ).toBeTruthy();
  });

  it("opens Access requests on the request in the address, as the email link did", () => {
    render(<ManageSectionPage id="requests" itemId="abc" />);
    expect(screen.getByText("panel:approvals:abc")).toBeTruthy();
  });

  it("opens Content lists on the list in the address", () => {
    persona = ME.legalTextManager;
    render(<ManageSectionPage id="lists" itemId="hearings" />);
    expect(screen.getByText("panel:lists:IAC:hearings")).toBeTruthy();
  });

  it("follows the permissions it is given, so a union of roles shows each section it holds", () => {
    persona = {
      ...ME.sysadminOnly,
      permissions: [...ME.sysadminOnly.permissions, "users.manage"],
    };
    render(<ManageSectionPage id="people" />);
    expect(screen.getByText("panel:people")).toBeTruthy();
  });

  it("keys Content lists and Templates by the jurisdiction, and says so when there is none (templates)", () => {
    persona = ME.jurisdictionAdministrator;
    jurisdiction = jurisdictionContextValue(ET, [ET]);
    const { unmount } = render(<ManageSectionPage id="templates" />);
    expect(screen.getByText("panel:templates:ET")).toBeTruthy();
    unmount();

    jurisdiction = jurisdictionContextValue(null, []);
    render(<ManageSectionPage id="templates" />);
    expect(screen.getByText(/Choose a jurisdiction to work in/)).toBeTruthy();
  });

  // gate phase-2-manage B5: the section mounts TemplatesRedirect, as the Admin tab does.
  it("goes to /admin/templates, once, with templates_redesign on (templates)", () => {
    persona = ME.jurisdictionAdministrator;
    templatesFlag = { enabled: true, loaded: true };
    const view = render(<ManageSectionPage id="templates" />);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/admin/templates");
    expect(screen.queryByText(/panel:templates/)).toBeNull();
    view.rerender(<ManageSectionPage id="templates" />);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("still shows the live editor with templates_redesign off (templates)", () => {
    persona = ME.jurisdictionAdministrator;
    templatesFlag = { enabled: false, loaded: true };
    render(<ManageSectionPage id="templates" />);
    expect(screen.getByText("panel:templates:IAC")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows 'Loading templates', no editor and no redirect, until the flags are read (templates)", () => {
    persona = ME.jurisdictionAdministrator;
    templatesFlag = { enabled: true, loaded: false };
    render(<ManageSectionPage id="templates" />);
    expect(screen.getByRole("status").textContent).toBe("Loading templates");
    expect(screen.queryByText(/panel:templates/)).toBeNull();
    expect(replace).not.toHaveBeenCalled();
  });

  it("waits for the jurisdiction before Templates and Content lists", () => {
    jurisdiction = NEUTRAL;
    persona = ME.jurisdictionAdministrator;
    const { unmount } = render(<ManageSectionPage id="templates" />);
    expect(screen.queryByText(/panel:templates/)).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    unmount();

    persona = ME.legalTextManager;
    render(<ManageSectionPage id="lists" />);
    expect(screen.queryByText(/panel:lists/)).toBeNull();
  });
});

describe("/admin with redesign_manage (AdminToManage)", () => {
  const admin = () =>
    render(
      <AdminToManage>
        <p>the old tabs</p>
      </AdminToManage>
    );

  it("shows the old tabs, unchanged, with the flag off", () => {
    flag = { enabled: false, loaded: true };
    search = "tab=users";
    admin();
    expect(screen.getByText("the old tabs")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("shows neither the tabs nor a redirect until the flags have been read", () => {
    flag = { enabled: true, loaded: false };
    admin();
    expect(screen.queryByText("the old tabs")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("sends /admin?tab=approvals&request=abc to /manage/requests/abc, with the query dropped", () => {
    search = "tab=approvals&request=abc";
    admin();
    expect(screen.queryByText("the old tabs")).toBeNull();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/manage/requests/abc");
  });

  it.each([
    ["", "/manage"],
    ["tab=users", "/manage/people"],
    ["tab=document-content", "/manage/lists"],
    ["tab=unknown", "/manage"],
  ])("sends /admin?%s to %s", (query, to) => {
    search = query;
    admin();
    expect(replace).toHaveBeenCalledWith(to);
  });

  it("does not send the same address twice when it re-renders", () => {
    search = "tab=users";
    const { rerender } = admin();
    rerender(
      <AdminToManage>
        <p>the old tabs</p>
      </AdminToManage>
    );
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("does not touch /admin/templates/**: the Admin layout holds no redirect and no flag", () => {
    const layout = readFileSync(join(ROOT, "app/admin/layout.tsx"), "utf8");
    expect(layout).not.toMatch(
      /redirect|replace|use-manage-flag|AdminToManage/
    );
    expect(readFileSync(join(ROOT, "app/admin/page.tsx"), "utf8")).toContain(
      "<AdminToManage>"
    );
  });
});

describe("the other /manage pages", () => {
  it("sends /manage/wording to Content lists (P:3291)", () => {
    expect(() => WordingPage()).toThrow("NEXT_REDIRECT");
    expect(redirected).toEqual(["/manage/lists"]);
  });

  it("shows the no-page notice and the Overview for an address under /manage that is no page", () => {
    render(ManageNoSuchPage());
    expect(screen.getByRole("status").textContent).toBe(
      "There’s no page at that address. Choose a section from the list."
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Manage" })
    ).toBeTruthy();
  });
});

describe("page titles and the pages on disk", () => {
  const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
  const title = (file: string) =>
    /metadata[^=]*=\s*\{\s*title:\s*"([^"]+)"/.exec(read(file))?.[1];

  const SECTION_PAGES: Array<[string, string[]]> = [
    ["templates", ["app/manage/templates/page.tsx"]],
    [
      "lists",
      ["app/manage/lists/page.tsx", "app/manage/lists/[listId]/page.tsx"],
    ],
    ["people", ["app/manage/people/page.tsx"]],
    [
      "requests",
      [
        "app/manage/requests/page.tsx",
        "app/manage/requests/[requestId]/page.tsx",
      ],
    ],
    [
      "jurisdictions",
      [
        "app/manage/jurisdictions/page.tsx",
        "app/manage/jurisdictions/new/page.tsx",
        "app/manage/jurisdictions/[code]/page.tsx",
      ],
    ],
    ["accounts", ["app/manage/accounts/page.tsx"]],
    ["admins", ["app/manage/admins/page.tsx"]],
    ["flags", ["app/manage/flags/page.tsx"]],
    ["feedback", ["app/manage/feedback/page.tsx"]],
  ];

  it("has a page for every section", () => {
    expect(SECTION_PAGES.map(([id]) => id).sort()).toEqual(
      MANAGE_SECTIONS.map((section) => section.id).sort()
    );
  });

  it.each(
    SECTION_PAGES
  )("%s: each page's metadata title is the section's name, and mounts that section", (id, files) => {
    const label = MANAGE_SECTIONS.find((section) => section.id === id)?.label;
    for (const file of files) {
      expect(title(file), file).toBe(label);
      // Content lists are drawn by their layout (so the page stays mounted between lists), which
      // mounts the section through `ManageListsRoute`; their pages draw nothing.
      if (id === "lists") {
        expect(read(file), file).not.toContain("ManageSectionPage");
        continue;
      }
      expect(read(file), file).toContain(`id="${id}"`);
    }
    if (id === "lists") {
      expect(read("app/manage/lists/layout.tsx")).toContain(
        "<ManageListsRoute"
      );
      expect(read("components/manage/content-lists-route.tsx")).toContain(
        `id="lists"`
      );
    }
  });

  it("titles /manage 'Manage'", () => {
    expect(title("app/manage/page.tsx")).toBe("Manage");
  });
});
