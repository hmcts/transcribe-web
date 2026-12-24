import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PeoplePage } from "@/components/manage/people/people-page";
import type { MeResponse } from "@/lib/access/types";
import type { AdminUser } from "@/lib/admin-users-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { IAC_REF, ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";
import { expectAlsoOnPage } from "./toast-content-on-page";

// M-2, S-6.2, manageother-9: the Add a person or give roles drawer. Live behaviour of
// `AddRolesForm` that it keeps (tests/unit/admin-users-panel.test.tsx "adding a user"): the
// API-scoped picker, one assignment per role, the refused roles kept ticked with the API's
// reason, the "Added ... to ... as ..." words. New: the drawer, the validation on submit with
// an error summary, a description under each role and a test group choice per role.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
const persona: MeResponse = ME.jurisdictionAdministrator;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));

import { toast } from "@/lib/toast";

// Radix's checkbox measures itself; jsdom has no ResizeObserver.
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
  assignments: [at("as-1", "Judge")],
});
const GONE = person({ id: "u-gone", email: "gone@example.test" });

interface Server {
  users: AdminUser[];
  testerRoles: string[];
  /** Refuse POST /admin/assignments for a role. */
  refuse: Record<string, { error: string; status: number; code?: string }>;
}

function serve(initial: Partial<Server> = {}) {
  const state: Server = {
    users: [ANNA, GONE],
    testerRoles: ["Judge", "LegalTextManager"],
    refuse: {},
    ...initial,
  };
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      const body = options?.body ? JSON.parse(String(options.body)) : undefined;
      const [path, query = ""] = endpoint.split("?");
      const params = new URLSearchParams(query);
      if (path === "/admin/roles") {
        return {
          data: {
            // The API lists the global role too: the drawer must not offer it (DIAAT-403).
            roles: [
              "Judge",
              "LegalTextManager",
              "JurisdictionSuperAdministrator",
            ],
            tester_roles: state.testerRoles,
          },
        };
      }
      if (path === "/admin/users" && method === "GET") {
        const search = (params.get("search") ?? "").toLowerCase();
        const rows = state.users.filter((u) => u.email.includes(search));
        return {
          data: { items: rows, total: rows.length, page: 1, page_size: 25 },
        };
      }
      if (path === "/admin/assignments" && method === "POST") {
        if (state.refuse[body.role]) return state.refuse[body.role];
        return {
          data: {
            id: "new",
            jurisdiction: { code: body.jurisdiction },
            role: body.role,
          },
          status: 201,
        };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
  return state;
}

const posts = () =>
  request.mock.calls
    .filter(
      ([endpoint, o]) =>
        o?.method === "POST" && String(endpoint) === "/admin/assignments"
    )
    .map(([, o]) => JSON.parse(String(o?.body)));

const userListCalls = () =>
  request.mock.calls.filter(
    ([e, o]) =>
      (o?.method ?? "GET") === "GET" && String(e).startsWith("/admin/users?")
  );

async function openDrawer(user: ReturnType<typeof userEvent.setup>) {
  render(<PeoplePage />);
  await screen.findByText("anna@example.test");
  const add = screen.getByRole("button", {
    name: /Add a person or give roles/,
  });
  await user.click(add);
  const drawer = await screen.findByRole("dialog", {
    name: "Add a person or give roles",
  });
  await within(drawer).findByLabelText("Judge");
  return { add, drawer };
}

beforeEach(() => {
  request.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("the drawer", () => {
  it("opens from the header button with the fields, a description under each role and the note about administrators", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    expect(within(drawer).getByLabelText("Sign-in email")).toBeTruthy();
    expect(
      within(drawer).getByText(
        "People who have signed in appear as you type. Anyone else is added by email and gets the roles when they first sign in."
      )
    ).toBeTruthy();
    // The working jurisdiction only (live rule).
    const jurisdiction = within(drawer).getByLabelText("Jurisdiction");
    expect(
      within(jurisdiction)
        .getAllByRole("option")
        .map((o) => o.textContent)
    ).toEqual(["Immigration and Asylum Chamber"]);
    // The roles the API lists, minus the global one, each with its plain-English line.
    const roles = within(
      within(drawer).getByRole("group", { name: "Roles" })
    ).getAllByRole("checkbox");
    expect(roles.map((r) => r.id)).toEqual([
      "add-role-Judge",
      "add-role-LegalTextManager",
    ]);
    expect(
      within(drawer).getByLabelText("Judge").getAttribute("aria-describedby")
    ).toBe("add-role-Judge-description");
    expect(
      within(drawer).getByText(
        "Dictate, upload recordings and see their own work"
      )
    ).toBeTruthy();
    expect(
      within(drawer).getByText("Edit the jurisdiction’s content lists")
    ).toBeTruthy();
    expect(
      within(drawer).getByText(
        "Administrators are appointed by a super administrator, in Jurisdictions."
      )
    ).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Add" })).toBeTruthy();
  });

  it("never offers the global role, and gives a person one set of roles per submit (one email field)", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    expect(
      within(drawer).queryByLabelText("Jurisdiction super administrator")
    ).toBeNull();
    expect(within(drawer).getAllByLabelText("Sign-in email")).toHaveLength(1);
  });
});

describe("validation on submit", () => {
  it("when the roles could not be loaded, Add stays enabled: submitting shows the reason in an error summary that takes focus, and sends nothing (AC-X7)", async () => {
    serve();
    const served = request.getMockImplementation();
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (String(endpoint).startsWith("/admin/roles"))
          throw new Error("Roles are offline");
        return served?.(endpoint, options) as ReturnType<typeof request>;
      }
    );
    const user = userEvent.setup();
    render(<PeoplePage />);
    await screen.findByText("anna@example.test");
    await user.click(
      screen.getByRole("button", { name: /Add a person or give roles/ })
    );
    const drawer = await screen.findByRole("dialog", {
      name: "Add a person or give roles",
    });
    const add = within(drawer).getByRole("button", { name: "Add" });
    expect((add as HTMLButtonElement).disabled).toBe(false);
    expect(add.getAttribute("aria-disabled")).toBeNull();
    await user.click(add);

    const summary = await within(drawer).findByText("There's a problem");
    const box = summary.closest('[data-slot="error-summary"]') as HTMLElement;
    expect(document.activeElement).toBe(box);
    expect(
      within(box).getByRole("link", { name: /Roles are offline/ })
    ).toBeTruthy();
    expect(posts()).toEqual([]);
  });

  it("shows an error summary and inline messages, does not send anything and does not disable Add", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    const add = within(drawer).getByRole("button", { name: "Add" });
    expect((add as HTMLButtonElement).disabled).toBe(false);
    await user.click(add);

    const summary = await within(drawer).findByRole("alert");
    expect(within(summary).getByText("There's a problem")).toBeTruthy();
    expect(
      within(summary)
        .getAllByRole("link")
        .map((a) => a.textContent)
    ).toEqual(["Enter a sign-in email", "Choose at least one role to give"]);
    // The summary takes focus; each message is also inline, by its field.
    await waitFor(() => expect(document.activeElement).toBe(summary));
    expect(summary.getAttribute("tabindex")).toBe("-1");
    const email = within(drawer).getByLabelText("Sign-in email");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(
      within(drawer).getAllByText("Enter a sign-in email").length
    ).toBeGreaterThanOrEqual(2);
    expect(
      within(drawer).getAllByText("Choose at least one role to give").length
    ).toBeGreaterThanOrEqual(2);
    expect(posts()).toEqual([]);

    // A link goes to its field.
    await user.click(
      within(summary).getByRole("link", {
        name: "Choose at least one role to give",
      })
    );
    expect(document.activeElement).toBe(within(drawer).getByLabelText("Judge"));
  });

  it("says when an email is not in the right format, and clears the message when it is fixed", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "not-an-email"
    );
    await user.click(await within(drawer).findByLabelText("Judge"));
    await user.click(within(drawer).getByRole("button", { name: "Add" }));

    const summary = await within(drawer).findByRole("alert");
    expect(
      within(summary).getByRole("link", {
        name: "Enter a sign-in email in the right format, like name@justice.gov.uk",
      })
    ).toBeTruthy();
    expect(posts()).toEqual([]);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "@example.test"
    );
    expect(
      within(drawer).queryByText(
        "Enter a sign-in email in the right format, like name@justice.gov.uk"
      )
    ).toBeNull();
  });
});

