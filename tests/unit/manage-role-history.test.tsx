import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RoleHistoryDrawer,
  type RoleHistoryPerson,
} from "@/components/manage/role-history-drawer";
import {
  ROLE_HISTORY_PAGE_SIZE,
  RoleHistoryTable,
  roleChangeTone,
} from "@/components/manage/role-history-table";
import type { MeResponse } from "@/lib/access/types";
import type { RoleHistoryEntry } from "@/lib/admin-users-api";
import { apiClient } from "@/lib/api-client";
import { ME } from "../access-helpers";

// DIAAT-564 (M-2, M-12, S-6.2, S-6.13), DIAAT-406: the role-change history as a table and as
// a per-person drawer. Keeps the assertions of the live `RoleHistory` tests
// (admin-users-panel.test.tsx): labels, the system administrator's marker, a row with no
// actor or target, the API's refusal, and no request without `role_audit.read`.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.jurisdictionAdministrator;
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

const request = vi.mocked(apiClient.request);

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

interface Server {
  history: RoleHistoryEntry[];
  /** A refusal for the next calls: the API's own message. */
  refuse?: { error: string; status: number } | null;
}

function serve(initial: Partial<Server> = {}) {
  const state: Server = { history: [], refuse: null, ...initial };
  request.mockImplementation(async (endpoint: string) => {
    const [path, query = ""] = endpoint.split("?");
    if (path !== "/admin/role-history")
      throw new Error(`Unexpected ${endpoint}`);
    if (state.refuse) return state.refuse;
    const params = new URLSearchParams(query);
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
  });
  return state;
}

const historyCalls = () =>
  request.mock.calls.filter(([endpoint]) =>
    String(endpoint).startsWith("/admin/role-history")
  );

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  request.mockReset();
});

