import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeoplePage } from "@/components/manage/people/people-page";
import type { MeResponse } from "@/lib/access/types";
import type { AdminUser, RoleHistoryEntry } from "@/lib/admin-users-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { IAC_REF, ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";
import { expectAlsoOnPage } from "./toast-content-on-page";

// M-2, S-6.2, manageother-32 (D35): Remove role asks a named confirm (in the first person on
// the caller's own row), Deactivate asks one and is offered only where it can succeed, Reactivate
// does not ask, the API's refusals stay on screen, and History opens the per-person drawer.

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

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

const request = vi.mocked(apiClient.request);

const at = (id: string, role: string) => ({ id, jurisdiction: IAC_REF, role });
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
  assignments: [at("as-6", "Judge")],
});
const PENDING = person({
  id: "p-1",
  email: "later@example.test",
  pending: true,
  assignments: [at("as-4", "Judge")],
});
// The signed-in user in tests/access-helpers, who also holds a Judge role they may remove.
const ME_ROW = person({
  id: "u-1",
  email: "someone@localhost.test",
  name: "Some One",
  assignments: [at("as-5", "JurisdictionAdministrator"), at("as-7", "Judge")],
});

interface Server {
  users: AdminUser[];
  history: RoleHistoryEntry[];
  refuse?: Record<string, { error: string; status: number; code?: string }>;
}