describe("adding", () => {
  it("adds one person by email with two roles: one assignment each, a status line and toast, the list reloads, the drawer closes and focus returns to the button", async () => {
    serve();
    const user = userEvent.setup();
    const { add, drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "New.Person@Example.test"
    );
    await user.click(within(drawer).getByLabelText("Judge"));
    await user.click(within(drawer).getByLabelText("Legal text manager"));
    const before = userListCalls().length;
    await user.click(within(drawer).getByRole("button", { name: "Add" }));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()).toEqual([
      {
        user_id: null,
        email: "new.person@example.test",
        jurisdiction: "IAC",
        role: "Judge",
      },
      {
        user_id: null,
        email: "new.person@example.test",
        jurisdiction: "IAC",
        role: "LegalTextManager",
      },
    ]);
    const text =
      "Added new.person@example.test to IAC as judge, legal text manager";
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(text));
    expectAlsoOnPage(screen, text);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(userListCalls().length).toBeGreaterThan(before);
    await waitFor(() => expect(document.activeElement).toBe(add));
  });

  it("picks someone who has signed in from the API-scoped list and adds by their id", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    await user.type(within(drawer).getByLabelText("Sign-in email"), "gone");
    await user.click(
      await within(drawer).findByRole("button", { name: /gone@example.test/ })
    );
    await user.click(within(drawer).getByLabelText("Judge"));
    await user.click(within(drawer).getByRole("button", { name: "Add" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual({
      user_id: "u-gone",
      email: null,
      jurisdiction: "IAC",
      role: "Judge",
    });
    // The suggestions come from `GET /admin/users` with the typed text, nothing wider.
    expect(
      request.mock.calls.some(([e]) => String(e).startsWith("/admin/accounts"))
    ).toBe(false);
  });

  it("puts only the ticked role in the test group, and offers the choice only for roles the API says can be in it", async () => {
    serve({ testerRoles: ["Judge"] });
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    // Nothing to choose until a role is ticked.
    expect(within(drawer).queryByLabelText(/In the test group/)).toBeNull();
    await user.click(within(drawer).getByLabelText("Legal text manager"));
    // Not a role the API lists in `tester_roles`.
    expect(within(drawer).queryByLabelText(/In the test group/)).toBeNull();
    await user.click(within(drawer).getByLabelText("Judge"));
    const group = within(drawer).getByLabelText(/In the test group/);
    await user.click(group);
    expect(group.getAttribute("aria-checked")).toBe("true");
    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "t@example.test"
    );
    await user.click(within(drawer).getByRole("button", { name: "Add" }));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()).toEqual([
      {
        user_id: null,
        email: "t@example.test",
        jurisdiction: "IAC",
        role: "LegalTextManager",
      },
      {
        user_id: null,
        email: "t@example.test",
        jurisdiction: "IAC",
        role: "Judge",
        tester: true,
      },
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      "Added t@example.test to IAC as legal text manager, judge, in the test group"
    );
  });

  it("keeps a refused role ticked with the API's reason, still adds the others and leaves the drawer open", async () => {
    serve({
      refuse: {
        LegalTextManager: {
          error: "You cannot give that role",
          status: 403,
          code: "assignment_not_allowed",
        },
      },
    });
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "x@example.test"
    );
    await user.click(within(drawer).getByLabelText("Judge"));
    await user.click(within(drawer).getByLabelText("Legal text manager"));
    await user.click(within(drawer).getByRole("button", { name: "Add" }));

    const reason =
      "Legal text manager was not added: You cannot give that role";
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
    expect(toast.success).toHaveBeenCalledWith(
      "Added x@example.test to IAC as judge"
    );
    expectAlsoOnPage(screen, reason);
    // The summary says which and links to it; the drawer stays open and takes focus there.
    const summary = await within(drawer).findByRole("alert");
    expect(within(summary).getByRole("link", { name: reason })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(summary));
    expect(
      within(drawer)
        .getByLabelText("Legal text manager")
        .getAttribute("aria-checked")
    ).toBe("true");
    // Judge was given: it now reads as held, not offered again.
    const judge = within(drawer).getByLabelText(/Judge/) as HTMLButtonElement;
    expect(judge.disabled).toBe(true);
    expect(within(drawer).getByText(/already has it/)).toBeTruthy();

    // Submitting again sends only the refused role.
    request.mockClear();
    serve();
    await user.click(within(drawer).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].role).toBe("LegalTextManager");
  });

  it("shows the ambiguous email message and keeps what was entered", async () => {
    serve({
      refuse: {
        Judge: { error: "Ambiguous", status: 409, code: "ambiguous_email" },
      },
    });
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "twin@example.test"
    );
    await user.click(within(drawer).getByLabelText("Judge"));
    await user.click(within(drawer).getByRole("button", { name: "Add" }));

    const summary = await within(drawer).findByRole("alert");
    expect(summary.textContent).toMatch(
      /More than one person has signed in with that email address/
    );
    expect(
      (within(drawer).getByLabelText("Sign-in email") as HTMLInputElement).value
    ).toBe("twin@example.test");
    expect(
      within(drawer).getByLabelText("Judge").getAttribute("aria-checked")
    ).toBe("true");
  });
});

