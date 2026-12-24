import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessRequest, MeResponse } from "@/lib/access/types";
import { toastStore } from "@/lib/toast";
import { ET_REF, IAC_REF, ME, SSCS_REF } from "../access-helpers";
import { expectAlsoOnPage } from "./toast-content-on-page";

// Your access at /account (content-8): the roles table, then the request form and the
// requests, from the live access provider's data.

let persona: MeResponse = ME.manyJurisdictions;
const checkAgain = vi.hoisted(() => vi.fn());
vi.mock("@/providers/access", async () => {
  const mocked = (await import("../access-helpers")).mockAccessModule(
    () => persona
  );
  return {
    ...mocked,
    useAccess: () => ({ ...mocked.useAccess(), checkAgain }),
  };
});
const api = vi.hoisted(() => ({
  fetchPublicJurisdictions: vi.fn(),
  fetchMyAccessRequests: vi.fn(),
  createAccessRequest: vi.fn(),
  withdrawAccessRequest: vi.fn(),
}));
vi.mock("@/lib/access/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/api")>()),
  ...api,
}));

import AccountPage, { metadata } from "@/app/account/page";

class ResizeObserverStub {
  observe() {
    /* not needed in jsdom */
  }
  unobserve() {
    /* not needed in jsdom */
  }
  disconnect() {
    /* not needed in jsdom */
  }
}

const earlier = (over: Partial<AccessRequest> = {}): AccessRequest => ({
  id: "r-1",
  jurisdiction: { code: "UT", name: "Upper Tribunal" },
  roles: ["Judge"],
  status: "rejected",
  created_at: "2026-11-12T10:00:00Z",
  decided_at: "2026-11-14T10:00:00Z",
  reason: "Not a member of this tribunal.",
  ...over,
});

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
  persona = ME.manyJurisdictions;
  for (const fn of Object.values(api)) fn.mockReset();
  toastStore.reset();
  api.fetchPublicJurisdictions.mockResolvedValue([ET_REF, IAC_REF, SSCS_REF]);
  api.fetchMyAccessRequests.mockResolvedValue([]);
  checkAgain.mockReset();
  checkAgain.mockImplementation(async () => persona);
});

const rowOf = (name: string) =>
  screen.getByRole("rowheader", { name: new RegExp(name) }).closest("tr");

