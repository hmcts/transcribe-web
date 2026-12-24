import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { toastStore } from "@/lib/toast";
import { ET_REF, IAC_REF, ME, SSCS_REF } from "../access-helpers";

// DIAAT-406: a user who already holds roles asks for access to another jurisdiction,
// or another role in one of theirs, with the same request as a user with none.

let persona: MeResponse = ME.manyJurisdictions;
/** The messages of the success toasts shown (the form's "Request sent" goes through lib/toast). */
const sentToasts = () =>
  toastStore
    .getSnapshot()
    .filter((shown) => shown.kind === "success")
    .map((shown) => shown.message);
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

import AccountPage from "@/app/account/page";
import { AccessApiError } from "@/lib/access/api";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";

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
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.scrollIntoView ??= () => undefined;

async function choose(jurisdiction: string) {
  const user = userEvent.setup();
  const { rerender } = render(<AccountPage />);
  await user.click(
    await screen.findByRole("combobox", { name: "Jurisdiction" })
  );
  await user.click(await screen.findByRole("option", { name: jurisdiction }));
  return { user, rerender };
}

/** The kit's error summary (`data-slot`), or null while there is none. */
function summaryBox(required?: true): HTMLElement;
function summaryBox(required: false): HTMLElement | null;
function summaryBox(required = true) {
  const box = document.querySelector<HTMLElement>(
    '[data-slot="error-summary"]'
  );
  if (required && !box) throw new Error("No error summary on the page");
  return box;
}

const checkbox = (name: RegExp) =>
  screen.getByRole("checkbox", { name }) as HTMLButtonElement;

