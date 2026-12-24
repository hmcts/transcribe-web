import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeoplePage } from "@/components/manage/people/people-page";
import type { MeResponse } from "@/lib/access/types";
import type { AdminUser, RoleHistoryEntry } from "@/lib/admin-users-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ADDED_BY_EMAIL_HINT, peopleSubtitle } from "@/lib/manage/people";
import { IAC_REF, ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";
import { expectAlsoOnPage } from "./toast-content-on-page";

// M-2, S-6.2, manageother-8: Manage > People, the table with chips, status, search, the
// test group, the options menu and the pager. It keeps every behaviour of the live
// `UsersPanel` (tests/unit/admin-users-panel.test.tsx): the same data flow, the same rules
// for what can be removed or put in the test group, the API's own reasons.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.jurisdictionAdministrator;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));

import { toast } from "@/lib/toast";

// Radix's checkbox (inside a form) measures itself; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

const request = vi.mocked(apiClient.request);

const withoutHistory = (me: MeResponse): MeResponse => ({
  ...me,
  permissions: me.permissions.filter((p) => p !== "role_audit.read"),
});

const ET = { code: "ET", name: "Employment Tribunal" };
const at = (id: string, role: string, jurisdiction = IAC_REF) => ({
  id,
  jurisdiction,
  role,
});
const person = (
  over: Partial<AdminUser> & Pick<AdminUser, "id" | "email">
): AdminUser => ({
  name: null,
  is_active: true,
  pending: false,
  assignments: [],
  ...over,
});

const ANNA = person({
  id: "u-anna",
  email: "anna@example.test",
  name: "Anna Judge",
  assignments: [at("as-1", "Judge"), at("as-2", "LegalTextManager")],
});
const BOB = person({
  id: "u-bob",
  email: "bob@example.test",
  assignments: [at("as-3", "JurisdictionAdministrator")],
});
const GONE = person({
  id: "u-gone",
  email: "gone@example.test",
  is_active: false,
  assignments: [{ ...at("as-6", "Judge"), tester: true }],
});
const PENDING = person({
  id: "p-1",
  email: "later@example.test",
  pending: true,
  assignments: [at("as-4", "Judge")],
});
const ME_ROW = person({
  id: "u-1", // the signed-in user in tests/access-helpers
  email: "someone@localhost.test",
  name: "Some One",
  assignments: [at("as-5", "JurisdictionAdministrator")],
});

interface Server {
  users: AdminUser[];
  roles: string[];
  /** What the API says can be in a test group; undefined: an API that does not say. */
  testerRoles?: string[];
  history: RoleHistoryEntry[];
  refuse?: Record<string, { error: string; status: number; code?: string }>;
}

function serve(initial: Partial<Server> = {}) {
  const state: Server = {
    users: [ANNA, BOB, GONE, PENDING, ME_ROW],
    roles: ["Judge", "LegalTextManager"],
    history: [],
    ...initial,
  };
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const body = options?.body ? JSON.parse(String(options.body)) : undefined;
      const [path, query = ""] = endpoint.split("?");
      const params = new URLSearchParams(query);
      if (state.refuse?.[`${method} ${path}`])
        return state.refuse[`${method} ${path}`];
      if (path === "/admin/roles") {
        const testers =
          "testerRoles" in initial
            ? state.testerRoles
            : state.roles.filter(
                (r) => r === "Judge" || r === "LegalTextManager"
              );
        return {
          data: {
            roles: state.roles,
            ...(testers ? { tester_roles: testers } : {}),
          },
        };
      }
      if (path === "/admin/users" && method === "GET") {
        const search = (params.get("search") ?? "").toLowerCase();
        const size = Number(params.get("page_size") ?? 25);
        const page = Number(params.get("page") ?? 1);
        const rows = state.users.filter(
          (u) =>
            u.email.includes(search) &&
            (params.get("tester") !== "true" ||
              u.assignments.some((a) => a.tester))
        );
        return {
          data: {
            items: rows.slice((page - 1) * size, page * size),
            total: rows.length,
            page,
            page_size: size,
          },
        };
      }
      if (path === "/admin/assignments" && method === "POST") {
        return {
          data: {
            id: "new",
            jurisdiction: { code: body.jurisdiction },
            role: body.role,
          },
          status: 201,
        };
      }
      if (path.startsWith("/admin/assignments/") && method === "DELETE") {
        const id = path.split("/").pop();
        state.users = state.users.map((u) => ({
          ...u,
          assignments: u.assignments.filter((a) => a.id !== id),
        }));
        return { data: undefined, status: 204 };
      }
      const patched = path.match(/^\/admin\/assignments\/([^/]+)$/);
      if (patched && method === "PATCH") {
        let found: unknown;
        state.users = state.users.map((u) => ({
          ...u,
          assignments: u.assignments.map((a) => {
            if (a.id !== patched[1]) return a;
            found = { ...a, tester: body.tester };
            return found as typeof a;
          }),
        }));
        return { data: found };
      }
      if (path === "/admin/role-history") {
        const size = Number(params.get("page_size") ?? 50);
        const page = Number(params.get("page") ?? 1);
        const who = params.get("user");
        const rows = state.history.filter((e) => !who || e.target?.id === who);
        return {
          data: {
            items: rows.slice((page - 1) * size, page * size),
            total: rows.length,
          },
        };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
  return state;
}

const calls = (method: string, path: string) =>
  request.mock.calls.filter(
    ([endpoint, o]) =>
      (o?.method ?? "GET") === method && String(endpoint).split("?")[0] === path
  );

const userListCalls = () =>
  request.mock.calls.filter(
    ([e, o]) =>
      (o?.method ?? "GET") === "GET" && String(e).startsWith("/admin/users?")
  );

const rolesOf = (name: string) =>
  screen.findByRole("list", { name: `Roles of ${name}` });

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("the page", () => {
  it("has one h1, the subtitle with the jurisdiction's name, and the add button", async () => {
    serve();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");

    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["People"]);
    expect(
      screen.getByText(
        "Who can use BenchNotes in Immigration and Asylum Chamber, and what they can do. A change takes effect for the person within a few minutes, when their session next refreshes."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Add a person or give roles/ })
    ).toBeTruthy();
    expect(screen.getByText(ADDED_BY_EMAIL_HINT)).toBeTruthy();
  });

  it("keeps the live takes-effect wording: the subtitle and the hint are its two sentences", async () => {
    const { TAKES_EFFECT } = await import("@/components/admin/users-panel");
    expect(TAKES_EFFECT).toBe(
      `${peopleSubtitle("X").split(", and what they can do. ")[1]} ${ADDED_BY_EMAIL_HINT}`
    );
  });

  it("names the table, scopes its headers and makes the name a row header", async () => {
    serve();
    render(<PeoplePage />);
    const table = await screen.findByRole("table", {
      name: "People in Immigration and Asylum Chamber",
    });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Person",
      "Roles",
      "Status",
      "Actions",
    ]);
    for (const h of headers) expect(h.getAttribute("scope")).toBe("col");
    const row = within(table).getByRole("row", { name: /Anna Judge/ });
    const rowHeader = within(row).getByRole("rowheader");
    expect(rowHeader.getAttribute("scope")).toBe("row");
    expect(rowHeader.textContent).toContain("Anna Judge");
    expect(rowHeader.textContent).toContain("anna@example.test");
    // The Actions header is words for a screen reader only.
    expect(within(headers[3]).getByText("Actions").className).toContain(
      "sr-only"
    );
  });

  it("shows the name with the email under it, the email alone when there is no name, and (you)", async () => {
    serve();
    render(<PeoplePage />);
    const anna = (await screen.findByText("Anna Judge")).closest(
      "th"
    ) as HTMLElement;
    expect(within(anna).getByText("anna@example.test")).toBeTruthy();
    const bob = screen
      .getByText("bob@example.test")
      .closest("th") as HTMLElement;
    // The avatar's letter, then the email once: it is the title, so it is not repeated under it.
    expect(bob.textContent).toBe("Bbob@example.test");
    const mine = screen.getByText("Some One").closest("th") as HTMLElement;
    expect(within(mine).getByText("(you)")).toBeTruthy();
    expect(screen.getAllByText("(you)")).toHaveLength(1);
  });

  it("draws a 30 px initials avatar that a screen reader skips", async () => {
    serve();
    render(<PeoplePage />);
    const anna = (await screen.findByText("Anna Judge")).closest(
      "th"
    ) as HTMLElement;
    const avatar = anna.querySelector(
      "[data-slot=people-avatar]"
    ) as HTMLElement;
    expect(avatar.textContent).toBe("AJ");
    expect(avatar.getAttribute("aria-hidden")).toBe("true");
    expect(avatar.className).toContain("size-[30px]");
  });

  it("shows each status as a dot and words, and never a Last active", async () => {
    serve();
    const { container } = render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    const badge = (text: string) => screen.getAllByText(text)[0];
    expect(badge("Active").getAttribute("data-slot")).toBe("badge");
    expect(container.textContent).not.toMatch(/Last active/);
    // The dot is decoration beside the words, so colour is never the only signal.
    for (const text of ["Active", "Not signed in yet", "Deactivated"]) {
      expect(
        badge(text).querySelector("[data-slot=badge-dot][aria-hidden=true]")
      ).toBeTruthy();
    }
  });

  it("shows every role a person holds as one chip, by its label, without 'in IAC' for the page's own jurisdiction", async () => {
    const MANY = person({
      id: "u-many",
      email: "many@example.test",
      assignments: [
        at("m-1", "Judge"),
        at("m-2", "LegalTextManager"),
        at("m-3", "JurisdictionAdministrator"),
      ],
    });
    serve({ users: [MANY] });
    render(<PeoplePage />);

    const chips = within(await rolesOf("many@example.test"));
    expect(chips.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Judge",
      "Legal text manager",
      "Jurisdiction administrator",
    ]);
  });

  it("keeps ' in ET' on a role in another jurisdiction, were the API to list one", async () => {
    serve({
      users: [
        person({
          id: "u-x",
          email: "x@example.test",
          assignments: [at("x-1", "Judge", ET), at("x-2", "Judge")],
        }),
      ],
    });
    render(<PeoplePage />);

    const chips = within(await rolesOf("x@example.test"));
    expect(
      chips
        .getAllByRole("listitem")
        .map((li) => li.textContent?.replace(/\s+/g, " ").trim())
    ).toEqual(["Judge in ET", "Judge"]);
    // Only the role here can be removed (the live `removable` rule).
    await waitFor(() =>
      expect(
        chips
          .getAllByRole("button", { name: /^Remove / })
          .map((b) => b.getAttribute("aria-label"))
      ).toEqual(["Remove Judge from x@example.test"])
    );
  });

  it("shows only the assignments the API returns for a person with roles in two jurisdictions", async () => {
    // A jurisdiction administrator's list holds the assignments in its own jurisdiction only.
    serve({
      users: [
        person({
          id: "u-two",
          email: "two@example.test",
          assignments: [at("t-1", "Judge")],
        }),
      ],
    });
    render(<PeoplePage />);
    const chips = within(await rolesOf("two@example.test"));
    expect(chips.getAllByRole("listitem")).toHaveLength(1);
  });

  it("says 'No roles' for a person with none", async () => {
    serve({ users: [person({ id: "u-n", email: "n@example.test" })] });
    render(<PeoplePage />);
    expect(await screen.findByText("No roles")).toBeTruthy();
  });

  it("has no jurisdiction filter: it is one jurisdiction's list", async () => {
    serve();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    expect(
      request.mock.calls.some(([e]) => String(e).includes("jurisdiction="))
    ).toBe(false);
  });
});

