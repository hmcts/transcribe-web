import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountsPage } from "@/components/manage/accounts/accounts-page";
import type { MeResponse } from "@/lib/access/types";
import type { AdminUser, RoleHistoryEntry } from "@/lib/admin-users-api";
import { apiClient } from "@/lib/api-client";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  ACCOUNTS_SUBTITLE,
  canToggleAccount,
  deactivateConfirm,
  jurisdictionsLabel,
  toggledText,
} from "@/lib/manage/accounts";
import { ET_REF, IAC_REF, ME } from "../access-helpers";

// DIAAT-564 M-12, S-6.13, DIAAT-406, 407, 389: Manage > All accounts. Carries the cases of
// admin-user-accounts.test.tsx (the live panel, unchanged while redesign_manage is off) and adds
// the re-skin's: the Jurisdictions column, the named confirm, the drawer, no system
// administrator anywhere.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.jurisdictionSuperAdministrator;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);

// The kit table measures itself; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

const user = (
  over: Partial<AdminUser> & Pick<AdminUser, "id" | "email">
): AdminUser => ({
  name: null,
  is_active: true,
  pending: false,
  assignments: [],
  ...over,
});

const ADMIN = user({
  id: "u-admin",
  email: "admin@example.test",
  name: "An Administrator",
  assignments: [
    { id: "a-1", jurisdiction: IAC_REF, role: "JurisdictionAdministrator" },
  ],
});
const MANY = user({
  id: "u-many",
  email: "many@example.test",
  assignments: [
    { id: "a-2", jurisdiction: ET_REF, role: "Judge" },
    { id: "a-3", jurisdiction: IAC_REF, role: "LegalTextManager" },
    { id: "a-4", jurisdiction: IAC_REF, role: "Judge" },
  ],
});
const GONE = user({
  id: "u-gone",
  email: "gone@example.test",
  name: "Gone Away",
  is_active: false,
});
const LATER = user({ id: "p-1", email: "later@example.test", pending: true });
const SELF = user({
  id: "u-1",
  email: "someone@localhost.test",
  name: "Some One",
  assignments: [
    { id: "a-5", jurisdiction: null, role: "JurisdictionSuperAdministrator" },
  ],
});

const HISTORY: RoleHistoryEntry[] = [
  {
    id: "h-1",
    timestamp: "2026-11-02T10:30:00Z",
    actor: { id: "u-x", email: "boss@example.test" },
    actor_context: { jurisdiction: "ET", role: "JurisdictionAdministrator" },
    target: { id: "u-many", email: "many@example.test" },
    change: "assignment.added",
    jurisdiction: "ET",
    role: "Judge",
  },
  {
    id: "h-2",
    timestamp: "2026-11-01T10:30:00Z",
    actor: { id: "u-y", email: "other@example.test" },
    actor_context: { jurisdiction: "IAC", role: "JurisdictionAdministrator" },
    target: { id: "u-many", email: "many@example.test" },
    change: "assignment.added",
    jurisdiction: "IAC",
    role: "LegalTextManager",
  },
];

function serve(users: AdminUser[] = [ADMIN, MANY, GONE, LATER, SELF]) {
  let state = users;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const [path, query = ""] = endpoint.split("?");
      const params = new URLSearchParams(query);
      if (path === "/admin/users" && method === "GET") {
        const search = (params.get("search") ?? "").toLowerCase();
        const rows = state.filter((u) => u.email.includes(search));
        return {
          data: { items: rows, total: rows.length, page: 1, page_size: 25 },
        };
      }
      const toggle = path.match(
        /^\/admin\/users\/([^/]+)\/(deactivate|reactivate)$/
      );
      if (toggle && method === "POST") {
        state = state.map((u) =>
          u.id === toggle[1]
            ? { ...u, is_active: toggle[2] === "reactivate" }
            : u
        );
        return { data: undefined, status: 204 };
      }
      if (path === "/admin/role-history") {
        const who = params.get("user");
        const items = HISTORY.filter((e) => !who || e.target?.id === who);
        return { data: { items, total: items.length } };
      }
      return { error: `unexpected ${method} ${endpoint}`, status: 500 };
    }
  );
}

const calls = (method: string, path: string) =>
  request.mock.calls.filter(
    ([endpoint, o]) =>
      (o?.method ?? "GET") === method && String(endpoint).split("?")[0] === path
  );

