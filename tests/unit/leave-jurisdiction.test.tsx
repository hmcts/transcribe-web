import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";
import { expectAlsoOnPage } from "./toast-content-on-page";

// Leave a jurisdiction on Your access (content-9): a danger zone of its own, a confirm that
// names the jurisdiction, and the live leave action behind it (saves the tab's work, calls the
// API, reloads on the home page).

const api = vi.hoisted(() => ({
  fetchMe: vi.fn(),
  postContext: vi.fn(),
  postLeaveJurisdiction: vi.fn(),
  postRefreshSession: vi.fn(),
  fetchPublicJurisdictions: vi.fn(),
  fetchMyAccessRequests: vi.fn(),
  createAccessRequest: vi.fn(),
  withdrawAccessRequest: vi.fn(),
}));
vi.mock("@/lib/access/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/api")>()),
  ...api,
}));

import { YourAccess } from "@/components/access/your-access";
import { AccessApiError } from "@/lib/access/api";
import { stayInJurisdiction } from "@/lib/jurisdiction-switch";
import { toastStore } from "@/lib/toast";
import { AccessProvider } from "@/providers/access";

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

const assign = vi.fn();

async function showPage(me: MeResponse = ME.manyJurisdictions) {
  api.fetchMe.mockResolvedValue(me);
  render(
    <AccessProvider>
      <YourAccess />
    </AccessProvider>
  );
  return screen.findByRole("button", { name: "Leave a jurisdiction…" });
}

// The Ask for access form has a Jurisdiction field too: this is the one in the dialog.
const dialogSelect = () =>
  within(screen.getByRole("alertdialog")).getByLabelText(
    "Jurisdiction"
  ) as HTMLSelectElement;

const choose = (name: string) => userEvent.selectOptions(dialogSelect(), name);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
  window.sessionStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  toastStore.reset();
  assign.mockReset();
  api.fetchPublicJurisdictions.mockResolvedValue([]);
  api.fetchMyAccessRequests.mockResolvedValue([]);
  vi.stubGlobal("location", {
    ...window.location,
    assign,
    pathname: "/account",
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  stayInJurisdiction();
});

