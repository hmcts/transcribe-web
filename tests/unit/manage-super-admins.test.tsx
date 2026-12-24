import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  SUPER_ADMINISTRATORS_SUBTITLE,
  SuperAdministratorsPage,
} from "@/components/manage/admins/super-administrators-page";
import type { MeResponse } from "@/lib/access/types";
import type { AdminUser } from "@/lib/admin-users-api";
import { apiClient } from "@/lib/api-client";
import {
  addError,
  SIGN_IN_EMAIL_FORMAT,
  SIGN_IN_EMAIL_REQUIRED,
  TAKES_EFFECT_HINT,
  withArticle,
} from "@/lib/manage/role-holders";
import { ME } from "../access-helpers";

// DIAAT-564 M-12, S-6.13, DIAAT-385, 394: Manage > Super administrators. Carries the cases of
// admin-super-administrators.test.tsx (the live panel, unchanged while redesign_manage is off)
// and adds the re-skin's: the page's own h1 and subtitle, the checks on submit, the named
// confirm, "Add me" only until you hold the role.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.sysadminOnly;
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

const SUPER = "JurisdictionSuperAdministrator";
const holder = (
  id: string,
  email: string,
  assignmentId: string,
  over: Partial<AdminUser> = {}
): AdminUser => ({
  id,
  email,
  name: null,
  is_active: true,
  pending: false,
  assignments: [{ id: assignmentId, jurisdiction: null, role: SUPER }],
  ...over,
});

