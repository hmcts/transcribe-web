import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse, Permission } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// S-6.1 second criterion, M-1, D37: the Overview's tiles show real counts and link to the fix.

let persona: MeResponse = ME.jurisdictionAdministrator;
let jurisdiction = jurisdictionContextValue(IAC, [IAC]);

const fetchPending = vi.fn();
const fetchTemplates = vi.fn();
const fetchContentLists = vi.fn();
const fetchAdminUsers = vi.fn();
const fetchAdminJurisdictions = vi.fn();
const fetchFeatureFlags = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/admin-access-requests-api", () => ({
  fetchPendingRequests: (...a: unknown[]) => fetchPending(...a),
}));
vi.mock("@/lib/templates-api", () => ({
  fetchTemplates: (...a: unknown[]) => fetchTemplates(...a),
}));
vi.mock("@/lib/admin-api", () => ({
  fetchContentLists: (...a: unknown[]) => fetchContentLists(...a),
}));
vi.mock("@/lib/admin-users-api", () => ({
  fetchAdminUsers: (...a: unknown[]) => fetchAdminUsers(...a),
}));
vi.mock("@/lib/admin-jurisdictions-api", () => ({
  fetchAdminJurisdictions: (...a: unknown[]) => fetchAdminJurisdictions(...a),
}));
vi.mock("@/lib/admin-feature-flags-api", () => ({
  fetchFeatureFlags: (...a: unknown[]) => fetchFeatureFlags(...a),
}));

import { ManageOverview } from "@/components/manage/overview";
import { notifyRequestsChanged } from "@/hooks/use-pending-request-count";

const ALL: Permission[] = [
  "app.access",
  "admin.access",
  "templates.manage",
  "legal_text.manage",
  "users.manage",
  "access.approve",
  "jurisdictions.manage",
  "feature_flags.manage",
];

const allSections: MeResponse = {
  ...ME.sysadminOnly,
  permissions: ALL,
};

const tpl = (name: string, stage: string, problems: string[] = []) => ({
  id: name,
  name,
  stage,
  problems,
});
const list = (items: Array<{ body?: string; retired?: boolean }>) => ({
  id: "l1",
  name: "List",
  parts: [{ id: "body", name: "Body", tag: "Body", kind: "long_text" }],
  items: items.map((it, i) => ({
    id: `i${i}`,
    title: `i${i}`,
    values: it.body === undefined ? {} : { body: it.body },
    retired: it.retired ?? false,
  })),
  used_by: [],
  parts_used_by: {},
});

function settle() {
  fetchPending.mockResolvedValue([{ id: "r1" }, { id: "r2" }]);
  fetchTemplates.mockResolvedValue([
    tpl("Decision", "live"),
    tpl("Directions", "draft", ["a", "b", "c"]),
  ]);
  fetchContentLists.mockResolvedValue([
    list([{ body: "x" }, {}, { retired: true }]),
  ]);
  fetchAdminUsers.mockResolvedValue({
    items: [{ pending: true }, { pending: false }],
    total: 2,
    page: 1,
    page_size: 100,
  });
  fetchAdminJurisdictions.mockResolvedValue([
    { code: "ET", stage: "live" },
    { code: "IAC", stage: "live" },
    { code: "SSCS", stage: "draft" },
  ]);
  fetchFeatureFlags.mockResolvedValue([
    { name: "dictation_enabled", value: true },
    { name: "transcript_announcements", value: false },
  ]);
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

const tile = (id: string) =>
  document.querySelector<HTMLElement>(`[data-overview-tile="${id}"]`);

async function rendered() {
  render(<ManageOverview />);
  await waitFor(() => expect(screen.queryAllByRole("status")).toHaveLength(0));
}

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  jurisdiction = jurisdictionContextValue(IAC, [IAC]);
  for (const fn of [
    fetchPending,
    fetchTemplates,
    fetchContentLists,
    fetchAdminUsers,
    fetchAdminJurisdictions,
    fetchFeatureFlags,
  ])
    fn.mockReset();
  settle();
  setVisibility("visible");
});
afterEach(() => setVisibility("visible"));

describe("the Overview page", () => {
  it("has one h1 'Manage' and names the jurisdiction in the subtitle", async () => {
    await rendered();
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["Manage"]);
    expect(
      screen.getByText(
        "What needs your attention in Immigration and Asylum Chamber."
      )
    ).toBeTruthy();
  });

  it("says BenchNotes when the caller holds no section of a jurisdiction", async () => {
    persona = {
      ...ME.sysadminOnly,
      permissions: ["app.access", "admin.access", "feature_flags.manage"],
    };
    await rendered();
    expect(
      screen.getByText("What needs your attention in BenchNotes.")
    ).toBeTruthy();
  });

  it("is 'not available in your role' with admin.access and no section", () => {
    persona = ME.judge;
    render(<ManageOverview />);
    expect(
      screen.getByRole("heading", { name: /not available in your role/ })
    ).toBeTruthy();
    expect(fetchPending).not.toHaveBeenCalled();
  });
});