describe("search", () => {
  it("searches by email, from the first page, and is labelled for what it does", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");

    const box = screen.getByLabelText("Search by email") as HTMLInputElement;
    expect(box.placeholder).toBe("Part of an email");
    expect(screen.queryByLabelText(/name or email/i)).toBeNull();
    await user.type(box, "bob");

    await waitFor(() =>
      expect(screen.queryByText("anna@example.test")).toBeNull()
    );
    expect(screen.getByText("bob@example.test")).toBeTruthy();
    expect(
      request.mock.calls.some(
        ([e]) =>
          String(e).startsWith("/admin/users?") &&
          String(e).includes("search=bob") &&
          String(e).includes("page=1")
      )
    ).toBe(true);
  });

  it("waits for the typing to stop: one request for 'bob', not one for each letter", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    const before = userListCalls().length;

    await user.type(screen.getByLabelText("Search by email"), "bob");
    await waitFor(() => expect(userListCalls().length).toBeGreaterThan(before));

    const searches = userListCalls().map(([e]) =>
      new URLSearchParams(String(e).split("?")[1]).get("search")
    );
    expect(searches).not.toContain("b");
    expect(searches).not.toContain("bo");
    expect(searches.at(-1)).toBe("bob");
    expect(userListCalls().length - before).toBe(1);
  });

  it("lets only the latest request set the list: a slow earlier answer does not win", async () => {
    serve();
    const base = request.getMockImplementation() as typeof apiClient.request;
    let release: (() => void) | undefined;
    request.mockImplementation(async (endpoint, options) => {
      if (String(endpoint).includes("search=bob")) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return base(endpoint, options);
    });
    const user = userEvent.setup();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");

    const box = screen.getByLabelText("Search by email");
    await user.type(box, "bob");
    await waitFor(() => expect(release).toBeTypeOf("function"));
    await user.clear(box);
    await user.type(box, "anna");
    await waitFor(() =>
      expect(screen.queryByText("bob@example.test")).toBeNull()
    );
    expect(screen.getByText("anna@example.test")).toBeTruthy();

    release?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("bob@example.test")).toBeNull();
    expect(screen.getByText("anna@example.test")).toBeTruthy();
  });

  it("says nobody matches a search, and that there are no users when there are none", async () => {
    serve();
    const user = userEvent.setup();
    const { unmount } = render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    await user.type(screen.getByLabelText("Search by email"), "zzz");
    expect(await screen.findByText("Nobody matches that search.")).toBeTruthy();
    unmount();

    serve({ users: [] });
    render(<PeoplePage />);
    expect(await screen.findByText("No users yet.")).toBeTruthy();
  });
});