describe("opened from a row (Give roles…)", () => {
  async function openFromRow(user: ReturnType<typeof userEvent.setup>) {
    render(<PeoplePage />);
    const options = await screen.findByRole("button", {
      name: "Options for Anna Judge",
    });
    await user.click(options);
    await user.click(
      await screen.findByRole("menuitem", { name: "Give roles…" })
    );
    const drawer = await screen.findByRole("dialog", {
      name: "Give roles · Anna Judge",
    });
    await within(drawer).findByLabelText(/Judge/);
    return { options, drawer };
  }

  it("fills the email and makes it read-only, shows the held role ticked and disabled, and says Save", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openFromRow(user);

    const email = within(drawer).getByLabelText(
      "Sign-in email"
    ) as HTMLInputElement;
    expect(email.value).toBe("anna@example.test");
    expect(email.readOnly).toBe(true);
    // No way to swap the person.
    expect(within(drawer).queryByRole("button", { name: "Change" })).toBeNull();
    const judge = within(drawer).getByLabelText(/Judge/) as HTMLButtonElement;
    expect(judge.disabled).toBe(true);
    expect(judge.getAttribute("aria-checked")).toBe("true");
    expect(within(drawer).getByText(/\(already has it\)/)).toBeTruthy();
    expect(within(drawer).queryByRole("button", { name: "Add" })).toBeNull();
    expect(within(drawer).getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("gives only the new role, by the person's id, and returns focus to the row's options button", async () => {
    serve();
    const user = userEvent.setup();
    const { options, drawer } = await openFromRow(user);

    await user.click(within(drawer).getByLabelText("Legal text manager"));
    await user.click(within(drawer).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0]).toEqual({
      user_id: "u-anna",
      email: null,
      jurisdiction: "IAC",
      role: "LegalTextManager",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(options));
  });

  it("asks for a role on Save when nothing new is ticked (the held role does not count)", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openFromRow(user);

    await user.click(within(drawer).getByRole("button", { name: "Save" }));
    expect(
      await within(drawer).findByRole("link", {
        name: "Choose at least one role to give",
      })
    ).toBeTruthy();
    expect(posts()).toEqual([]);
  });
});

describe("closing", () => {
  it("closes with Escape when nothing is entered, and gives focus back to the button", async () => {
    serve();
    const user = userEvent.setup();
    const { add } = await openDrawer(user);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(add));
  });

  it("asks before closing when an email is entered and not added: Keep editing keeps it, Discard closes", async () => {
    serve();
    const user = userEvent.setup();
    const { add, drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "half@exam"
    );
    await user.keyboard("{Escape}");

    const ask = await screen.findByRole("alertdialog", {
      name: "Discard what you entered?",
    });
    await user.click(within(ask).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      (
        within(screen.getByRole("dialog")).getByLabelText(
          "Sign-in email"
        ) as HTMLInputElement
      ).value
    ).toBe("half@exam");

    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" })
    );
    const again = await screen.findByRole("alertdialog", {
      name: "Discard what you entered?",
    });
    await user.click(within(again).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts()).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(add));
  });

  it("asks before closing when only a role is ticked", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    await user.click(within(drawer).getByLabelText("Judge"));
    await user.click(within(drawer).getByRole("button", { name: "Cancel" }));
    expect(
      await screen.findByRole("alertdialog", {
        name: "Discard what you entered?",
      })
    ).toBeTruthy();
  });

  it("starts afresh the next time it is opened", async () => {
    serve();
    const user = userEvent.setup();
    const { add, drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "half@exam"
    );
    await user.keyboard("{Escape}");
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Discard",
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(add);
    const reopened = await screen.findByRole("dialog", {
      name: "Add a person or give roles",
    });
    expect(
      (within(reopened).getByLabelText("Sign-in email") as HTMLInputElement)
        .value
    ).toBe("");
  });
});

describe("a jurisdiction switch while the drawer holds something", () => {
  it("is held back for unsaved work (the live guard), and not once the drawer is closed", async () => {
    serve();
    const user = userEvent.setup();
    const { drawer } = await openDrawer(user);

    await user.type(
      within(drawer).getByLabelText("Sign-in email"),
      "half@exam"
    );
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });

    await user.keyboard("{Escape}");
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Discard",
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });
});