describe("the danger zone", () => {
  it("is its own section with a heading, the warning and one button", async () => {
    const button = await showPage();
    const section = screen.getByRole("region", {
      name: "Leave a jurisdiction",
    });

    expect(section.tagName).toBe("SECTION");
    expect(
      screen.getByRole("heading", { level: 2, name: "Leave a jurisdiction" })
    ).toBeTruthy();
    expect(section.textContent).toContain(
      "You'll lose every role you have there straight away."
    );
    expect(section.contains(button)).toBe(true);
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("is the last section on the page, after Ask for access and the requests", async () => {
    await showPage();
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);

    expect(headings.at(-1)).toBe("Leave a jurisdiction");
    expect(headings).toContain("Ask for access");
  });

  it("is never in the same section as Ask for access, Check again or Sign out", async () => {
    await showPage();
    const section = screen.getByRole("region", {
      name: "Leave a jurisdiction",
    });

    expect(section.querySelectorAll("button")).toHaveLength(1);
    expect(
      within(section).queryByRole("button", { name: "Check again" })
    ).toBeNull();
    expect(
      within(section).queryByRole("button", { name: "Send request" })
    ).toBeNull();
    expect(within(section).queryByText(/sign out/i)).toBeNull();
    expect(section.querySelector("a")).toBeNull();
  });

  it("is disabled when the user holds no jurisdiction", async () => {
    // Only a global role: nothing to leave.
    const button = await showPage(ME.sysadminOnly);
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the named confirm", () => {
  it("opens an alert dialog with nothing chosen, and names the jurisdiction once one is", async () => {
    const button = await showPage();
    await userEvent.click(button);

    const dialog = await screen.findByRole("alertdialog", {
      name: "Leave a jurisdiction",
    });
    const select = dialogSelect();
    expect(select.value).toBe("");
    expect(dialog.textContent).toContain(
      "Choose the jurisdiction you want to leave"
    );
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();

    await choose("Immigration and Asylum Chamber");

    expect(dialog.textContent).toContain(
      "You will lose every role you hold in Immigration and Asylum Chamber. An administrator would have to add you again, or you would have to ask for access."
    );
    expect(
      screen.getByRole("button", {
        name: "Leave Immigration and Asylum Chamber",
      })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("offers the jurisdictions held, not the Service-wide row", async () => {
    await userEvent.click(await showPage());
    const select = dialogSelect();

    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Choose a jurisdiction",
      "Immigration and Asylum Chamber",
      "Employment Tribunal",
      "Social Security and Child Support",
    ]);
  });

  it("refuses to leave with nothing chosen: an inline error, aria-invalid, focus on the select, no call", async () => {
    await userEvent.click(await showPage());
    const leave = screen.getByRole("button", { name: "Leave" });
    expect((leave as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(leave);

    const select = dialogSelect();
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(select);
    const error = document.getElementById(
      select.getAttribute("aria-describedby") ?? "missing"
    );
    expect(error?.textContent).toContain("Error: Choose a jurisdiction");
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(api.postLeaveJurisdiction).not.toHaveBeenCalled();

    await choose("Employment Tribunal");
    expect(select.getAttribute("aria-invalid")).toBeNull();
  });

  it("a stray Enter on the closed-choice select does not leave", async () => {
    await userEvent.click(await showPage());
    dialogSelect().focus();
    await userEvent.keyboard("{Enter}");

    expect(api.postLeaveJurisdiction).not.toHaveBeenCalled();
  });
});

describe("leaving", () => {
  it("asks first, then leaves with the server and reloads on the home page", async () => {
    api.postLeaveJurisdiction.mockResolvedValue(ME.judge);
    await userEvent.click(await showPage());
    await choose("Immigration and Asylum Chamber");
    expect(api.postLeaveJurisdiction).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", {
        name: "Leave Immigration and Asylum Chamber",
      })
    );

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
    expect(api.postLeaveJurisdiction).toHaveBeenCalledWith("IAC");
    expect(api.postLeaveJurisdiction).toHaveBeenCalledTimes(1);
  });

  it("keeps the dialog open, saying it is leaving and ignoring both buttons, from the press until the tab has reloaded", async () => {
    api.postLeaveJurisdiction.mockResolvedValue(ME.judge);
    await userEvent.click(await showPage());
    await choose("Immigration and Asylum Chamber");
    await userEvent.click(
      screen.getByRole("button", {
        name: "Leave Immigration and Asylum Chamber",
      })
    );
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));

    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByRole("status").textContent).toBe("Leaving...");
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Cancel",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (
        within(dialog).getByRole("button", {
          name: "Leave Immigration and Asylum Chamber",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    // Escape does not hide it either.
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeNull();
    expect(api.postLeaveJurisdiction).toHaveBeenCalledTimes(1);
  });

  it("ignores a second press while it is leaving", async () => {
    let finish: (me: MeResponse) => void = () => undefined;
    api.postLeaveJurisdiction.mockReturnValue(
      new Promise<MeResponse>((resolve) => {
        finish = resolve;
      })
    );
    await userEvent.click(await showPage());
    await choose("Employment Tribunal");
    const leave = screen.getByRole("button", {
      name: "Leave Employment Tribunal",
    });
    await userEvent.click(leave);
    await userEvent.click(leave);

    const leaving = await screen.findByText("Leaving...");
    expect(leaving.getAttribute("role")).toBe("status");
    // Nothing around the status is busy: aria-busy on an ancestor holds its words back.
    expect(leaving.closest("[aria-busy]")).toBeNull();
    expect(api.postLeaveJurisdiction).toHaveBeenCalledTimes(1);
    await act(async () => finish(ME.judge));
  });

  it("has its status on the page, empty, before anything is said into it", async () => {
    await userEvent.click(await showPage());
    const status = within(screen.getByRole("alertdialog")).getByRole("status");
    expect(status.textContent).toBe("");
  });

  it("does nothing when the user cancels, and gives focus back to the button", async () => {
    const button = await showPage();
    await userEvent.click(button);
    await choose("Immigration and Asylum Chamber");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.postLeaveJurisdiction).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
  });

  it("Escape closes the dialog and returns focus to the button, forgetting the choice", async () => {
    const button = await showPage();
    await userEvent.click(button);
    await choose("Employment Tribunal");
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(document.activeElement).toBe(button);
    expect(api.postLeaveJurisdiction).not.toHaveBeenCalled();

    await userEvent.click(button);
    expect(dialogSelect().value).toBe("");
  });

  it("on a refusal shows the API's message in an error toast that does not time out, and stays on the page", async () => {
    api.postLeaveJurisdiction.mockRejectedValue(
      new AccessApiError("You cannot leave your last administrator role.", 403)
    );
    const button = await showPage();
    await userEvent.click(button);
    await choose("Employment Tribunal");
    await userEvent.click(
      screen.getByRole("button", { name: "Leave Employment Tribunal" })
    );

    await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
    const [shown] = toastStore.getSnapshot();
    expect(shown?.kind).toBe("error");
    expect(shown?.message).toBe(
      "You cannot leave your last administrator role."
    );
    expect(shown?.duration).toBe(Number.POSITIVE_INFINITY);
    // D24: the dialog has closed, so the words are on the page too, as an alert.
    expectAlsoOnPage(screen, "You cannot leave your last administrator role.");
    expect(
      within(
        screen.getByRole("region", { name: "Leave a jurisdiction" })
      ).getByRole("alert").textContent
    ).toBe("You cannot leave your last administrator role.");
    expect(assign).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(document.activeElement).toBe(button);
  });
});