function serve(
  initial: AdminUser[] = [holder("u-9", "chief@example.test", "as-9")]
) {
  let holders = [...initial];
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const [path] = endpoint.split("?");
      if (path === "/admin/users" && method === "GET") {
        return {
          data: {
            items: holders,
            total: holders.length,
            page: 1,
            page_size: 100,
          },
        };
      }
      if (path === "/admin/assignments" && method === "POST") {
        const body = JSON.parse(String(options?.body));
        holders = [
          ...holders,
          holder(
            body.user_id ?? "u-new",
            body.email ?? "someone@localhost.test",
            `as-${holders.length + 10}`
          ),
        ];
        return {
          data: { id: "new", jurisdiction: null, role: SUPER },
          status: 201,
        };
      }
      if (path.startsWith("/admin/assignments/") && method === "DELETE") {
        const id = path.split("/").pop();
        holders = holders.filter((h) => h.assignments[0].id !== id);
        return { data: undefined, status: 204 };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

// A person's name and email are also in the Remove button's hidden name, so the first match is the
// one in the table.
const seen = async (text: string) => (await screen.findAllByText(text))[0];

const posts = () =>
  request.mock.calls.filter(
    ([e, o]) => e === "/admin/assignments" && o?.method === "POST"
  );
const deletes = () =>
  request.mock.calls.filter(([, o]) => o?.method === "DELETE");

beforeEach(() => {
  persona = ME.sysadminOnly;
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("the messages (lib/manage/role-holders)", () => {
  it("has the spec's wording", () => {
    expect(SIGN_IN_EMAIL_REQUIRED).toBe("Enter a sign-in email");
    expect(SIGN_IN_EMAIL_FORMAT).toBe(
      "Enter a sign-in email in the right format, like name@justice.gov.uk"
    );
    expect(TAKES_EFFECT_HINT).toBe(
      "A change takes effect for the person within a few minutes, when their session next refreshes."
    );
    expect(withArticle("super administrator")).toBe("a super administrator");
    expect(withArticle("administrator")).toBe("an administrator");
  });

  it("checks the box on submit", () => {
    const holders = [{ id: "u-9", email: "Chief@Example.test" }];
    const typed = (email: string) => ({ user: null, email });
    expect(addError(typed(""), holders, "administrator")).toBe(
      SIGN_IN_EMAIL_REQUIRED
    );
    expect(addError(typed("  "), holders, "administrator")).toBe(
      SIGN_IN_EMAIL_REQUIRED
    );
    expect(addError(typed("nobody"), holders, "administrator")).toBe(
      SIGN_IN_EMAIL_FORMAT
    );
    expect(
      addError(typed("chief@example.test"), holders, "administrator")
    ).toBe("chief@example.test is already an administrator");
    expect(
      addError(typed("new@example.test"), holders, "administrator")
    ).toBeNull();
    expect(
      addError(
        {
          user: { ...holder("u-9", "chief@example.test", "x") },
          email: "chief@example.test",
        },
        holders,
        "administrator"
      )
    ).toBe("chief@example.test is already an administrator");
  });
});

describe("Super administrators (M-12, S-6.13)", () => {
  it("has one h1 and the subtitle, with the live sentence about adding yourself kept", async () => {
    serve();
    render(<SuperAdministratorsPage />);

    await seen("chief@example.test");
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["Super administrators"]);
    expect(screen.getByText(SUPER_ADMINISTRATORS_SUBTITLE)).toBeTruthy();
    expect(SUPER_ADMINISTRATORS_SUBTITLE).toBe(
      "Who can manage every jurisdiction. They create jurisdictions, change their settings and appoint each jurisdiction’s administrators. They don’t manage users, templates or requests inside a jurisdiction. You can add yourself."
    );
    expect(screen.getByText(TAKES_EFFECT_HINT)).toBeTruthy();
  });

  it("lists who holds the role in a captioned table, asking the API for that role and no jurisdiction", async () => {
    serve([
      holder("u-9", "chief@example.test", "as-9", { name: "Chief One" }),
      holder("u-8", "later@example.test", "as-8", { pending: true }),
    ]);
    render(<SuperAdministratorsPage />);

    const table = await screen.findByRole("table", {
      name: "Super administrators",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["Person", "Signed in", "Actions"]);
    expect(within(table).getAllByText("Chief One").length).toBeGreaterThan(0);
    expect(
      within(table).getAllByText("chief@example.test").length
    ).toBeGreaterThan(0);
    expect(within(table).getByText("Yes")).toBeTruthy();
    expect(within(table).getByText("Not yet")).toBeTruthy();
    const call = request.mock.calls.find(([e]) =>
      String(e).startsWith("/admin/users")
    );
    const params = new URLSearchParams(String(call?.[0]).split("?")[1]);
    expect(params.get("role")).toBe(SUPER);
    expect(params.has("jurisdiction")).toBe(false);
  });

  it("keeps only the holders of that role, whatever else the API sent", async () => {
    serve([
      holder("u-9", "chief@example.test", "as-9"),
      {
        id: "u-8",
        email: "judge@example.test",
        name: null,
        is_active: true,
        pending: false,
        assignments: [
          {
            id: "as-8",
            jurisdiction: { code: "ET", name: "Employment Tribunal" },
            role: "Judge",
          },
        ],
      },
    ]);
    render(<SuperAdministratorsPage />);

    expect(await seen("chief@example.test")).toBeTruthy();
    expect(screen.queryByText("judge@example.test")).toBeNull();
  });

  it("says so when nobody holds it yet", async () => {
    serve([]);
    render(<SuperAdministratorsPage />);
    expect(await seen("Nobody yet.")).toBeTruthy();
  });

  it("adds a super administrator by email, with no jurisdiction, and says so on the page and in a toast", async () => {
    serve();
    const user = userEvent.setup();
    render(<SuperAdministratorsPage />);

    await user.type(
      await screen.findByLabelText("Sign-in email"),
      "New@Example.test"
    );
    await user.click(
      screen.getByRole("button", { name: "Add super administrator" })
    );

    expect(await seen("new@example.test")).toBeTruthy();
    const post = posts()[0];
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      user_id: null,
      email: "new@example.test",
      jurisdiction: null,
      role: SUPER,
    });
    expect(toast.success).toHaveBeenCalledWith(
      "new@example.test is now a super administrator"
    );
    expect(
      document.querySelector("[data-slot=role-holders-status]")?.textContent
    ).toBe("new@example.test is now a super administrator");
  });

  describe("checks the box on submit, with a message under the label", () => {
    it("asks for an email when the box is empty, and sends nothing", async () => {
      serve();
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);
      await seen("chief@example.test");

      await user.click(
        screen.getByRole("button", { name: "Add super administrator" })
      );

      const input = screen.getByLabelText("Sign-in email");
      expect(screen.getByText("Enter a sign-in email")).toBeTruthy();
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.getAttribute("aria-describedby")).toContain(
        "super-administrators-who-error"
      );
      await waitFor(() => expect(document.activeElement).toBe(input));
      expect(posts()).toHaveLength(0);
    });

    it("asks for the right format", async () => {
      serve();
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);

      await user.type(await screen.findByLabelText("Sign-in email"), "chief");
      await user.click(
        screen.getByRole("button", { name: "Add super administrator" })
      );

      expect(
        screen.getByText(
          "Enter a sign-in email in the right format, like name@justice.gov.uk"
        )
      ).toBeTruthy();
      expect(posts()).toHaveLength(0);
    });

    it("says who is already one, whatever the case", async () => {
      serve();
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);

      await user.type(
        await screen.findByLabelText("Sign-in email"),
        "Chief@Example.test"
      );
      await user.click(
        screen.getByRole("button", { name: "Add super administrator" })
      );

      expect(
        screen.getByText("chief@example.test is already a super administrator")
      ).toBeTruthy();
      expect(posts()).toHaveLength(0);
    });

    it("clears the message when the box changes", async () => {
      serve();
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);
      await seen("chief@example.test");
      await user.click(
        screen.getByRole("button", { name: "Add super administrator" })
      );
      expect(screen.getByText("Enter a sign-in email")).toBeTruthy();

      await user.type(screen.getByLabelText("Sign-in email"), "a");

      expect(screen.queryByText("Enter a sign-in email")).toBeNull();
    });
  });

  describe("Add me", () => {
    it("lets the person using the page add themselves", async () => {
      serve([]);
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);

      await user.click(await screen.findByRole("button", { name: "Add me" }));

      await waitFor(() => expect(posts()).toHaveLength(1));
      expect(JSON.parse(String(posts()[0]?.[1]?.body))).toEqual({
        user_id: "u-1",
        email: null,
        jurisdiction: null,
        role: SUPER,
      });
      expect(await seen("(you)")).toBeTruthy();
      expect(toast.success).toHaveBeenCalledWith(
        "You are now a super administrator"
      );
      // It goes once you hold the role, and focus stays in the form.
      expect(screen.queryByRole("button", { name: "Add me" })).toBeNull();
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByLabelText("Sign-in email")
        )
      );
    });

    it("is not shown when you already hold the role", async () => {
      serve([holder("u-1", "someone@localhost.test", "as-1")]);
      render(<SuperAdministratorsPage />);

      await seen("(you)");
      expect(screen.queryByRole("button", { name: "Add me" })).toBeNull();
    });
  });

  describe("Remove", () => {
    it("asks first, with a confirm that names the person, and does nothing on Cancel", async () => {
      serve([
        holder("u-9", "chief@example.test", "as-9", { name: "Chief One" }),
      ]);
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);

      const remove = await screen.findByRole("button", {
        name: "Remove Chief One",
      });
      await user.click(remove);

      const dialog = await screen.findByRole("alertdialog", {
        name: "Remove Chief One?",
      });
      expect(
        within(dialog).getByText(
          "They’ll no longer be able to manage every jurisdiction."
        )
      ).toBeTruthy();
      expect(deletes()).toHaveLength(0);

      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(deletes()).toHaveLength(0);
      expect(document.activeElement).toBe(remove);
    });

    it("removes one once confirmed, including oneself", async () => {
      serve([
        holder("u-1", "someone@localhost.test", "as-1"),
        holder("u-9", "chief@example.test", "as-9"),
      ]);
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);

      await user.click(
        await screen.findByRole("button", {
          name: "Remove someone@localhost.test",
        })
      );
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Remove",
        })
      );

      await waitFor(() =>
        expect(
          screen.queryByRole("button", {
            name: "Remove someone@localhost.test",
          })
        ).toBeNull()
      );
      expect(request).toHaveBeenCalledWith("/admin/assignments/as-1", {
        method: "DELETE",
      });
      expect(screen.getAllByText("chief@example.test").length).toBeGreaterThan(
        0
      );
      expect(toast.success).toHaveBeenCalledWith(
        "someone@localhost.test is no longer a super administrator"
      );
      // "Add me" comes back, now that you do not hold it.
      expect(
        await screen.findByRole("button", { name: "Add me" })
      ).toBeTruthy();
    });

    it("shows the API's reason in the dialog and keeps it open", async () => {
      serve();
      const base = request.getMockImplementation() as typeof apiClient.request;
      request.mockImplementation(async (endpoint, options) =>
        options?.method === "DELETE"
          ? {
              error: "You cannot remove that role",
              status: 403,
              code: "assignment_not_allowed",
            }
          : base(endpoint, options)
      );
      const user = userEvent.setup();
      render(<SuperAdministratorsPage />);

      await user.click(
        await screen.findByRole("button", { name: "Remove chief@example.test" })
      );
      const dialog = await screen.findByRole("alertdialog");
      await user.click(within(dialog).getByRole("button", { name: "Remove" }));

      expect(
        await within(dialog).findByText("You cannot remove that role")
      ).toBeTruthy();
      expect(toast.error).toHaveBeenCalledWith("You cannot remove that role");
      expect(screen.getAllByText("chief@example.test").length).toBeGreaterThan(
        0
      );
    });
  });

  it("shows the API's reason when it refuses an add", async () => {
    serve();
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) =>
      endpoint === "/admin/assignments"
        ? {
            error: "You cannot give that role",
            status: 403,
            code: "assignment_not_allowed",
          }
        : base(endpoint, options)
    );
    const user = userEvent.setup();
    render(<SuperAdministratorsPage />);

    await user.type(
      await screen.findByLabelText("Sign-in email"),
      "x@example.test"
    );
    await user.click(
      screen.getByRole("button", { name: "Add super administrator" })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("You cannot give that role")
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(
      document.querySelector("[data-slot=role-holders-status]")?.textContent
    ).toBe("You cannot give that role");
  });

  it("says the list may be incomplete when the API's list was cut short", async () => {
    // A long user list the page only read the first part of (live `fetchUsersHolding`).
    const many = Array.from({ length: 100 }, (_, i) =>
      i === 0
        ? holder("u-0", "chief@example.test", "as-0")
        : ({
            id: `u-${i}`,
            email: `judge${i}@example.test`,
            name: null,
            is_active: true,
            pending: false,
            assignments: [
              {
                id: `x-${i}`,
                jurisdiction: { code: "ET", name: "Employment Tribunal" },
                role: "Judge",
              },
            ],
          } satisfies AdminUser)
    );
    request.mockImplementation(async (endpoint: string) => {
      if (String(endpoint).startsWith("/admin/users")) {
        return {
          data: { items: many, total: 5000, page: 1, page_size: 100 },
        };
      }
      throw new Error(`Unexpected ${endpoint}`);
    });
    render(<SuperAdministratorsPage />);

    await seen("chief@example.test");
    expect(screen.getByText(/This list may be incomplete/)).toBeTruthy();
  });

  it("shows an error from the API with Retry", async () => {
    request.mockResolvedValue({ error: "The API is down", status: 500 });
    render(<SuperAdministratorsPage />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("never shows a system administrator, in the list or the copy", async () => {
    serve();
    const { container } = render(<SuperAdministratorsPage />);
    await seen("chief@example.test");
    const region = screen.getByRole("region", {
      name: "Super administrators",
    });
    expect(within(region).getAllByRole("row")).toHaveLength(2); // header and one holder
    expect(container.textContent).not.toMatch(
      /system ?administrator|sysadmin/i
    );
  });
});