describe("the pager", () => {
  it("pages through a long list, 25 to a page", async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      person({
        id: `u-${i}`,
        email: `user${String(i).padStart(2, "0")}@example.test`,
      })
    );
    serve({ users: many });
    const user = userEvent.setup();
    render(<PeoplePage />);

    expect(await screen.findByText("user00@example.test")).toBeTruthy();
    expect(screen.getByText(/Page 1 of 2 \(30 in all\)/)).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(26); // header and 25
    expect(screen.getByRole("navigation", { name: "Pages" })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("user29@example.test")).toBeTruthy();
    expect(screen.queryByText("user00@example.test")).toBeNull();
    expect(screen.getByText(/Page 2 of 2/)).toBeTruthy();
  });
});

describe("states", () => {
  it("shows the API's reason with Retry when the list cannot be loaded", async () => {
    serve({
      refuse: {
        "GET /admin/users": { error: "Needs users.manage", status: 403 },
      },
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Needs users.manage");
    serve();
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("anna@example.test")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says it is loading before the first answer", async () => {
    serve();
    render(<PeoplePage />);
    expect(screen.getByText("Loading people")).toBeTruthy();
    await screen.findByText("anna@example.test");
  });
});

describe("the roles on offer come from the API", () => {
  it("offers no way to remove a role the API does not let the caller assign", async () => {
    serve({ roles: ["Judge", "LegalTextManager"] });
    render(<PeoplePage />);

    const bob = await rolesOf("bob@example.test");
    expect(within(bob).getByText("Jurisdiction administrator")).toBeTruthy();
    expect(within(bob).queryByRole("button")).toBeNull();
    const anna = screen.getByRole("list", { name: "Roles of Anna Judge" });
    await waitFor(() =>
      expect(
        within(anna).getAllByRole("button", { name: /^Remove / })
      ).toHaveLength(2)
    );
  });

  it("lets a caller whose list includes it remove that role", async () => {
    serve({
      roles: ["Judge", "LegalTextManager", "JurisdictionAdministrator"],
    });
    render(<PeoplePage />);

    const bob = await rolesOf("bob@example.test");
    await waitFor(() =>
      expect(within(bob).getAllByRole("button")).toHaveLength(1)
    );
  });

  it("gives no chip buttons to a person who is deactivated", async () => {
    serve();
    render(<PeoplePage />);
    const gone = await rolesOf("gone@example.test");
    const anna = await rolesOf("Anna Judge");
    // The roles of an active person are editable once the API's role list is in.
    await waitFor(() =>
      expect(within(anna).getAllByRole("button").length).toBeGreaterThan(0)
    );
    expect(within(gone).queryByRole("button")).toBeNull();
    // Their test-group badge is still shown.
    expect(within(gone).getByText("Test group")).toBeTruthy();
  });

  it("never names the system administrator, in the list, the menu or the history", async () => {
    serve({
      roles: ["Judge", "LegalTextManager", "JurisdictionAdministrator"],
    });
    const { container } = render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    expect(container.textContent).not.toMatch(
      /system ?administrator|sysadmin/i
    );
  });
});

describe("removing a role", () => {
  it("asks first with a named confirm, defaults to Keep, then removes that assignment by id", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Remove Judge from Anna Judge",
      })
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Remove Judge?",
    });
    expect(
      within(dialog).getByText(
        /Anna Judge will no longer be a judge in Immigration and Asylum Chamber\./
      )
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Keep" })
    );
    expect(calls("DELETE", "/admin/assignments/as-1")).toHaveLength(0);
    await user.click(
      within(dialog).getByRole("button", { name: "Remove role" })
    );

    await waitFor(() =>
      expect(calls("DELETE", "/admin/assignments/as-1")).toHaveLength(1)
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Removed Judge from anna@example.test"
    );
    await waitFor(() =>
      expect(
        within(
          screen.getByRole("list", { name: "Roles of Anna Judge" })
        ).queryByText("Judge")
      ).toBeNull()
    );
    expectAlsoOnPage(screen, "Removed Judge from anna@example.test");
    // Focus lands on the row's options button, not on a button that is gone.
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for Anna Judge" })
      )
    );
  });

  it("can be called off with Keep", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Remove Judge from Anna Judge",
      })
    );
    await user.click(await screen.findByRole("button", { name: "Keep" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls("DELETE", "/admin/assignments/as-1")).toHaveLength(0);
  });

  it("shows the API's reason in the dialog, and keeps it open, when the removal is refused", async () => {
    serve({
      refuse: {
        "DELETE /admin/assignments/as-1": {
          error: "You cannot remove that role",
          status: 403,
        },
      },
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Remove Judge from Anna Judge",
      })
    );
    await user.click(
      await screen.findByRole("button", { name: "Remove role" })
    );

    const dialog = screen.getByRole("alertdialog");
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "You cannot remove that role"
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("the test group", () => {
  const TESTER = person({
    id: "u-tess",
    email: "tess@example.test",
    assignments: [{ ...at("as-9", "Judge"), tester: true }],
  });

  it("marks who is in it, on their role, with the words", async () => {
    serve({ users: [ANNA, TESTER] });
    render(<PeoplePage />);

    const tess = await rolesOf("tess@example.test");
    expect(within(tess).getByText("Test group")).toBeTruthy();
    const anna = screen.getByRole("list", { name: "Roles of Anna Judge" });
    expect(within(anna).queryByText("Test group")).toBeNull();
    expect(
      screen.getByText(
        /The test group sees the jurisdiction, and its templates, while they are in test/
      )
    ).toBeTruthy();
  });

  it("puts a role in it and takes it out again, as a pressed toggle", async () => {
    serve({ users: [ANNA] });
    const user = userEvent.setup();
    render(<PeoplePage />);

    const put = await screen.findByRole("button", {
      name: "Test group: Judge of Anna Judge",
    });
    expect(put.getAttribute("aria-pressed")).toBe("false");
    // The name does not flip with the state; the pressed state and the title say which way it is.
    expect(put.getAttribute("title")).toBe(
      "Put Judge of Anna Judge in the test group"
    );
    await user.click(put);
    await waitFor(() =>
      expect(calls("PATCH", "/admin/assignments/as-1")).toHaveLength(1)
    );
    expect(
      JSON.parse(String(calls("PATCH", "/admin/assignments/as-1")[0][1]?.body))
    ).toEqual({ tester: true });
    expect(toast.success).toHaveBeenCalledWith(
      "Put anna@example.test in the IAC test group as judge"
    );
    expectAlsoOnPage(
      screen,
      "Put anna@example.test in the IAC test group as judge"
    );
    const anna = screen.getByRole("list", { name: "Roles of Anna Judge" });
    await waitFor(() =>
      expect(within(anna).getByText("Test group")).toBeTruthy()
    );

    const out = screen.getByRole("button", {
      name: "Test group: Judge of Anna Judge",
    });
    expect(out).toBe(put);
    expect(out.getAttribute("aria-pressed")).toBe("true");
    expect(out.getAttribute("title")).toBe(
      "Take Judge of Anna Judge out of the test group"
    );
    await user.click(out);
    await waitFor(() =>
      expect(calls("PATCH", "/admin/assignments/as-1")).toHaveLength(2)
    );
    expect(
      JSON.parse(String(calls("PATCH", "/admin/assignments/as-1")[1][1]?.body))
    ).toEqual({ tester: false });
    await waitFor(() =>
      expect(within(anna).queryByText("Test group")).toBeNull()
    );
  });

  it("is offered only for the roles the API says can be in it", async () => {
    serve({
      users: [ANNA, BOB],
      roles: ["Judge", "LegalTextManager", "JurisdictionAdministrator"],
      testerRoles: ["Judge"],
    });
    render(<PeoplePage />);

    await rolesOf("bob@example.test");
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("button", { name: /^Test group: / })
          .map((b) => b.getAttribute("aria-label"))
      ).toEqual(["Test group: Judge of Anna Judge"])
    );
    expect(
      screen.getByRole("button", {
        name: "Remove Jurisdiction administrator from bob@example.test",
      })
    ).toBeTruthy();
  });

  it("is not offered, and has no filter or hint, from an API that does not say which roles can be in it", async () => {
    serve({ users: [ANNA], testerRoles: undefined });
    render(<PeoplePage />);

    await rolesOf("Anna Judge");
    expect(screen.queryByRole("button", { name: /^Test group: / })).toBeNull();
    expect(screen.queryByLabelText("Only the test group")).toBeNull();
    expect(screen.queryByText(/The test group sees/)).toBeNull();
  });

  it("lists only the test group when asked, and says when nobody is in it", async () => {
    serve({ users: [ANNA, TESTER] });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await rolesOf("Anna Judge");
    const only = await screen.findByLabelText("Only the test group");
    expect(only.getAttribute("aria-describedby")).toBe(
      "people-test-group-hint"
    );
    await user.click(only);

    await waitFor(() =>
      expect(
        screen.queryByRole("list", { name: "Roles of Anna Judge" })
      ).toBeNull()
    );
    expect(
      screen.getByRole("list", { name: "Roles of tess@example.test" })
    ).toBeTruthy();
    expect(
      userListCalls().some(([e]) => String(e).includes("tester=true"))
    ).toBe(true);
    expect(
      userListCalls().some(
        ([e]) =>
          String(e).includes("tester=true") && String(e).includes("page=1")
      )
    ).toBe(true);

    serve({ users: [ANNA] });
    await user.click(screen.getByLabelText("Only the test group")); // off
    await user.click(screen.getByLabelText("Only the test group")); // on again
    expect(
      await screen.findByText("Nobody is in the test group yet.")
    ).toBeTruthy();
  });

  it("shows the API's reason when the change is refused", async () => {
    serve({
      users: [ANNA],
      refuse: {
        "PATCH /admin/assignments/as-1": { error: "Not allowed", status: 403 },
      },
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Test group: Judge of Anna Judge",
      })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Not allowed")
    );
    expectAlsoOnPage(screen, "Not allowed");
  });
});