// The row of an account, by its email (it is also in the buttons' hidden names, so the first
// match is the row header's).
const rowOf = (email: string) => {
  const row = screen.getAllByText(email)[0]?.closest("tr");
  if (!row) throw new Error(`no row for ${email}`);
  return row;
};

beforeEach(() => {
  persona = ME.jurisdictionSuperAdministrator;
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("what the page says (lib/manage/accounts)", () => {
  it("says the prototype's subtitle and the named confirm", () => {
    expect(ACCOUNTS_SUBTITLE).toBe(
      "Everyone who uses BenchNotes, in every jurisdiction. A deactivated person can’t use it at all until reactivated. Their roles are kept."
    );
    expect(deactivateConfirm("Anna Bell")).toEqual({
      title: "Deactivate Anna Bell everywhere?",
      description:
        "They won’t be able to use BenchNotes in any jurisdiction until reactivated. Their roles are kept.",
    });
    expect(toggledText("Anna Bell", false)).toBe("Deactivated Anna Bell");
    expect(toggledText("Anna Bell", true)).toBe("Reactivated Anna Bell");
  });

  it("lists the distinct jurisdiction codes, or all jurisdictions for a global role", () => {
    expect(jurisdictionsLabel(MANY)).toBe("ET, IAC");
    expect(jurisdictionsLabel(SELF)).toBe("All jurisdictions");
    expect(jurisdictionsLabel(GONE)).toBe("No roles");
    expect(
      jurisdictionsLabel({
        assignments: [
          ...MANY.assignments,
          { id: "g", jurisdiction: null, role: "Anything" },
        ],
      })
    ).toBe("All jurisdictions");
  });

  it("offers no switch on your own account or one not signed in yet", () => {
    expect(canToggleAccount(MANY, "u-1")).toBe(true);
    expect(canToggleAccount(SELF, "u-1")).toBe(false);
    expect(canToggleAccount(LATER, "u-1")).toBe(false);
    expect(canToggleAccount(MANY, undefined)).toBe(true);
  });
});

describe("All accounts (M-12, S-6.13)", () => {
  it("has one h1 with the subtitle, a captioned table and the four columns", async () => {
    serve();
    render(<AccountsPage />);

    await screen.findByText("admin@example.test");
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["All accounts"]);
    expect(screen.getByText(ACCOUNTS_SUBTITLE)).toBeTruthy();
    const table = screen.getByRole("table", { name: "All accounts" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["Person", "Jurisdictions", "Status", "Actions"]);
  });

  it("lists every account with its jurisdictions and its state in words", async () => {
    serve();
    render(<AccountsPage />);

    expect(await screen.findByText("admin@example.test")).toBeTruthy();
    expect(
      within(rowOf("admin@example.test")).getAllByText("An Administrator")
        .length
    ).toBeGreaterThan(0);
    expect(within(rowOf("admin@example.test")).getByText("IAC")).toBeTruthy();
    expect(
      within(rowOf("many@example.test")).getByText("ET, IAC")
    ).toBeTruthy();
    expect(
      within(rowOf("someone@localhost.test")).getByText("All jurisdictions")
    ).toBeTruthy();
    expect(
      within(rowOf("later@example.test")).getByText("No roles")
    ).toBeTruthy();
    expect(screen.getByText("Deactivated")).toBeTruthy();
    expect(screen.getByText("Not signed in yet")).toBeTruthy();
    expect(screen.getAllByText("Active").length).toBe(3);
    expect(screen.getByText("(you)")).toBeTruthy();
  });

  it("searches by email", async () => {
    serve();
    const u = userEvent.setup();
    render(<AccountsPage />);
    await screen.findByText("admin@example.test");

    await u.type(screen.getByLabelText("Search by email"), "many");

    await waitFor(() =>
      expect(screen.queryByText("admin@example.test")).toBeNull()
    );
    expect(screen.getAllByText("many@example.test").length).toBeGreaterThan(0);
    expect(
      request.mock.calls.some(([e]) => String(e).includes("search=many"))
    ).toBe(true);
  });

  it("says so when nobody matches, and when the API answers with an error, with Retry", async () => {
    serve();
    const u = userEvent.setup();
    render(<AccountsPage />);
    await screen.findByText("admin@example.test");

    await u.type(screen.getByLabelText("Search by email"), "zzz");
    expect(await screen.findByText("Nobody matches that search.")).toBeTruthy();

    request.mockReset();
    request.mockResolvedValue({ error: "The API is down", status: 500 });
    await u.clear(screen.getByLabelText("Search by email"));
    await u.type(screen.getByLabelText("Search by email"), "q");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  describe("Deactivate", () => {
    it("asks first, with a confirm that names the person, and does nothing on Cancel", async () => {
      serve();
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", {
          name: "Deactivate An Administrator",
        })
      );
      const dialog = await screen.findByRole("alertdialog", {
        name: "Deactivate An Administrator everywhere?",
      });
      expect(
        within(dialog).getByText(
          "They won’t be able to use BenchNotes in any jurisdiction until reactivated. Their roles are kept."
        )
      ).toBeTruthy();
      expect(calls("POST", "/admin/users/u-admin/deactivate")).toHaveLength(0);

      await u.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(calls("POST", "/admin/users/u-admin/deactivate")).toHaveLength(0);
      // Focus is back on the button that opened it.
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Deactivate An Administrator" })
      );
    });

    it("names a person with no name by their email", async () => {
      serve();
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", {
          name: "Deactivate many@example.test",
        })
      );
      expect(
        await screen.findByRole("alertdialog", {
          name: "Deactivate many@example.test everywhere?",
        })
      ).toBeTruthy();
    });

    it("deactivates once confirmed, says so on the page and in a toast, and moves focus to Reactivate", async () => {
      serve();
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", {
          name: "Deactivate An Administrator",
        })
      );
      await u.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Deactivate",
        })
      );

      await waitFor(() =>
        expect(calls("POST", "/admin/users/u-admin/deactivate")).toHaveLength(1)
      );
      expect(toast.success).toHaveBeenCalledWith(
        "Deactivated An Administrator"
      );
      await waitFor(() =>
        expect(
          document.querySelector("[data-slot=accounts-notice]")?.textContent
        ).toBe("Deactivated An Administrator")
      );
      const reactivate = await screen.findByRole("button", {
        name: "Reactivate An Administrator",
      });
      await waitFor(() => expect(document.activeElement).toBe(reactivate));
    });

    it("puts focus on Retry when the reload after a change fails, not on the page body", async () => {
      serve();
      const base = request.getMockImplementation() as typeof apiClient.request;
      let changed = false;
      request.mockImplementation(async (endpoint, options) => {
        if (String(endpoint).endsWith("/deactivate")) changed = true;
        if (changed && (options?.method ?? "GET") === "GET") {
          return { error: "Could not load accounts", status: 500 };
        }
        return base(endpoint, options);
      });
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", {
          name: "Deactivate An Administrator",
        })
      );
      await u.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Deactivate",
        })
      );

      const retry = await screen.findByRole("button", { name: "Retry" });
      await waitFor(() => expect(document.activeElement).toBe(retry));
    });

    it("shows the API's reason as it is, in the dialog, and keeps the dialog open", async () => {
      serve();
      const base = request.getMockImplementation() as typeof apiClient.request;
      request.mockImplementation(async (endpoint, options) =>
        String(endpoint).endsWith("/deactivate")
          ? {
              error: "That account can’t be deactivated",
              status: 403,
              code: "forbidden",
            }
          : base(endpoint, options)
      );
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", {
          name: "Deactivate many@example.test",
        })
      );
      const dialog = await screen.findByRole("alertdialog");
      await u.click(within(dialog).getByRole("button", { name: "Deactivate" }));

      expect(
        await within(dialog).findByText("That account can’t be deactivated")
      ).toBeTruthy();
      expect(toast.error).toHaveBeenCalledWith(
        "That account can’t be deactivated"
      );
      expect(screen.getByRole("alertdialog")).toBeTruthy();
    });

    it("holds a context switch while a change is in flight, then shows the list as searched meanwhile", async () => {
      serve();
      const served = request.getMockImplementation();
      if (!served) throw new Error("serve() sets an implementation");
      let finish: () => void = () => undefined;
      request.mockImplementation(
        async (endpoint: string, options?: RequestInit) => {
          if ((options?.method ?? "GET") === "POST") {
            await new Promise<void>((resolve) => {
              finish = resolve;
            });
          }
          return served(endpoint, options);
        }
      );
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", { name: "Reactivate Gone Away" })
      );
      await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
        step: "busy",
      });

      await u.type(screen.getByLabelText("Search by email"), "many");
      await waitFor(() =>
        expect(screen.queryByText("admin@example.test")).toBeNull()
      );
      finish();

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith("Reactivated Gone Away")
      );
      await waitFor(() =>
        expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
      );
      const lastList = calls("GET", "/admin/users").at(-1)?.[0];
      expect(String(lastList)).toContain("search=many");
      expect(screen.getAllByText("many@example.test").length).toBeGreaterThan(
        0
      );
    });
  });

  it("reactivates at once, with no confirm", async () => {
    serve();
    const u = userEvent.setup();
    render(<AccountsPage />);

    await u.click(
      await screen.findByRole("button", { name: "Reactivate Gone Away" })
    );

    expect(screen.queryByRole("alertdialog")).toBeNull();
    await waitFor(() =>
      expect(calls("POST", "/admin/users/u-gone/reactivate")).toHaveLength(1)
    );
    expect(toast.success).toHaveBeenCalledWith("Reactivated Gone Away");
    const deactivate = await screen.findByRole("button", {
      name: "Deactivate Gone Away",
    });
    await waitFor(() => expect(document.activeElement).toBe(deactivate));
  });

  it("offers neither Deactivate nor Reactivate on your own row or one not signed in yet", async () => {
    serve();
    render(<AccountsPage />);
    await screen.findAllByText("someone@localhost.test");

    for (const email of ["someone@localhost.test", "later@example.test"]) {
      const row = within(rowOf(email));
      expect(row.queryByRole("button", { name: /Deactivate/ })).toBeNull();
      expect(row.queryByRole("button", { name: /Reactivate/ })).toBeNull();
    }
    // Everyone else who can be switched has one.
    expect(
      within(rowOf("many@example.test")).getByRole("button", {
        name: "Deactivate many@example.test",
      })
    ).toBeTruthy();
  });

  it("has no Deactivate on a deactivated row and no Reactivate on an active one", async () => {
    serve();
    render(<AccountsPage />);
    await screen.findAllByText("many@example.test");

    expect(
      within(rowOf("many@example.test")).queryByRole("button", {
        name: /Reactivate/,
      })
    ).toBeNull();
    expect(
      within(rowOf("gone@example.test")).queryByRole("button", {
        name: /Deactivate/,
      })
    ).toBeNull();
  });

  it("never names the system administrator, in the copy or the buttons", async () => {
    serve();
    const { container } = render(<AccountsPage />);
    await screen.findByText("admin@example.test");
    expect(container.textContent).not.toMatch(
      /system ?administrator|sysadmin/i
    );
  });

  describe("Role history", () => {
    it("opens one person's history across all jurisdictions in a drawer, and focus returns to the row's button", async () => {
      serve();
      const u = userEvent.setup();
      render(<AccountsPage />);

      const opener = await screen.findByRole("button", {
        name: "Role history for many@example.test",
      });
      await u.click(opener);

      const drawer = await screen.findByRole("dialog", {
        name: "Role history · many@example.test",
      });
      expect(
        within(drawer).getByText(
          "Every role given or removed, in every jurisdiction, and by whom."
        )
      ).toBeTruthy();
      await waitFor(() =>
        expect(
          request.mock.calls.some(
            ([e]) =>
              String(e).startsWith("/admin/role-history?") &&
              String(e).includes("user=u-many")
          )
        ).toBe(true)
      );
      const table = await within(drawer).findByRole("table");
      expect(within(table).getByText(ET_REF.code)).toBeTruthy();
      expect(within(table).getByText(IAC_REF.code)).toBeTruthy();

      await u.keyboard("{Escape}");

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("says a deactivated account's roles are kept", async () => {
      serve();
      const u = userEvent.setup();
      render(<AccountsPage />);

      await u.click(
        await screen.findByRole("button", {
          name: "Role history for Gone Away",
        })
      );

      const drawer = await screen.findByRole("dialog", {
        name: "Role history · Gone Away",
      });
      expect(
        within(drawer).getByText(
          /This account is deactivated\. Its roles are kept\./
        )
      ).toBeTruthy();
    });

    it("is not offered for an account not signed in yet", async () => {
      serve();
      render(<AccountsPage />);
      await screen.findAllByText("later@example.test");

      expect(
        within(rowOf("later@example.test")).queryByRole("button", {
          name: /Role history/,
        })
      ).toBeNull();
    });

    it("is not offered without role_audit.read", async () => {
      persona = {
        ...ME.jurisdictionSuperAdministrator,
        permissions: ME.jurisdictionSuperAdministrator.permissions.filter(
          (p) => p !== "role_audit.read"
        ),
      };
      serve();
      render(<AccountsPage />);
      await screen.findByText("admin@example.test");

      expect(screen.queryByRole("button", { name: /Role history/ })).toBeNull();
    });
  });
});