describe("the tiles, with real data, each a single link to the fix", () => {
  it("shows every tile for a caller who holds every section, with counts from the endpoints", async () => {
    persona = allSections;
    await rendered();
    const links = screen
      .getAllByRole("link")
      .map((a) => [a.getAttribute("href"), a.textContent]);
    expect(links).toEqual([
      [
        "/manage/requests",
        expect.stringContaining("2 access requests waiting"),
      ],
      ["/manage/templates", expect.stringContaining("2 templates · 1 live")],
      [
        "/manage/lists",
        expect.stringContaining("1 content list · 1 item without wording"),
      ],
      ["/manage/people", expect.stringContaining("2 people")],
      [
        "/manage/jurisdictions",
        expect.stringContaining("2 jurisdictions live"),
      ],
      ["/manage/flags", expect.stringContaining("1 feature switched off")],
    ]);
    expect(fetchAdminUsers).toHaveBeenCalledWith({ page: 1, pageSize: 100 });
    expect(fetchTemplates).toHaveBeenCalledWith("IAC");
  });

  it("names the heading plus the line in each link, and says 'To do' where it needs attention", async () => {
    persona = allSections;
    await rendered();
    const requests = tile("requests") as HTMLElement;
    expect(requests.tagName).toBe("A");
    expect(requests.textContent).toContain("To do");
    expect(requests.textContent).toContain(
      "Approve or reject people asking to join."
    );
    expect(tile("templates")?.textContent).toContain(
      "“Directions” has 3 problems to fix."
    );
    expect(tile("templates")?.textContent).toContain("To do");
    expect(tile("lists")?.textContent).toContain("To do");
    expect(tile("people")?.textContent).toContain("1 not signed in yet.");
    expect(tile("people")?.textContent).not.toContain("To do");
    expect(tile("jurisdictions")?.textContent).toContain("ET and IAC");
    expect(tile("jurisdictions")?.textContent).not.toContain("To do");
    expect(tile("flags")?.textContent).toContain(
      "Collapse court announcements"
    );
    expect(tile("flags")?.textContent).not.toContain("To do");
  });

  it("uses the singular for one request and no 'To do' at none", async () => {
    persona = allSections;
    fetchPending.mockResolvedValue([{ id: "r1" }]);
    await rendered();
    expect(tile("requests")?.textContent).toContain("1 access request waiting");
    fetchPending.mockResolvedValue([]);
    act(() => notifyRequestsChanged());
    await waitFor(() =>
      expect(tile("requests")?.textContent).toContain(
        "0 access requests waiting"
      )
    );
    expect(tile("requests")?.textContent).not.toContain("To do");
  });

  it("is quiet when every template is complete and every item has wording", async () => {
    persona = allSections;
    fetchTemplates.mockResolvedValue([tpl("Decision", "live")]);
    fetchContentLists.mockResolvedValue([list([{ body: "x" }])]);
    await rendered();
    expect(tile("templates")?.textContent).toContain(
      "All templates are complete."
    );
    expect(tile("templates")?.textContent).not.toContain("To do");
    expect(tile("lists")?.textContent).toContain("Every item has its wording.");
    expect(tile("lists")?.textContent).not.toContain("To do");
  });

  it("leaves the 'not signed in' line out past 100 people", async () => {
    persona = allSections;
    fetchAdminUsers.mockResolvedValue({
      items: [{ pending: true }],
      total: 101,
      page: 1,
      page_size: 100,
    });
    await rendered();
    expect(tile("people")?.textContent).toContain("101 people");
    expect(tile("people")?.textContent).not.toContain("not signed in");
  });

  it("has no content lists tile from an API from before content lists", async () => {
    persona = allSections;
    fetchContentLists.mockResolvedValue(null);
    await rendered();
    expect(tile("lists")).toBeNull();
    expect(tile("people")).not.toBeNull();
  });

  it("shows the Templates tile without a read when there is no jurisdiction to work in", async () => {
    jurisdiction = jurisdictionContextValue(null, []);
    persona = {
      ...ME.jurisdictionAdministrator,
      active: { ...ME.jurisdictionAdministrator.active, jurisdiction: null },
    } as MeResponse;
    await rendered();
    expect(fetchTemplates).not.toHaveBeenCalled();
    expect(tile("templates")?.textContent).toContain(
      "Choose a jurisdiction to work in"
    );
  });
});