describe("asking for more access while holding roles (DIAAT-406)", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    persona = ME.manyJurisdictions;
    for (const fn of Object.values(api)) fn.mockReset();
    api.fetchPublicJurisdictions.mockResolvedValue([
      ET_REF,
      IAC_REF,
      SSCS_REF,
      { code: "UT", name: "Upper Tribunal" },
    ]);
    api.fetchMyAccessRequests.mockResolvedValue([]);
    toastStore.reset();
    checkAgain.mockReset();
    checkAgain.mockImplementation(async () => persona);
  });

  it("asks for roles in a jurisdiction the user is not in yet", async () => {
    api.createAccessRequest.mockResolvedValue({
      id: "r-1",
      jurisdiction: { code: "UT", name: "Upper Tribunal" },
      roles: ["Judge", "LegalTextManager"],
      status: "pending",
      created_at: "2026-11-12T10:00:00Z",
      decided_at: null,
      reason: null,
    });
    const { user } = await choose("Upper Tribunal");
    await user.click(checkbox(/^Judge/));
    await user.click(checkbox(/^Legal text manager/));
    await user.click(screen.getByRole("button", { name: "Send request" }));

    await waitFor(() =>
      expect(api.createAccessRequest).toHaveBeenCalledWith({
        jurisdiction: "UT",
        roles: ["Judge", "LegalTextManager"],
      })
    );
  });

  it("does not offer a role the user already holds in that jurisdiction", async () => {
    const { user } = await choose("Immigration and Asylum Chamber");

    expect(checkbox(/^Judge \(you have this role there\)/).disabled).toBe(true);
    expect(checkbox(/^Legal text manager/).disabled).toBe(false);
    // Send request is not disabled: with nothing chosen it says what is missing.
    const send = screen.getByRole("button", {
      name: "Send request",
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    await user.click(send);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(
      screen.getAllByText("Choose at least one role").length
    ).toBeGreaterThan(0);
    expect(api.createAccessRequest).not.toHaveBeenCalled();

    await user.click(checkbox(/^Legal text manager/));
    await user.click(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() =>
      expect(api.createAccessRequest).toHaveBeenCalledWith({
        jurisdiction: "IAC",
        roles: ["LegalTextManager"],
      })
    );
  });

  it("has nothing left to ask for where the user holds both roles", async () => {
    const { user } = await choose("Employment Tribunal");

    expect(checkbox(/^Judge/).disabled).toBe(true);
    expect(checkbox(/^Legal text manager/).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(
      screen.getAllByText("Choose at least one role").length
    ).toBeGreaterThan(0);
    expect(api.createAccessRequest).not.toHaveBeenCalled();
  });

  it("says plainly that a role is already held, if the API answers 409 already_assigned", async () => {
    api.createAccessRequest.mockRejectedValue(
      new AccessApiError("Already assigned", 409, "already_assigned")
    );
    const { user } = await choose("Upper Tribunal");
    await user.click(checkbox(/^Judge/));
    await user.click(screen.getByRole("button", { name: "Send request" }));

    expect((await screen.findByRole("alert")).textContent).toContain(
      "You already have that role in that jurisdiction"
    );
  });

  it("lists the user's pending requests, which they can withdraw", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([
      {
        id: "r-2",
        jurisdiction: { code: "UT", name: "Upper Tribunal" },
        roles: ["Judge"],
        status: "pending",
        created_at: "2026-11-12T10:00:00Z",
        decided_at: null,
        reason: null,
      },
    ]);
    render(<AccountPage />);

    expect(
      await screen.findByRole("heading", { name: "Waiting for a decision" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Withdraw request for Judge in Upper Tribunal",
      })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("checks again for an approval: the roles and requests are read anew, without a reload", async () => {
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
    const { user, rerender } = await choose("Upper Tribunal");
    expect(checkbox(/^Judge/).disabled).toBe(false);
    const asked = api.fetchMyAccessRequests.mock.calls.length;

    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(checkAgain).toHaveBeenCalledTimes(1);
    // The access provider adopts the new `me` and renders its consumers again.
    rerender(<AccountPage />);

    await waitFor(() => expect(checkbox(/^Judge/).disabled).toBe(true));
    expect(api.fetchMyAccessRequests.mock.calls.length).toBeGreaterThan(asked);
  });

  it("says so when checking again fails", async () => {
    checkAgain.mockResolvedValue(null);
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );
    // This page's caller is the live Your access, which now uses lib/toast; the form says it on
    // the page too (D24).
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Could not check just now. Try again."
      )
    );
    expect(toastStore.getSnapshot()[0]?.message).toBe(
      "Could not check just now. Try again."
    );
  });

  it("stops a context switch over a filled-in form until it is sent or cleared", async () => {
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    const { user } = await choose("Upper Tribunal");
    await user.click(checkbox(/^Judge/));

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(checkbox(/^Judge/).getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops a context switch while a request is being sent", async () => {
    let finish: (value: unknown) => void = () => undefined;
    api.createAccessRequest.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const { user } = await choose("Upper Tribunal");
    await user.click(checkbox(/^Judge/));
    await user.click(screen.getByRole("button", { name: "Send request" }));

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finish({
      id: "r-3",
      jurisdiction: { code: "UT", name: "Upper Tribunal" },
      roles: ["Judge"],
      status: "pending",
      created_at: "2026-11-12T10:00:00Z",
      decided_at: null,
      reason: null,
    });
    await waitFor(() => expect(sentToasts()).toEqual(["Request sent"]));
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("stops a context switch while a request is being withdrawn", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([
      {
        id: "r-4",
        jurisdiction: { code: "UT", name: "Upper Tribunal" },
        roles: ["Judge"],
        status: "pending",
        created_at: "2026-11-12T10:00:00Z",
        decided_at: null,
        reason: null,
      },
    ]);
    let finish: (value: unknown) => void = () => undefined;
    api.withdrawAccessRequest.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Withdraw request for Judge in Upper Tribunal",
      })
    );

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    // Not `disabled` (that would drop the focus), but a second press does nothing.
    expect(
      screen
        .getByRole("button", {
          name: "Withdraw request for Judge in Upper Tribunal",
        })
        .getAttribute("aria-disabled")
    ).toBe("true");
    finish({});
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("stops a context switch while checking again", async () => {
    let finish: (value: unknown) => void = () => undefined;
    checkAgain.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finish(persona);
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });
});

const UT = { code: "UT", name: "Upper Tribunal" };
const request = (
  id: string,
  over: Partial<import("@/lib/access/types").AccessRequest> = {}
): import("@/lib/access/types").AccessRequest => ({
  id,
  jurisdiction: UT,
  roles: ["Judge"],
  status: "pending",
  created_at: "2026-11-12T10:00:00Z",
  decided_at: null,
  reason: null,
  ...over,
});

describe("asking for access: validation on submit, errors as a summary and inline (AC-X7)", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    persona = ME.manyJurisdictions;
    for (const fn of Object.values(api)) fn.mockReset();
    api.fetchPublicJurisdictions.mockResolvedValue([ET_REF, IAC_REF, UT]);
    api.fetchMyAccessRequests.mockResolvedValue([]);
    checkAgain.mockReset();
    checkAgain.mockImplementation(async () => persona);
    toastStore.reset();
    document.title = "Your access – BenchNotes";
  });

  it("keeps Send request enabled and names what is missing: a summary that takes focus, inline text and aria-invalid", async () => {
    const user = userEvent.setup();
    render(<AccountPage />);
    const send = await screen.findByRole("button", { name: "Send request" });
    expect((send as HTMLButtonElement).disabled).toBe(false);

    await user.click(send);

    const summary = summaryBox();
    expect(summary.getAttribute("role")).toBe("alert");
    expect(
      within(summary).getByRole("heading", { name: "There's a problem" })
    ).toBeTruthy();
    expect(
      within(summary)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual([
      "Choose the jurisdiction you work in",
      "Choose at least one role",
    ]);
    // Inline, under the label, with a hidden "Error:" and not by colour alone.
    const select = screen.getByRole("combobox", { name: "Jurisdiction" });
    const selectError = document.getElementById(
      select.getAttribute("aria-describedby") ?? "missing"
    );
    expect(selectError?.textContent).toBe(
      "Error: Choose the jurisdiction you work in"
    );
    expect(select.getAttribute("aria-invalid")).toBe("true");
    const roles = screen.getByRole("group", { name: "What you need" });
    expect(
      document.getElementById(
        roles.getAttribute("aria-describedby")?.split(" ")[0] ?? "missing"
      )?.textContent
    ).toBe("Error: Choose at least one role");
    expect(checkbox(/^Judge/).getAttribute("aria-invalid")).toBe("true");
    // The summary takes focus (AC-X7); its links go to the controls.
    expect(document.activeElement).toBe(summary);
    expect(summary.getAttribute("tabindex")).toBe("-1");
    expect(api.createAccessRequest).not.toHaveBeenCalled();
  });

  it("takes focus again on a second Send request that is still wrong", async () => {
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Send request" })
    );
    const summary = summaryBox();
    await user.click(
      within(summary).getByRole("link", { name: "Choose at least one role" })
    );
    expect(document.activeElement).toBe(checkbox(/^Judge/));

    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(document.activeElement).toBe(summaryBox());
  });

  it("prefixes the page title with Error: while a problem shows, and puts it back when it is fixed", async () => {
    const { user } = await choose("Upper Tribunal");
    await user.click(screen.getByRole("button", { name: "Send request" }));
    expect(document.title).toBe("Error: Your access – BenchNotes");

    await user.click(checkbox(/^Judge/));
    expect(summaryBox(false)).toBeNull();
    expect(document.title).toBe("Your access – BenchNotes");
  });

  it("asks only for the role when the jurisdiction is chosen, and puts focus on the first role", async () => {
    const { user } = await choose("Upper Tribunal");
    await user.click(screen.getByRole("button", { name: "Send request" }));

    const summary = summaryBox();
    expect(within(summary).getAllByRole("link")).toHaveLength(1);
    expect(
      screen.queryByText("Choose the jurisdiction you work in")
    ).toBeNull();
    expect(document.activeElement).toBe(summary);
    await user.click(within(summary).getByRole("link"));
    expect(document.activeElement).toBe(checkbox(/^Judge/));
  });

  it("moves focus to the control when a summary link is used", async () => {
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Send request" })
    );
    const summary = summaryBox();

    await user.click(
      within(summary).getByRole("link", { name: "Choose at least one role" })
    );
    expect(document.activeElement).toBe(checkbox(/^Judge/));
    await user.click(
      within(summary).getByRole("link", {
        name: "Choose the jurisdiction you work in",
      })
    );
    expect(document.activeElement).toBe(
      screen.getByRole("combobox", { name: "Jurisdiction" })
    );
  });

  it("has the live region in the page before it says anything", async () => {
    render(<AccountPage />);
    await screen.findByRole("button", { name: "Send request" });
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("clears the form, reads the requests again, toasts, and lands on Waiting for a decision", async () => {
    api.createAccessRequest.mockResolvedValue(request("r-9"));
    const { user } = await choose("Upper Tribunal");
    await user.click(checkbox(/^Judge/));
    api.fetchMyAccessRequests.mockResolvedValue([request("r-9")]);
    await user.click(screen.getByRole("button", { name: "Send request" }));

    const heading = await screen.findByRole("heading", {
      name: "Waiting for a decision",
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading.getAttribute("tabindex")).toBe("-1");
    expect(sentToasts()).toEqual(["Request sent"]);
    // The toast's words are also on the page: the request is listed.
    expect(screen.getByText(/Asked on 12 November 2026\./)).toBeTruthy();
    expect(checkbox(/^Judge/).getAttribute("aria-checked")).toBe("false");
  });

  it("ignores a second press of Send request while one is being sent, without disabling it", async () => {
    let finish: (value: unknown) => void = () => undefined;
    api.createAccessRequest.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const { user } = await choose("Upper Tribunal");
    await user.click(checkbox(/^Judge/));
    const send = screen.getByRole("button", { name: "Send request" });
    await user.click(send);
    const sending = screen.getByRole("button", { name: "Sending..." });
    expect(sending.getAttribute("aria-busy")).toBe("true");
    expect((sending as HTMLButtonElement).disabled).toBe(false);
    await user.click(sending);
    expect(api.createAccessRequest).toHaveBeenCalledTimes(1);
    finish(request("r-1"));
    await waitFor(() => expect(sentToasts()).toHaveLength(1));
  });
});

describe("waiting for a decision and earlier requests", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    persona = ME.manyJurisdictions;
    for (const fn of Object.values(api)) fn.mockReset();
    api.fetchPublicJurisdictions.mockResolvedValue([ET_REF, IAC_REF, UT]);
    checkAgain.mockReset();
    toastStore.reset();
    checkAgain.mockImplementation(async () => persona);
  });

  const withdrawButton = (roles: string, name: string) =>
    screen.getByRole("button", {
      name: `Withdraw request for ${roles} in ${name}`,
    });

  it("names the request on each Withdraw button, starting with its visible text", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([
      request("r-1", { roles: ["Judge", "LegalTextManager"] }),
    ]);
    render(<AccountPage />);
    const button = await screen.findByRole("button", {
      name: "Withdraw request for Judge and Legal text manager in Upper Tribunal",
    });
    expect(button.textContent?.startsWith("Withdraw")).toBe(true);
  });

  it("moves focus to the next row's Withdraw after a withdrawal", async () => {
    const rows = [
      request("r-1"),
      request("r-2", { jurisdiction: IAC_REF, roles: ["LegalTextManager"] }),
    ];
    api.fetchMyAccessRequests.mockResolvedValue(rows);
    api.withdrawAccessRequest.mockResolvedValue({});
    const user = userEvent.setup();
    render(<AccountPage />);
    const first = await screen.findByRole("button", {
      name: "Withdraw request for Judge in Upper Tribunal",
    });
    // What the reload after the withdrawal reads.
    api.fetchMyAccessRequests.mockResolvedValue([
      { ...rows[0], status: "withdrawn" },
      rows[1],
    ]);
    await user.click(first);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        withdrawButton("Legal text manager", "Immigration and Asylum Chamber")
      )
    );
    expect(api.withdrawAccessRequest).toHaveBeenCalledWith("r-1");
  });

  it("moves focus to the Waiting heading when the last row of several is withdrawn, then to Ask for access when none is left", async () => {
    const rows = [
      request("r-1"),
      request("r-2", { jurisdiction: IAC_REF, roles: ["LegalTextManager"] }),
    ];
    api.fetchMyAccessRequests.mockResolvedValue(rows);
    api.withdrawAccessRequest.mockResolvedValue({});
    const user = userEvent.setup();
    render(<AccountPage />);
    const last = await screen.findByRole("button", {
      name: "Withdraw request for Legal text manager in Immigration and Asylum Chamber",
    });
    api.fetchMyAccessRequests.mockResolvedValue([
      rows[0],
      { ...rows[1], status: "withdrawn" },
    ]);
    await user.click(last);
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Waiting for a decision" })
      )
    );

    api.fetchMyAccessRequests.mockResolvedValue([
      { ...rows[0], status: "withdrawn" },
      { ...rows[1], status: "withdrawn" },
    ]);
    await user.click(
      screen.getByRole("button", {
        name: "Withdraw request for Judge in Upper Tribunal",
      })
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Ask for access" })
      )
    );
    // The row moved to Earlier requests as Withdrawn: success is on the page, so there is no toast.
    expect(
      screen.queryByRole("heading", { name: "Waiting for a decision" })
    ).toBeNull();
    expect(
      within(
        screen.getByRole("region", { name: "Earlier requests" })
      ).getAllByText("Withdrawn")
    ).toHaveLength(2);
  });

  it("when a withdraw fails, shows an error toast that stays and says the same on the page (D24), and the row is still there", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([request("r-1")]);
    api.withdrawAccessRequest.mockRejectedValue(
      new AccessApiError("That request has already been decided.", 409)
    );
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", {
        name: "Withdraw request for Judge in Upper Tribunal",
      })
    );

    await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
    const [shown] = toastStore.getSnapshot();
    expect(shown?.kind).toBe("error");
    expect(shown?.duration).toBe(Number.POSITIVE_INFINITY);
    expect(shown?.message).toBe("That request has already been decided.");
    const alert = within(
      screen.getByRole("region", { name: "Waiting for a decision" })
    ).getByRole("alert");
    expect(alert.textContent).toBe("That request has already been decided.");
    expect(
      screen.getByRole("button", {
        name: "Withdraw request for Judge in Upper Tribunal",
      })
    ).toBeTruthy();
  });

  it("says why a request was not approved, with a status badge that has words and a border", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([
      request("r-3", {
        status: "rejected",
        decided_at: "2026-11-14T09:00:00Z",
        reason: "Not a member of this tribunal.",
      }),
      request("r-4", {
        status: "approved",
        decided_at: "2026-11-15T09:00:00Z",
      }),
    ]);
    render(<AccountPage />);
    const earlier = await screen.findByRole("region", {
      name: "Earlier requests",
    });

    const notApproved = within(earlier).getByText("Not approved");
    expect(notApproved.className).toContain("border");
    expect(within(earlier).getByText("Approved").className).toContain("border");
    expect(
      within(earlier).getByText("Not a member of this tribunal.").tagName
    ).toBe("BLOCKQUOTE");
    expect(
      within(earlier).getByText("Decided on 14 November 2026.")
    ).toBeTruthy();
  });

  it("keeps Check again enabled and marks it busy while it runs, ignoring a second press", async () => {
    api.fetchMyAccessRequests.mockResolvedValue([]);
    let finish: (value: unknown) => void = () => undefined;
    checkAgain.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const user = userEvent.setup();
    render(<AccountPage />);
    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );

    const busy = screen.getByRole("button", { name: "Checking..." });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    expect((busy as HTMLButtonElement).disabled).toBe(false);
    await user.click(busy);
    expect(checkAgain).toHaveBeenCalledTimes(1);
    finish(persona);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy()
    );
  });
});