describe("Your access page: structure", () => {
  it("has the title, one h1 and the muted line", async () => {
    render(<AccountPage />);
    await screen.findByRole("button", { name: "Send request" });

    expect(metadata.title).toBe("Your access");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Your access" })
    ).toBeTruthy();
    expect(
      screen.getByText("What you can do in BenchNotes, and where.")
    ).toBeTruthy();
  });

  it("renders a div, not a second main, and not a second #main-content (the layout's main is the skip-link target)", async () => {
    const { container } = render(<AccountPage />);
    await screen.findByRole("button", { name: "Send request" });

    expect(container.querySelector("main")).toBeNull();
    expect(container.querySelector("#main-content")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Your access");
  });

  it("lays out the roles table, Ask for access, Waiting, Earlier requests, then Leave in that order", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([
      earlier({ id: "r-2", status: "pending", decided_at: null, reason: null }),
      earlier(),
    ]);
    render(<AccountPage />);
    await screen.findByRole("heading", { name: "Earlier requests" });

    const order = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(order).toEqual([
      "Ask for access",
      "Waiting for a decision",
      "Earlier requests",
      "Leave a jurisdiction",
    ]);
    const table = screen.getByRole("table");
    const ask = screen.getByRole("heading", { name: "Ask for access" });
    expect(
      table.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});

describe("Your access page: the roles table", () => {
  it("lists roles by jurisdiction, with a caption, scoped headers and a row header", async () => {
    render(<AccountPage />);
    const table = await screen.findByRole("table", { name: "Your roles" });

    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => [th.textContent, th.getAttribute("scope")])
    ).toEqual([
      ["Jurisdiction", "col"],
      ["Roles", "col"],
    ]);
    const iac = rowOf("Immigration and Asylum Chamber");
    expect(within(iac as HTMLElement).getByText("Judge")).toBeTruthy();
    const et = rowOf("Employment Tribunal") as HTMLElement;
    expect(
      within(et)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual(["Judge", "Legal text manager"]);
    const sscs = rowOf("Social Security and Child Support") as HTMLElement;
    expect(within(sscs).getByText("Jurisdiction administrator")).toBeTruthy();
  });

  it("hides the jurisdiction code from assistive technology and gives the badges a border", async () => {
    render(<AccountPage />);
    await screen.findByRole("table");

    const code = screen.getByText("IAC");
    expect(code.getAttribute("aria-hidden")).toBe("true");
    // The name of the row is the jurisdiction's name, without the code.
    expect(
      screen.getByRole("rowheader", { name: "Immigration and Asylum Chamber" })
    ).toBeTruthy();
    const badge = within(
      rowOf("Immigration and Asylum Chamber") as HTMLElement
    ).getByText("Judge");
    expect(badge.className).toContain("border");
  });

  it("scrolls in its own labelled region that the keyboard can reach", async () => {
    render(<AccountPage />);
    const region = await screen.findByRole("region", {
      name: "Your roles by jurisdiction",
    });

    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.className).toContain("overflow-x-auto");
    expect(within(region).getByRole("table")).toBeTruthy();
    // Reachable by Tab.
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(region);
  });

  it("shows service-wide roles in a row of their own, apart from the jurisdictions", async () => {
    render(<AccountPage />);
    await screen.findByRole("table");

    const service = screen
      .getByRole("rowheader", { name: "Service-wide" })
      .closest("tr") as HTMLElement;
    expect(
      within(service).getByText("Jurisdiction super administrator")
    ).toBeTruthy();
    // Not folded into a jurisdiction's row.
    expect(
      within(rowOf("Employment Tribunal") as HTMLElement).queryByText(
        "Jurisdiction super administrator"
      )
    ).toBeNull();
  });

  it("shows the service-wide row for a system administrator with no jurisdiction, and says there is no jurisdiction role", async () => {
    persona = ME.sysadminOnly;
    render(<AccountPage />);
    await screen.findByRole("table");

    expect(
      screen.getByText("You don’t have a role in any jurisdiction yet.")
    ).toBeTruthy();
    const service = screen
      .getByRole("rowheader", { name: "Service-wide" })
      .closest("tr") as HTMLElement;
    expect(within(service).getByText("System administrator")).toBeTruthy();
  });

  it("shows the empty row alone for a user with no roles", async () => {
    persona = { ...ME.judge, assignments: [], permissions: ["access.request"] };
    render(<AccountPage />);
    await screen.findByRole("table");

    expect(
      screen.getByText("You don’t have a role in any jurisdiction yet.")
    ).toBeTruthy();
    expect(screen.queryByRole("rowheader")).toBeNull();
  });
});

describe("Your access page: asking for access depends on access.request", () => {
  it("shows Ask for access to a judge, a legal text manager and an administrator", async () => {
    for (const who of [
      ME.judge,
      ME.legalTextManager,
      ME.jurisdictionAdministrator,
    ]) {
      persona = who;
      const { unmount } = render(<AccountPage />);
      expect(
        await screen.findByRole("heading", { name: "Ask for access" })
      ).toBeTruthy();
      unmount();
    }
  });

  it("hides the request form and Check again from a system administrator, who cannot ask", async () => {
    persona = ME.sysadminOnly;
    render(<AccountPage />);
    await screen.findByRole("table");

    expect(
      screen.queryByRole("heading", { name: "Ask for access" })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(api.fetchPublicJurisdictions).not.toHaveBeenCalled();
  });
});

describe("Your access page: earlier requests", () => {
  it("shows each with its status as a badge and the administrator's reason", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([
      earlier(),
      earlier({
        id: "r-2",
        status: "approved",
        jurisdiction: IAC_REF,
        reason: null,
      }),
      earlier({
        id: "r-3",
        status: "withdrawn",
        decided_at: null,
        reason: null,
        roles: ["LegalTextManager"],
      }),
    ]);
    render(<AccountPage />);
    const region = await screen.findByRole("region", {
      name: "Earlier requests",
    });

    const items = within(region).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("Not approved")).toBeTruthy();
    expect(
      within(items[0]).getByText("Not a member of this tribunal.")
    ).toBeTruthy();
    expect(within(items[1]).getByText("Approved")).toBeTruthy();
    expect(within(items[2]).getByText("Withdrawn")).toBeTruthy();
    expect(within(items[2]).getByText(/Legal text manager/)).toBeTruthy();
    // Never "Rejected": the live word is "Not approved".
    expect(screen.queryByText("Rejected")).toBeNull();
  });

  it("is absent when there is nothing to show", async () => {
    render(<AccountPage />);
    await screen.findByRole("button", { name: "Send request" });
    expect(
      screen.queryByRole("heading", { name: "Earlier requests" })
    ).toBeNull();
  });
});