/** An API that deactivates, reactivates and removes, and records each as the real one audits it. */
function serve(initial: Partial<Server> = {}) {
  const state: Server = {
    users: [ANNA, BOB, GONE, PENDING, ME_ROW],
    history: [],
    ...initial,
  };
  // The API changes its own copies: the fixtures above stay as they were for the next test.
  state.users = structuredClone(state.users);
  const audit = (id: string, change: string, target: AdminUser) =>
    state.history.unshift({
      id,
      timestamp: "2026-11-02T10:30:00Z",
      actor: { id: "u-1", email: "someone@localhost.test" },
      actor_context: { jurisdiction: "IAC", role: "JurisdictionAdministrator" },
      target: { id: target.id, email: target.email },
      change,
      jurisdiction: "IAC",
      role: null,
    } as RoleHistoryEntry);
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const [path, query = ""] = endpoint.split("?");
      const params = new URLSearchParams(query);
      if (state.refuse?.[`${method} ${path}`])
        return state.refuse[`${method} ${path}`];
      if (path === "/admin/roles") {
        return {
          data: {
            roles: ["Judge", "LegalTextManager"],
            tester_roles: ["Judge", "LegalTextManager"],
          },
        };
      }
      if (path === "/admin/users" && method === "GET") {
        const search = (params.get("search") ?? "").toLowerCase();
        const rows = state.users.filter(
          (u) =>
            u.email.includes(search) &&
            (params.get("tester") !== "true" ||
              u.assignments.some((a) => a.tester))
        );
        return {
          data: { items: rows, total: rows.length, page: 1, page_size: 25 },
        };
      }
      const toggled = path.match(/^\/admin\/users\/([^/]+)\/(de|re)activate$/);
      if (toggled && method === "POST") {
        const target = state.users.find((u) => u.id === toggled[1]);
        if (!target) return { error: "Not found", status: 404 };
        target.is_active = toggled[2] === "re";
        audit(
          `h-${state.history.length + 1}`,
          toggled[2] === "re" ? "user.reactivated" : "user.deactivated",
          target
        );
        return { data: undefined, status: 204 };
      }
      if (path.startsWith("/admin/assignments/") && method === "DELETE") {
        const id = path.split("/").pop();
        state.users = state.users.map((u) => ({
          ...u,
          assignments: u.assignments.filter((a) => a.id !== id),
        }));
        return { data: undefined, status: 204 };
      }
      if (path === "/admin/role-history") {
        const who = params.get("user");
        const rows = state.history.filter((e) => !who || e.target?.id === who);
        return { data: { items: rows, total: rows.length } };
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

const menuOf = async (
  user: ReturnType<typeof userEvent.setup>,
  name: string
) => {
  const button = await screen.findByRole("button", {
    name: `Options for ${name}`,
  });
  await user.click(button);
  return { button, menu: await screen.findByRole("menu") };
};

const itemsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole("menuitem")
    .map((el) => el.textContent?.trim());

const noticeText = () =>
  document.querySelector("[data-slot=people-notice]")?.textContent;

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("Deactivate", () => {
  it("is offered where it can succeed: not on an administrator, the caller's own row or someone not signed in yet", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    // A Judge and a Legal text manager wholly here: both roles are ones the caller may give.
    let { menu } = await menuOf(user, "Anna Judge");
    expect(itemsOf(menu)).toEqual(["Give roles…", "History", "Deactivate…"]);
    expect(within(menu).getByRole("separator")).toBeTruthy();
    await user.keyboard("{Escape}");

    // An administrator's role is not one the caller may give: the API would refuse.
    ({ menu } = await menuOf(user, "bob@example.test"));
    expect(itemsOf(menu)).toEqual(["Give roles…", "History"]);
    await user.keyboard("{Escape}");

    // Their own row (the API answers 403 cannot_deactivate_self).
    ({ menu } = await menuOf(user, "Some One"));
    expect(itemsOf(menu)).toEqual(["Give roles…", "History"]);
    await user.keyboard("{Escape}");

    // Someone who has not signed in yet has nothing to switch off.
    ({ menu } = await menuOf(user, "later@example.test"));
    expect(itemsOf(menu)).toEqual(["Give roles…"]);
  });

  it("asks a named confirm that says it is everywhere, defaults to Keep, then deactivates, says so and returns focus to the row's button", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    const { button } = await menuOf(user, "Anna Judge");
    await user.click(
      await screen.findByRole("menuitem", { name: "Deactivate…" })
    );

    const dialog = await screen.findByRole("alertdialog", {
      name: "Deactivate Anna Judge?",
    });
    expect(
      within(dialog).getByText(
        "They won’t be able to use BenchNotes until they’re reactivated. Their roles are kept. This switches off their account everywhere, in every jurisdiction."
      )
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Keep" })
    );
    expect(calls("POST", "/admin/users/u-anna/deactivate")).toHaveLength(0);

    await user.click(
      within(dialog).getByRole("button", { name: "Deactivate" })
    );

    await waitFor(() =>
      expect(calls("POST", "/admin/users/u-anna/deactivate")).toHaveLength(1)
    );
    expect(toast.success).toHaveBeenCalledWith("Deactivated Anna Judge");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expectAlsoOnPage(screen, "Deactivated Anna Judge");
    const row = screen
      .getByRole("button", { name: "Options for Anna Judge" })
      .closest("tr") as HTMLElement;
    await waitFor(() =>
      expect(within(row).getByText("Deactivated")).toBeTruthy()
    );
    // Their roles are kept, and the row's own button has focus (not a menu item that is gone).
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for Anna Judge" })
      )
    );
    expect(button.isConnected).toBe(true);
  });

  it("can be called off with Keep, and focus goes back to the row's button", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await menuOf(user, "Anna Judge");
    await user.click(
      await screen.findByRole("menuitem", { name: "Deactivate…" })
    );
    await user.click(await screen.findByRole("button", { name: "Keep" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(calls("POST", "/admin/users/u-anna/deactivate")).toHaveLength(0);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for Anna Judge" })
      )
    );
  });

  it("keeps the API's refusal on screen (roles in other jurisdictions), in the dialog and on the status line, and returns focus to the row's button", async () => {
    const reason =
      "That user has roles in other jurisdictions too: remove their roles here instead.";
    serve({
      refuse: {
        "POST /admin/users/u-anna/deactivate": {
          error: reason,
          status: 403,
          code: "assignment_not_allowed",
        },
      },
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await menuOf(user, "Anna Judge");
    await user.click(
      await screen.findByRole("menuitem", { name: "Deactivate…" })
    );
    await user.click(await screen.findByRole("button", { name: "Deactivate" }));

    const dialog = screen.getByRole("alertdialog");
    expect((await within(dialog).findByRole("alert")).textContent).toBe(reason);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Keep" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // Still there, outside the dialog, for someone who has closed it.
    expect(noticeText()).toBe(reason);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for Anna Judge" })
      )
    );
  });

  it("gives two people with the same name distinct button names and dialog titles", async () => {
    const SAM_1 = person({
      id: "u-sam1",
      email: "sam1@example.test",
      name: "Sam Judge",
      assignments: [at("s-1", "Judge")],
    });
    const SAM_2 = person({
      id: "u-sam2",
      email: "sam2@example.test",
      name: "Sam Judge",
      assignments: [at("s-2", "Judge")],
    });
    serve({ users: [SAM_1, SAM_2, ANNA] });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await screen.findByRole("list", { name: "Roles of Anna Judge" });
    for (const label of [
      "Sam Judge (sam1@example.test)",
      "Sam Judge (sam2@example.test)",
    ]) {
      expect(
        screen.getByRole("list", { name: `Roles of ${label}` })
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: `Remove Judge from ${label}` })
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: `Test group: Judge of ${label}` })
      ).toBeTruthy();
    }
    expect(
      screen.queryByRole("button", { name: "Options for Sam Judge" })
    ).toBeNull();

    await menuOf(user, "Sam Judge (sam2@example.test)");
    await user.click(
      await screen.findByRole("menuitem", { name: "Deactivate…" })
    );
    expect(
      await screen.findByRole("alertdialog", {
        name: "Deactivate Sam Judge (sam2@example.test)?",
      })
    ).toBeTruthy();
  });
});