describe("a caller sees only the tiles of the sections they hold", () => {
  it("a jurisdiction administrator: requests, templates, people", async () => {
    persona = ME.jurisdictionAdministrator;
    await rendered();
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href"))
    ).toEqual(["/manage/requests", "/manage/templates", "/manage/people"]);
    expect(fetchContentLists).not.toHaveBeenCalled();
    expect(fetchAdminJurisdictions).not.toHaveBeenCalled();
    expect(fetchFeatureFlags).not.toHaveBeenCalled();
  });

  it("a legal text manager: one tile, and nothing else is read", async () => {
    persona = ME.legalTextManager;
    await rendered();
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href"))
    ).toEqual(["/manage/lists"]);
    expect(fetchPending).not.toHaveBeenCalled();
    expect(fetchTemplates).not.toHaveBeenCalled();
    expect(fetchAdminUsers).not.toHaveBeenCalled();
  });

  it("a super administrator: jurisdictions; no tile for All accounts", async () => {
    persona = ME.jurisdictionSuperAdministrator;
    await rendered();
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href"))
    ).toEqual(["/manage/jurisdictions"]);
  });

  it("a system administrator: flags, and no tile for Accounts, Super administrators or Feedback", async () => {
    persona = ME.sysadminOnly;
    await rendered();
    const hrefs = screen
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/manage/flags");
    expect(hrefs).not.toContain("/manage/accounts");
    expect(hrefs).not.toContain("/manage/admins");
    expect(hrefs).not.toContain("/manage/feedback");
  });
});

describe("loading and failing, tile by tile", () => {
  it("shows a status with a hidden 'Loading' while a tile reads", () => {
    persona = ME.jurisdictionAdministrator;
    for (const fn of [fetchPending, fetchTemplates, fetchAdminUsers])
      fn.mockReturnValue(new Promise(() => undefined));
    render(<ManageOverview />);
    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(3);
    expect(statuses[0].textContent).toBe("Loading Access requests");
    expect(statuses[0].querySelector(".sr-only")).not.toBeNull();
    // Not aria-busy: that on a live region holds its announcements back.
    for (const status of statuses)
      expect(status.closest("[aria-busy]")).toBeNull();
  });

  it("a tile that fails says so and offers Try again; the others still show", async () => {
    persona = allSections;
    fetchTemplates.mockRejectedValue(new Error("boom"));
    await rendered();
    const failed = tile("templates") as HTMLElement;
    expect(failed.tagName).not.toBe("A");
    expect(within(failed).getByRole("alert").textContent).toBe(
      "Could not load this."
    );
    expect(within(failed).queryByRole("link")).toBeNull();
    expect(tile("requests")?.textContent).toContain(
      "2 access requests waiting"
    );
    expect(tile("people")?.textContent).toContain("2 people");
    expect(tile("flags")?.tagName).toBe("A");

    fetchTemplates.mockResolvedValue([tpl("Decision", "live")]);
    fireEvent.click(within(failed).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(tile("templates")?.textContent).toContain("1 template · 1 live")
    );
    expect(tile("templates")?.tagName).toBe("A");
  });

  it("every tile can fail on its own", async () => {
    persona = allSections;
    for (const fn of [
      fetchPending,
      fetchTemplates,
      fetchContentLists,
      fetchAdminUsers,
      fetchAdminJurisdictions,
      fetchFeatureFlags,
    ])
      fn.mockRejectedValue(new Error("down"));
    await rendered();
    expect(screen.getAllByRole("alert")).toHaveLength(6);
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(
      6
    );
  });
});

describe("when the data is read again", () => {
  it("reads when the tab becomes visible and after a request is decided, not on a timer", async () => {
    persona = ME.jurisdictionAdministrator;
    await rendered();
    expect(fetchPending).toHaveBeenCalledTimes(1);

    fetchPending.mockResolvedValue([{ id: "r1" }]);
    act(() => {
      setVisibility("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetchPending).toHaveBeenCalledTimes(1);
    act(() => {
      setVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(tile("requests")?.textContent).toContain(
        "1 access request waiting"
      )
    );
    expect(fetchPending).toHaveBeenCalledTimes(2);

    fetchPending.mockResolvedValue([]);
    act(() => notifyRequestsChanged());
    await waitFor(() => expect(fetchPending).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(tile("requests")?.textContent).toContain(
        "0 access requests waiting"
      )
    );
  });

  it("keeps showing the tile while a later read is under way", async () => {
    persona = ME.jurisdictionAdministrator;
    await rendered();
    fetchPending.mockReturnValue(new Promise(() => undefined));
    act(() => notifyRequestsChanged());
    expect(screen.queryAllByRole("status")).toHaveLength(0);
    expect(tile("requests")?.textContent).toContain(
      "2 access requests waiting"
    );
  });
});