describe("Your access page: Check again", () => {
  it("refreshes the roles table in place when a role has arrived, with no message", async () => {
    const approved: MeResponse = {
      ...ME.manyJurisdictions,
      assignments: [
        ...ME.manyJurisdictions.assignments,
        { jurisdiction: { code: "UT", name: "Upper Tribunal" }, role: "Judge" },
      ],
    };
    checkAgain.mockImplementation(async () => {
      persona = approved;
      return approved;
    });
    const user = userEvent.setup();
    const { rerender } = render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );
    // The access provider adopts the new `me` and its consumers draw again.
    rerender(<AccountPage />);

    await waitFor(() =>
      expect(
        screen.getByRole("rowheader", { name: "Upper Tribunal" })
      ).toBeTruthy()
    );
    expect(screen.getByRole("status").textContent).toBe("");
    expect(toastStore.getSnapshot()).toHaveLength(0);
  });

  it("says Nothing has changed yet. in the page, in a live region that was already there", async () => {
    const user = userEvent.setup();
    render(<AccountPage />);
    const button = await screen.findByRole("button", { name: "Check again" });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");

    await user.click(button);

    await waitFor(() =>
      expect(status.textContent).toBe("Nothing has changed yet.")
    );
    // The same element, so a screen reader announces the change.
    expect(screen.getByRole("status")).toBe(status);
  });

  it("clears the message when checking again starts", async () => {
    let finish: (value: unknown) => void = () => undefined;
    const user = userEvent.setup();
    render(<AccountPage />);
    const button = await screen.findByRole("button", { name: "Check again" });
    await user.click(button);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Nothing has changed yet."
      )
    );
    checkAgain.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    await user.click(screen.getByRole("button", { name: "Check again" }));

    expect(screen.getByRole("status").textContent).toBe("");
    finish(persona);
  });

  it("toasts the error, which stays, if the check fails, and reads the requests again", async () => {
    checkAgain.mockResolvedValue(null);
    const user = userEvent.setup();
    render(<AccountPage />);
    await screen.findByRole("button", { name: "Check again" });
    const asked = api.fetchMyAccessRequests.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Check again" }));

    await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
    const [shown] = toastStore.getSnapshot();
    expect(shown?.kind).toBe("error");
    expect(shown?.message).toBe("Could not check just now. Try again.");
    // D24: it stays until it is dismissed, and its words are on the page too, as an alert.
    expect(shown?.duration).toBe(Number.POSITIVE_INFINITY);
    expectAlsoOnPage(screen, "Could not check just now. Try again.");
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not check just now. Try again."
    );
    expect(screen.getByRole("status").textContent).toBe("");
    await waitFor(() =>
      expect(api.fetchMyAccessRequests.mock.calls.length).toBeGreaterThan(asked)
    );
  });

  it("takes the failure line away when the next check starts", async () => {
    checkAgain.mockResolvedValueOnce(null);
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );
    await screen.findByRole("alert");

    await user.click(screen.getByRole("button", { name: "Check again" }));

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