describe("the role history table", () => {
  it("names the table, with column headers, and shows the change as words", async () => {
    serve({
      history: [
        entry(),
        entry({ id: "h-2", change: "assignment.removed" }),
        entry({ id: "h-3", change: "user.deactivated", role: null }),
        entry({ id: "h-4", change: "user.reactivated", role: null }),
        entry({ id: "h-5", change: "membership.leave" }),
        entry({
          id: "h-6",
          change: "access_request.approved",
          actor_context: null,
        }),
        entry({
          id: "h-7",
          change: "access_request.rejected",
          actor_context: null,
        }),
        entry({ id: "h-8", change: "test_group.added" }),
        entry({ id: "h-9", change: "test_group.removed" }),
      ],
    });
    render(<RoleHistoryTable />);

    const table = await screen.findByRole("table", { name: "Role history" });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "When",
      "Change",
      "Person",
      "Role",
      "Jurisdiction",
      "Done by",
    ]);
    for (const header of headers)
      expect(header.getAttribute("scope")).toBe("col");
    for (const label of [
      "Role given",
      "Role removed",
      "Deactivated",
      "Reactivated",
      "Left the jurisdiction",
      "Request approved",
      "Request rejected",
      "Put in the test group",
      "Taken out of the test group",
    ]) {
      expect(within(table).getByText(label)).toBeTruthy();
    }
    expect(
      within(table).getAllByText("anna@example.test").length
    ).toBeGreaterThan(0);
    expect(within(table).getAllByText("Judge").length).toBeGreaterThan(0);
    expect(within(table).getAllByText("IAC").length).toBeGreaterThan(0);
    expect(
      within(table).getAllByText("as jurisdiction administrator in IAC").length
    ).toBeGreaterThan(0);
    expect(
      within(table).getAllByText(/2 Nov 2026/, { selector: "td" }).length
    ).toBe(9);
  });

  it("colours the change as well as naming it: green given, amber removed, blue test group, red deactivated", () => {
    expect(roleChangeTone("assignment.added")).toBe("green");
    expect(roleChangeTone("assignment.removed")).toBe("amber");
    expect(roleChangeTone("test_group.added")).toBe("blue");
    expect(roleChangeTone("test_group.removed")).toBe("blue");
    expect(roleChangeTone("user.deactivated")).toBe("red");
    expect(roleChangeTone("something.new")).toBe("neutral");
  });

  it("shows a change from the system permissions as 'System administrator' and never breaks on odd rows", async () => {
    serve({
      history: [
        entry({
          id: "h-sys",
          actor: { id: null, email: "system administrator" },
          actor_context: null,
        }),
        entry({
          id: "h-sys2",
          actor: { id: null, email: "sysadmin@example.test" },
          actor_context: null,
        }),
        entry({ id: "h-norm" }),
        {
          ...entry({ id: "h-odd" }),
          actor: undefined,
          target: undefined,
        } as unknown as RoleHistoryEntry,
        entry({ id: "h-new", change: "something.new", actor_context: null }),
      ],
    });
    render(<RoleHistoryTable />);

    const table = await screen.findByRole("table");
    // The API's marker (not an address) reads as words, an address it did give is shown, and a
    // row with no actor falls back to the same words.
    expect(within(table).getAllByText("System administrator")).toHaveLength(2);
    expect(within(table).queryByText("system administrator")).toBeNull();
    expect(within(table).getByText("sysadmin@example.test")).toBeTruthy();
    expect(
      within(table).getAllByText("bob@example.test").length
    ).toBeGreaterThan(0);
    // A change this release does not know is shown as the API sent it.
    expect(within(table).getByText("something.new")).toBeTruthy();
    expect(within(table).getAllByRole("row")).toHaveLength(6);
  });

  it("pages 50 at a time and asks the API for the next page", async () => {
    const many = Array.from({ length: ROLE_HISTORY_PAGE_SIZE + 5 }, (_, i) =>
      entry({
        id: `h-${i}`,
        target: { id: `u-${i}`, email: `p${i}@example.test` },
      })
    );
    serve({ history: many });
    const user = userEvent.setup();
    render(<RoleHistoryTable />);

    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(
      ROLE_HISTORY_PAGE_SIZE + 1
    );
    expect(screen.getByText("Page 1 of 2 (55 in all)")).toBeTruthy();
    expect(String(historyCalls()[0][0])).toContain("page_size=50");
    // The UI adds no filter of its own: no jurisdiction, no user.
    expect(String(historyCalls()[0][0])).not.toContain("jurisdiction=");
    expect(String(historyCalls()[0][0])).not.toContain("user=");

    await user.click(screen.getByRole("button", { name: "Next" }));

    await screen.findByText("Page 2 of 2 (55 in all)");
    await waitFor(() =>
      expect(
        within(screen.getByRole("table")).getAllByRole("row")
      ).toHaveLength(6)
    );
    expect(String(historyCalls().at(-1)?.[0])).toContain("page=2");
  });

  it("says so when nothing has been recorded", async () => {
    serve({ history: [] });
    render(<RoleHistoryTable />);
    expect(
      await screen.findByText("No role changes recorded yet.")
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows the API's reason on a refusal and tries again", async () => {
    const state = serve({
      history: [entry()],
      refuse: { error: "Needs role_audit.read", status: 403 },
    });
    const user = userEvent.setup();
    render(<RoleHistoryTable />);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Needs role_audit.read"
    );
    state.refuse = null;
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a jurisdiction super administrator whatever the API sent, with no filter of its own", async () => {
    persona = ME.jurisdictionSuperAdministrator;
    serve({
      history: [
        entry({ jurisdiction: "IAC" }),
        entry({ id: "h-et", jurisdiction: "ET" }),
      ],
    });
    render(<RoleHistoryTable />);

    const table = await screen.findByRole("table");
    expect(within(table).getByText("IAC")).toBeTruthy();
    expect(within(table).getByText("ET")).toBeTruthy();
  });

  it("renders nothing, and asks for nothing, without role_audit.read", async () => {
    persona = {
      ...ME.jurisdictionAdministrator,
      permissions: ME.jurisdictionAdministrator.permissions.filter(
        (p) => p !== "role_audit.read"
      ),
    };
    serve({ history: [entry()] });
    const { container } = render(<RoleHistoryTable />);

    expect(container.textContent).toBe("");
    expect(historyCalls()).toHaveLength(0);
  });
});

const ANNA: RoleHistoryPerson = {
  id: "u-anna",
  name: "Anna Judge",
  email: "anna@example.test",
  isActive: true,
};