describe("Reactivate", () => {
  it("is in the menu of a deactivated person, asks nothing, says their roles are back and returns focus to the row's button", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    const { menu } = await menuOf(user, "gone@example.test");
    expect(itemsOf(menu)).toEqual(["Give roles…", "History", "Reactivate"]);
    await user.click(
      within(menu).getByRole("menuitem", { name: "Reactivate" })
    );

    await waitFor(() =>
      expect(calls("POST", "/admin/users/u-gone/reactivate")).toHaveLength(1)
    );
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith(
      "Reactivated gone@example.test. Their roles are back."
    );
    expectAlsoOnPage(
      screen,
      "Reactivated gone@example.test. Their roles are back."
    );
    const row = screen
      .getByRole("button", { name: "Options for gone@example.test" })
      .closest("tr") as HTMLElement;
    await waitFor(() => expect(within(row).getByText("Active")).toBeTruthy());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for gone@example.test" })
      )
    );
  });

  it("keeps the API's reason on the status line when it is refused", async () => {
    serve({
      refuse: {
        "POST /admin/users/u-gone/reactivate": {
          error: "You cannot reactivate that account",
          status: 403,
        },
      },
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await menuOf(user, "gone@example.test");
    await user.click(
      await screen.findByRole("menuitem", { name: "Reactivate" })
    );

    await waitFor(() =>
      expect(noticeText()).toBe("You cannot reactivate that account")
    );
    expect(toast.error).toHaveBeenCalledWith(
      "You cannot reactivate that account"
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for gone@example.test" })
      )
    );
  });
});

describe("removing the caller's own role", () => {
  it("asks in the first person, says what they lose, defaults to Keep, then removes it and focuses the row's button", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", { name: "Remove Judge from Some One" })
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Remove your own Judge role?",
    });
    expect(
      within(dialog).getByText(
        "You’ll lose access to dictating, uploading recordings and your own work in Immigration and Asylum Chamber straight away. Another administrator would have to give it back."
      )
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Keep" })
    );
    expect(calls("DELETE", "/admin/assignments/as-7")).toHaveLength(0);

    await user.click(
      within(dialog).getByRole("button", { name: "Remove role" })
    );
    await waitFor(() =>
      expect(calls("DELETE", "/admin/assignments/as-7")).toHaveLength(1)
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Removed Judge from someone@localhost.test"
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for Some One" })
      )
    );
  });

  it("shows the API's refusal (the role they are acting in) in the dialog and keeps it open", async () => {
    serve({
      refuse: {
        "DELETE /admin/assignments/as-7": {
          error: "You cannot remove the role you are acting in",
          status: 403,
          code: "assignment_not_allowed",
        },
      },
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", { name: "Remove Judge from Some One" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Remove role" })
    );

    const dialog = screen.getByRole("alertdialog");
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "You cannot remove the role you are acting in"
    );
    expect(
      within(dialog).getByText(/Remove your own Judge role\?/)
    ).toBeTruthy();
  });

  it("asks about someone else's role in the third person", async () => {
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
        "Anna Judge will no longer be a judge in Immigration and Asylum Chamber."
      )
    ).toBeTruthy();
  });
});

