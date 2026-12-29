import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue, NEUTRAL } from "@/lib/jurisdiction-context";
import { MANAGE_SECTIONS } from "@/lib/manage/sections";
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneH1,
} from "../a11y/structure";
import { ME } from "../access-helpers";
import { ET, IAC } from "../jurisdiction-helpers";

// DIAAT-564 M-1, S-6.1; AC-X2, X3, X9, X10, X11: the Manage shell, its sidebar by scope,
// the denied and no-page notices, the titles.

let persona: MeResponse = ME.jurisdictionAdministrator;
let jurisdiction = jurisdictionContextValue(IAC, [IAC]);
let pathname = "/manage";
const mockFetchPending = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("@/lib/admin-access-requests-api", () => ({
  fetchPendingRequests: (...args: unknown[]) => mockFetchPending(...args),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The live panels and the Overview (which reads six endpoints) are tested on their own.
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
vi.mock("@/components/manage/requests/requests-page", () => ({
  RequestsPage: () => <p>panel:approvals</p>,
}));
vi.mock("@/components/manage/content-lists", () => ({
  ManageLists: () => <p>panel:lists</p>,
}));
vi.mock("@/components/admin/templates-editor", () => ({
  TemplatesEditor: () => <p>panel:templates</p>,
}));

import NoSuchPagePage from "@/app/manage/[...rest]/page";
import { ManageDraftProvider } from "@/components/manage/manage-draft-context";
import { NO_PAGE_MESSAGE } from "@/components/manage/manage-notice";
import { ManageSectionPage } from "@/components/manage/manage-section-page";
import { ManageShell } from "@/components/manage/manage-shell";

const ROOT = join(__dirname, "../..");

function shell(body: React.ReactNode = <p>the body</p>) {
  return render(
    <ManageDraftProvider>
      <ManageShell>{body}</ManageShell>
    </ManageDraftProvider>
  );
}

const requests = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

/** The sidebar as [kind, text] in document order: group labels and links. */
function sidebar() {
  const nav = screen.getByRole("navigation", { name: "Manage" });
  return [...nav.querySelectorAll("[data-manage-group], a")].map((element) => {
    // What is heard: the decorative chip is left out.
    const heard = element.cloneNode(true) as Element;
    for (const hidden of heard.querySelectorAll('[aria-hidden="true"]')) {
      hidden.remove();
    }
    return [
      element.hasAttribute("data-manage-group") ? "group" : "link",
      (heard.textContent ?? "").replace(/\s+/g, " ").trim(),
    ];
  });
}

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  jurisdiction = jurisdictionContextValue(IAC, [IAC]);
  pathname = "/manage";
  mockFetchPending.mockReset();
  mockFetchPending.mockResolvedValue([]);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the sidebar, by scope", () => {
  it("is a navigation named Manage, with Overview first, then this jurisdiction's sections, in table order", () => {
    shell();
    expect(sidebar()).toEqual([
      ["link", "Overview"],
      ["group", "Immigration and Asylum Chamber"],
      ["link", "Templates"],
      ["link", "People"],
      ["link", "Access requests"],
    ]);
  });

  it("shows a jurisdiction administrator no whole-service group", () => {
    shell();
    expect(screen.queryByText("Whole service")).toBeNull();
  });

  it("shows a jurisdiction super administrator the whole service only, with no jurisdiction group", () => {
    persona = ME.jurisdictionSuperAdministrator;
    shell();
    expect(sidebar()).toEqual([
      ["link", "Overview"],
      ["group", "Whole service"],
      ["link", "Jurisdictions"],
      ["link", "All accounts"],
    ]);
  });

  it("shows a legal text manager Content lists only", () => {
    persona = ME.legalTextManager;
    shell();
    expect(sidebar()).toEqual([
      ["link", "Overview"],
      ["group", "Immigration and Asylum Chamber"],
      ["link", "Content lists"],
    ]);
  });

  it("shows the system administrator the whole-service sections, Super administrators, Feature flags and Feedback", () => {
    persona = ME.sysadminOnly;
    jurisdiction = jurisdictionContextValue(null, []);
    shell();
    expect(sidebar()).toEqual([
      ["link", "Overview"],
      ["group", "Whole service"],
      ["link", "Super administrators"],
      ["link", "Feature flags"],
      ["link", "Feedback"],
    ]);
  });

  it("shows both groups for permissions of two roles merged (DIAAT-555), in table order", () => {
    persona = {
      ...ME.jurisdictionAdministrator,
      permissions: [
        ...ME.jurisdictionAdministrator.permissions,
        ...ME.sysadminOnly.permissions,
      ],
    };
    shell();
    expect(sidebar().map(([, text]) => text)).toEqual([
      "Overview",
      "Immigration and Asylum Chamber",
      "Templates",
      "People",
      "Access requests",
      "Whole service",
      "Super administrators",
      "Feature flags",
      "Feedback",
    ]);
  });

  it("names the jurisdiction of the group with a decorative code chip", () => {
    jurisdiction = jurisdictionContextValue(ET, [ET]);
    shell();
    const group = screen.getByText("Employment Tribunal").closest("p");
    const chip = group?.querySelector('[aria-hidden="true"]');
    expect(chip?.textContent).toBe("ET");
  });

  it("falls back to the jurisdiction of the active role before the jurisdiction has loaded", () => {
    jurisdiction = NEUTRAL;
    shell();
    expect(
      screen.getByText("Immigration and Asylum Chamber").closest("p")
    ).toBeTruthy();
  });

  it("links every section to its own address", () => {
    persona = {
      ...ME.jurisdictionAdministrator,
      permissions: MANAGE_SECTIONS.flatMap((section) => section.anyOf).concat(
        "admin.access"
      ),
    };
    shell();
    const nav = screen.getByRole("navigation", { name: "Manage" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"))
    ).toEqual(["/manage", ...MANAGE_SECTIONS.map((section) => section.href)]);
  });

  it("has Overview first for every persona that sees Manage", () => {
    for (const who of [
      ME.legalTextManager,
      ME.jurisdictionAdministrator,
      ME.jurisdictionSuperAdministrator,
      ME.sysadminOnly,
    ]) {
      persona = who;
      const { unmount } = shell();
      expect(sidebar()[0]).toEqual(["link", "Overview"]);
      unmount();
    }
  });

  it("draws no sidebar for someone with admin.access and no section, only the page", () => {
    persona = { ...ME.judge, permissions: ["admin.access"] };
    shell();
    expect(screen.queryByRole("navigation", { name: "Manage" })).toBeNull();
    expect(screen.getByText("the body")).toBeTruthy();
  });
});

describe("the current link", () => {
  const current = () =>
    screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("aria-current") === "page")
      .map((link) => link.textContent);

  it("is Overview at /manage", () => {
    shell();
    expect(current()).toEqual(["Overview"]);
  });

  it("is the section at its address, and for an item page of it", () => {
    pathname = "/manage/people";
    shell();
    expect(current()).toEqual(["People"]);
    cleanup();
    pathname = "/manage/requests/abc";
    shell();
    expect(current()).toEqual(["Access requests"]);
  });

  it("is Overview where the body shows the Overview: a section this role cannot use, or no section", () => {
    pathname = "/manage/flags";
    shell();
    expect(current()).toEqual(["Overview"]);
    cleanup();
    pathname = "/manage/nothing-here";
    shell();
    expect(current()).toEqual(["Overview"]);
  });
});

describe("the badge slot on Access requests", () => {
  it("is empty when nothing is waiting", async () => {
    shell();
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalledTimes(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("has the accessible name 'N waiting', on the link of Access requests only, read by the shell itself", async () => {
    mockFetchPending.mockResolvedValue(requests(3));
    // Mounted the way the layout mounts it: no counts prop.
    shell();
    const badge = await screen.findByRole("img", { name: "3 waiting" });
    expect(badge.textContent).toBe("3");
    expect(badge.closest("a")?.getAttribute("href")).toBe("/manage/requests");
    expect(
      screen.getByRole("link", { name: /Access requests/ }).textContent
    ).toContain("3");
    expect(mockFetchPending).toHaveBeenCalledTimes(1);
  });

  it("shows no badge, and makes no read, for someone who cannot approve requests", async () => {
    persona = ME.legalTextManager;
    mockFetchPending.mockResolvedValue(requests(3));
    shell();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("img")).toBeNull();
    expect(mockFetchPending).not.toHaveBeenCalled();
  });

  it("shows no badge, and no error, when the read fails", async () => {
    mockFetchPending.mockRejectedValue(new Error("down"));
    shell();
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the denied notice", () => {
  it("says which section, in which jurisdiction, for a section of this jurisdiction", () => {
    pathname = "/manage/lists";
    render(
      <ManageDraftProvider>
        <ManageShell>
          <ManageSectionPage id="lists" />
        </ManageShell>
      </ManageDraftProvider>
    );
    const notice = screen.getByRole("status");
    expect(notice.textContent).toBe(
      "You don’t have access to Content lists in Immigration and Asylum Chamber. Ask an administrator if you need it."
    );
    // Words and an icon, not colour alone (AC-X11).
    expect(notice.querySelector("svg")).toBeTruthy();
    expect(notice.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    // Then the Overview, at the same address, with the panel not mounted.
    expect(
      screen.getByRole("heading", { level: 1, name: "Manage" })
    ).toBeTruthy();
    expect(screen.queryByText("panel:lists")).toBeNull();
  });

  it("names no jurisdiction for a whole-service section", () => {
    pathname = "/manage/flags";
    render(
      <ManageDraftProvider>
        <ManageShell>
          <ManageSectionPage id="flags" />
        </ManageShell>
      </ManageDraftProvider>
    );
    expect(screen.getByRole("status").textContent).toBe(
      "You don’t have access to Feature flags. Ask an administrator if you need it."
    );
  });

  it("is a status, not an alert, and the page keeps one h1", () => {
    render(
      <ManageDraftProvider>
        <ManageShell>
          <ManageSectionPage id="flags" />
        </ManageShell>
      </ManageDraftProvider>
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expectOneH1(document.body);
  });

  it("is not shown, and the panel is, when the role can use the section", () => {
    pathname = "/manage/people";
    render(
      <ManageDraftProvider>
        <ManageShell>
          <ManageSectionPage id="people" />
        </ManageShell>
      </ManageDraftProvider>
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("panel:people")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 1, name: "People" })
    ).toBeTruthy();
  });
});

describe("an address that names no section", () => {
  it("says there is no page there, inside the shell, with the sidebar to choose from", () => {
    pathname = "/manage/nothing-here";
    render(
      <ManageDraftProvider>
        <ManageShell>{NoSuchPagePage()}</ManageShell>
      </ManageDraftProvider>
    );
    expect(screen.getByRole("status").textContent).toBe(NO_PAGE_MESSAGE);
    expect(NO_PAGE_MESSAGE).toBe(
      "There’s no page at that address. Choose a section from the list."
    );
    expect(screen.getByRole("navigation", { name: "Manage" })).toBeTruthy();
    expectOneH1(document.body);
  });
});

describe("page titles (AC-X9)", () => {
  it("is the Overview's title where the Overview is shown in place of a section the role cannot use", () => {
    render(
      <ManageDraftProvider>
        <ManageShell>
          <ManageSectionPage id="flags" />
        </ManageShell>
      </ManageDraftProvider>
    );
    expect(document.title).toBe("Manage \u2013 BenchNotes");
  });

  it("is 'Page not found' for an address that names no section, and holds no name or email", () => {
    render(
      <ManageDraftProvider>
        <ManageShell>{NoSuchPagePage()}</ManageShell>
      </ManageDraftProvider>
    );
    expect(document.title).toBe("Page not found \u2013 BenchNotes");
  });
});

describe("structure (AC-X9, AC-X10)", () => {
  it("adds no main landmark of its own, has unique ids and every link named", () => {
    shell(<h1 tabIndex={-1}>Manage</h1>);
    expect(document.querySelectorAll('main, [role="main"]').length).toBe(0);
    expectNoDuplicateIds(document.body);
    expectAccessibleNames(document.body);
  });

  it("draws the sidebar's group names as labels, not headings, so the page's h1 is the first heading", () => {
    persona = {
      ...ME.jurisdictionAdministrator,
      permissions: [
        ...ME.jurisdictionAdministrator.permissions,
        ...ME.sysadminOnly.permissions,
      ],
    };
    shell(<h1 tabIndex={-1}>Manage</h1>);
    const nav = screen.getByRole("navigation", { name: "Manage" });
    expect(
      nav.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]").length
    ).toBe(0);
    const headings = [...document.querySelectorAll("h1, h2")].map(
      (heading) => heading.tagName
    );
    expect(headings).toEqual(["H1"]);
    // Each list is still named by its group label.
    expect(
      within(nav).getByRole("list", { name: "Immigration and Asylum Chamber" })
    ).toBeTruthy();
    expect(
      within(nav).getByRole("list", { name: "Whole service" })
    ).toBeTruthy();
  });

  it("gives the page h1 a tabindex so the route focus can land on it", () => {
    persona = ME.jurisdictionAdministrator;
    pathname = "/manage/people";
    render(
      <ManageDraftProvider>
        <ManageShell>
          <ManageSectionPage id="people" />
        </ManageShell>
      </ManageDraftProvider>
    );
    expect(
      screen.getByRole("heading", { level: 1 }).getAttribute("tabindex")
    ).toBe("-1");
  });

  it("uses the header-height variable, never a fixed 56 px, and the layout the prototype has", () => {
    const source = (file: string) => readFileSync(join(ROOT, file), "utf8");
    const shellSource = source("components/manage/manage-shell.tsx");
    const navSource = source("components/manage/manage-nav.tsx");
    expect(shellSource).toContain("grid-cols-[240px_minmax(0,1fr)]");
    expect(shellSource).toContain("max-w-[1080px]");
    expect(shellSource).toContain("max-[760px]:grid-cols-1");
    expect(navSource).toContain("sticky top-[var(--chrome-top)]");
    expect(navSource).toContain("max-[760px]:static");
    expect(`${shellSource}${navSource}`).not.toMatch(/\b56px\b|top-14/);
    // Forced colours keep the current item's border.
    expect(navSource).toContain(
      "forced-colors:aria-[current=page]:border-[CanvasText]"
    );
    expect(source("components/manage/manage-notice.tsx")).toContain(
      "forced-colors:border-[CanvasText]"
    );
  });
});