/** A row button that opens the drawer and a place to keep the "options button". */
function Harness({
  person = ANNA,
  scope = "people",
  withReturn = false,
}: {
  person?: RoleHistoryPerson;
  scope?: "people" | "accounts";
  withReturn?: boolean;
}) {
  const [open, setOpen] = useState<RoleHistoryPerson | null>(null);
  const options = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(person)}>
        Opener
      </button>
      <button type="button" ref={options}>
        Options of {person.email}
      </button>
      <RoleHistoryDrawer
        person={open}
        scope={scope}
        jurisdictionName="Immigration and Asylum Chamber"
        returnFocusRef={withReturn ? options : undefined}
        onClose={() => setOpen(null)}
      />
    </>
  );
}

describe("the per-person role history drawer", () => {
  const HISTORY = [
    entry(),
    entry({ id: "h-2", change: "user.deactivated", role: null }),
    entry({
      id: "h-other",
      target: { id: "u-gone", email: "gone@example.test" },
    }),
  ];

  it("on People: titled History, scoped to this person, with the jurisdiction's line", async () => {
    serve({ history: HISTORY });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Opener" }));

    const dialog = await screen.findByRole("dialog", {
      name: "History · Anna Judge",
    });
    expect(
      within(dialog).getByText(
        "Every saved role change for Anna Judge in Immigration and Asylum Chamber."
      )
    ).toBeTruthy();
    const table = await within(dialog).findByRole("table", {
      name: "Role history for Anna Judge",
    });
    expect(String(historyCalls()[0][0])).toContain("user=u-anna");
    // Only this person's rows, and no Person column.
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).queryByText("gone@example.test")).toBeNull();
    expect(
      within(table).queryByRole("columnheader", { name: "Person" })
    ).toBeNull();
    expect(
      within(table).getByRole("columnheader", { name: "Done by" })
    ).toBeTruthy();
    expect(
      within(dialog).queryByText(/This account is deactivated/)
    ).toBeNull();
  });

  it("on All accounts: titled Role history, across every jurisdiction, and says a deactivated account keeps its roles", async () => {
    persona = ME.jurisdictionSuperAdministrator;
    serve({ history: HISTORY });
    const user = userEvent.setup();
    render(<Harness scope="accounts" person={{ ...ANNA, isActive: false }} />);
    await user.click(screen.getByRole("button", { name: "Opener" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Role history · Anna Judge",
    });
    expect(dialog.textContent).toContain(
      "Every role given or removed, in every jurisdiction, and by whom."
    );
    expect(dialog.textContent).toContain(
      "This account is deactivated. Its roles are kept."
    );
  });

  it("uses the email when the person has no name", async () => {
    serve({ history: HISTORY });
    const user = userEvent.setup();
    render(
      <Harness
        person={{ id: "u-anna", name: null, email: "anna@example.test" }}
      />
    );
    await user.click(screen.getByRole("button", { name: "Opener" }));

    expect(
      await screen.findByRole("dialog", { name: "History · anna@example.test" })
    ).toBeTruthy();
  });

  it("says so when the person has no recorded changes, and shows a refusal with Try again", async () => {
    const state = serve({
      history: [],
      refuse: { error: "Not allowed", status: 403 },
    });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Opener" }));

    const dialog = await screen.findByRole("dialog");
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Not allowed"
    );
    state.refuse = null;
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(
      await within(dialog).findByText("No role changes recorded yet.")
    ).toBeTruthy();
  });

  it("closes on Escape and gives focus back to the button that opened it", async () => {
    serve({ history: HISTORY });
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Opener" });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("table");
    // Focus is inside the drawer (trapped there while it is open).
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("gives focus to the control it was told to, such as a row's options button", async () => {
    serve({ history: HISTORY });
    const user = userEvent.setup();
    render(<Harness withReturn />);
    await user.click(screen.getByRole("button", { name: "Opener" }));
    await screen.findByRole("dialog");

    await user.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Options of anna@example.test" })
    );
  });

  it("does not open, or ask the API, without role_audit.read", async () => {
    persona = {
      ...ME.jurisdictionAdministrator,
      permissions: ME.jurisdictionAdministrator.permissions.filter(
        (p) => p !== "role_audit.read"
      ),
    };
    serve({ history: HISTORY });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Opener" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(historyCalls()).toHaveLength(0);
  });
});