describe("role history", () => {
  it("shows a deactivation in the person's History drawer after it is made", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    await menuOf(user, "Anna Judge");
    await user.click(
      await screen.findByRole("menuitem", { name: "Deactivate…" })
    );
    await user.click(await screen.findByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for Anna Judge" })
      )
    );

    await menuOf(user, "Anna Judge");
    await user.click(await screen.findByRole("menuitem", { name: "History" }));
    const drawer = await screen.findByRole("dialog", {
      name: "History · Anna Judge",
    });
    expect(await within(drawer).findByText("Deactivated")).toBeTruthy();
    expect(
      within(drawer).getByText(
        /This account is deactivated\. Its roles are kept\./
      )
    ).toBeTruthy();
  });

  it("shows everyone's changes in the Role history view as a table with a Person column", async () => {
    const state = serve();
    state.history.push({
      id: "h-1",
      timestamp: "2026-11-02T10:30:00Z",
      actor: { id: "u-bob", email: "bob@example.test" },
      actor_context: { jurisdiction: "IAC", role: "JurisdictionAdministrator" },
      target: { id: "u-anna", email: "anna@example.test" },
      change: "assignment.added",
      jurisdiction: "IAC",
      role: "Judge",
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(
      await screen.findByRole("button", { name: "Role history" })
    );
    const table = await screen.findByRole("table", {
      name: "Role history in Immigration and Asylum Chamber",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["When", "Change", "Person", "Role", "Jurisdiction", "Done by"]);
    expect(within(table).getByText("anna@example.test")).toBeTruthy();
    expect(within(table).getByText("Role given")).toBeTruthy();
    expect(
      calls("GET", "/admin/role-history").every(
        ([e]) => !String(e).includes("user=")
      )
    ).toBe(true);
  });

  it("offers no History, and never opens the drawer, without role_audit.read", async () => {
    persona = {
      ...ME.jurisdictionAdministrator,
      permissions: ME.jurisdictionAdministrator.permissions.filter(
        (p) => p !== "role_audit.read"
      ),
    };
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);

    const { menu } = await menuOf(user, "Anna Judge");
    expect(itemsOf(menu)).toEqual(["Give roles…", "Deactivate…"]);
    expect(calls("GET", "/admin/role-history")).toHaveLength(0);
  });
});

describe("what a search or the filter found", () => {
  const status = () =>
    document.querySelector("[data-slot=people-results]") as HTMLElement;

  it("is said politely, as a count or as no match, and is silent before anyone searches", async () => {
    serve();
    const user = userEvent.setup();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    expect(status().getAttribute("role")).toBe("status");
    expect(status().textContent).toBe("");

    const box = screen.getByLabelText("Search by email");
    await user.type(box, "bob");
    await waitFor(() => expect(status().textContent).toBe("1 person matches"));

    await user.clear(box);
    await user.type(box, "zzz");
    await waitFor(() => expect(status().textContent).toBe("No people match"));

    await user.clear(box);
    await waitFor(() => expect(status().textContent).toBe("5 people match"));
  });

  it("is said for the test-group filter too", async () => {
    serve({
      users: [
        ANNA,
        person({
          id: "u-tess",
          email: "tess@example.test",
          assignments: [{ ...at("as-9", "Judge"), tester: true }],
        }),
      ],
    });
    const user = userEvent.setup();
    render(<PeoplePage />);

    await user.click(await screen.findByLabelText("Only the test group"));
    await waitFor(() => expect(status().textContent).toBe("1 person matches"));
  });
});