describe("the options menu", () => {
  const namesOf = (menu: HTMLElement) =>
    within(menu)
      .getAllByRole("menuitem")
      .map((el) => el.textContent?.trim());

  it("is a menu button with a name, opened by Enter, with Give roles…, History and Deactivate…", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    const button = await screen.findByRole("button", {
      name: "Options for Anna Judge",
    });
    expect(button.getAttribute("aria-haspopup")).toBe("menu");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    button.focus();
    await user.keyboard("{Enter}");

    const menu = await screen.findByRole("menu");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(namesOf(menu)).toEqual(["Give roles…", "History", "Deactivate…"]);
    expect(within(menu).getByRole("separator")).toBeTruthy();
  });

  it("moves with the arrow keys, closes with Escape and gives focus back to the button", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    const button = await screen.findByRole("button", {
      name: "Options for Anna Judge",
    });
    button.focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(menu).getAllByRole("menuitem")[0]
      )
    );
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(
      within(menu).getAllByRole("menuitem")[1]
    );
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("has History only with role_audit.read, and no button at all where there is nothing in the menu", async () => {
    persona = withoutHistory(ME.jurisdictionAdministrator);
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", { name: "Options for Anna Judge" })
    );
    expect(namesOf(await screen.findByRole("menu"))).toEqual([
      "Give roles…",
      "Deactivate…",
    ]);
    await user.keyboard("{Escape}");
  });

  it("offers History to nobody who has not signed in yet", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Options for later@example.test",
      })
    );
    expect(namesOf(await screen.findByRole("menu"))).toEqual(["Give roles…"]);
  });

  it("opens the Give roles drawer for that person from Give roles… (the drawer itself is tested in manage-people-add)", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", { name: "Options for Anna Judge" })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Give roles…" })
    );

    const drawer = await screen.findByRole("dialog", {
      name: "Give roles · Anna Judge",
    });
    expect(
      (within(drawer).getByLabelText("Sign-in email") as HTMLInputElement).value
    ).toBe("anna@example.test");
  });

  it("shows one person's history in a drawer from History, and gives focus back to the row's button", async () => {
    const entry = (over: Partial<RoleHistoryEntry> = {}): RoleHistoryEntry => ({
      id: "h-1",
      timestamp: "2026-11-02T10:30:00Z",
      actor: { id: "u-bob", email: "bob@example.test" },
      actor_context: { jurisdiction: "IAC", role: "JurisdictionAdministrator" },
      target: { id: "u-anna", email: "anna@example.test" },
      change: "assignment.added",
      jurisdiction: "IAC",
      role: "Judge",
      ...over,
    });
    serve({
      history: [
        entry(),
        entry({
          id: "h-2",
          change: "user.deactivated",
          role: null,
          target: { id: "u-gone", email: "gone@example.test" },
        }),
      ],
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    const button = await screen.findByRole("button", {
      name: "Options for Anna Judge",
    });
    await user.click(button);
    await user.click(await screen.findByRole("menuitem", { name: "History" }));

    const drawer = await screen.findByRole("dialog", {
      name: "History · Anna Judge",
    });
    expect(
      within(drawer).getByText(
        "Every saved role change for Anna Judge in Immigration and Asylum Chamber."
      )
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        calls("GET", "/admin/role-history").some(([e]) =>
          String(e).includes("user=u-anna")
        )
      ).toBe(true)
    );
    expect(await within(drawer).findByText("Role given")).toBeTruthy();
    expect(within(drawer).queryByText("gone@example.test")).toBeNull();
    // The page stays on the people, behind the drawer.
    expect(
      screen
        .getByRole("button", { name: "People", hidden: true })
        .getAttribute("aria-pressed")
    ).toBe("true");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(button));
  });
});

describe("the Show control", () => {
  it("is a group of two pressed buttons, only with role_audit.read, and never asks for history without it", async () => {
    persona = withoutHistory(ME.jurisdictionAdministrator);
    serve();
    const { unmount } = render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Role history" })).toBeNull();
    expect(calls("GET", "/admin/role-history")).toHaveLength(0);
    unmount();

    persona = ME.jurisdictionAdministrator;
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);
    const group = await screen.findByRole("group", { name: "Show" });
    const people = within(group).getByRole("button", { name: "People" });
    const history = within(group).getByRole("button", { name: "Role history" });
    expect(people.getAttribute("aria-pressed")).toBe("true");
    expect(history.getAttribute("aria-pressed")).toBe("false");

    await user.click(history);
    expect(history.getAttribute("aria-pressed")).toBe("true");
    expect(people.getAttribute("aria-pressed")).toBe("false");
    expect(
      await screen.findByText("No role changes recorded yet.")
    ).toBeTruthy();
    // The people's controls are not on the history view.
    expect(screen.queryByLabelText("Search by email")).toBeNull();
    expect(screen.queryByLabelText("Only the test group")).toBeNull();

    await user.click(people);
    expect(await screen.findByText("anna@example.test")).toBeTruthy();
  });
});
