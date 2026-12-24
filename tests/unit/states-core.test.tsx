import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// DIAAT-565a (shell-18-states-core): the system states, one by one: role, heading, action and
// tab title. How each is reached (the providers and guards) is tested beside them.

let mockPersona: MeResponse = ME.judge;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));
const api = vi.hoisted(() => ({
  fetchPublicJurisdictions: vi.fn(),
  fetchMyAccessRequests: vi.fn(),
}));
vi.mock("@/lib/access/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/api")>()),
  ...api,
}));

import {
  AccountDeactivated,
  CouldNotLoad,
  LoadingState,
  NoAccessYet,
  NotAvailableInJurisdiction,
  NotAvailableInRole,
  SigningIn,
} from "@/components/states";
import { toastStore } from "@/lib/toast";
import { expectAlsoOnPage } from "./toast-content-on-page";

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

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  api.fetchPublicJurisdictions.mockResolvedValue([]);
  api.fetchMyAccessRequests.mockResolvedValue([]);
  mockPersona = ME.judge;
  document.title = "";
  toastStore.reset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const h1s = () => screen.queryAllByRole("heading", { level: 1 });

describe("Loading", () => {
  it("is skeleton lines and a polite status, with no heading", () => {
    const { container } = render(<LoadingState />);

    expect(h1s()).toHaveLength(0);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Loading BenchNotes…");
    expect(
      container.querySelectorAll('[data-slot="skeleton"][aria-hidden="true"]')
        .length
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    // The lines are busy; the status is not inside anything busy, or it would not be announced.
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(status.closest("[aria-busy]")).toBeNull();
    expect(document.title).toBe("Loading – BenchNotes");
  });

  it("is on the page empty and says its words after mount, so they are announced", () => {
    // First paint (the server, hydration): the live region exists with nothing in it.
    const first = renderToString(<LoadingState />);
    expect(first).toMatch(/<p role="status"[^>]*><\/p>/);
    expect(first).not.toContain("Loading BenchNotes");
    render(<LoadingState />);
    expect(screen.getByRole("status").textContent).toBe("Loading BenchNotes…");
  });

  it("says what a list page is loading when it names it", () => {
    render(<LoadingState label="Loading your hearings…" />);
    expect(screen.getByRole("status").textContent).toBe(
      "Loading your hearings…"
    );
  });
});

describe("Could not load", () => {
  it("is an alert with one heading, one primary action, and Try again retries", async () => {
    const onRetry = vi.fn();
    render(<CouldNotLoad onRetry={onRetry} />);

    expect(h1s()).toHaveLength(1);
    expect(h1s()[0].textContent).toBe("BenchNotes couldn’t load");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "This is usually a short problem with the connection."
    );
    // The action is not inside the live region (it would be read twice).
    expect(alert.querySelector("button")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(document.title).toBe("Couldn’t load – BenchNotes");
  });

  it("says nothing about saved work unless the caller says so (D39)", () => {
    const { unmount } = render(<CouldNotLoad onRetry={() => undefined} />);
    expect(document.body.textContent).not.toMatch(/saved/i);
    unmount();

    render(<CouldNotLoad onRetry={() => undefined} workSaved />);
    expect(screen.getByRole("alert").textContent).toContain(
      "Your work is saved."
    );
  });
});

describe("Signing in", () => {
  it("deployed is a status line with no heading and no action", () => {
    render(<SigningIn />);

    expect(screen.getByRole("status").textContent).toBe("Signing you in…");
    expect(h1s()).toHaveLength(0);
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.title).toBe("Signing in – BenchNotes");
  });

  it("locally says the browser is not signed in, as an alert with Try again", async () => {
    const onRetry = vi.fn();
    render(<SigningIn local onRetry={onRetry} />);

    expect(h1s()[0].textContent).toBe("You’re not signed in");
    expect(screen.getByRole("alert").textContent).toContain(
      "The API did not accept this browser. Check that it is running."
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(document.title).toBe("Not signed in – BenchNotes");
  });
});

describe("No access yet", () => {
  it("has one heading, the ask, the live request form and no promise of an email", async () => {
    render(<NoAccessYet me={ME.noAccess} checkAgain={async () => null} />);

    expect(h1s()).toHaveLength(1);
    expect(h1s()[0].textContent).toBe(
      "You don’t have access to BenchNotes yet"
    );
    expect(
      screen.getByText(
        "Ask for a role in the jurisdiction you work in. An administrator of that jurisdiction will decide."
      )
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/email you/i);
    // The request form of today (content-8 refactors it).
    expect(
      await screen.findByRole("button", { name: /send request/i })
    ).toBeTruthy();
    expect(document.title).toBe("You don’t have access yet – BenchNotes");
  });

  it("when Check again fails, shows an error toast that stays, and says the same on the page (D24)", async () => {
    const user = userEvent.setup();
    render(<NoAccessYet me={ME.noAccess} checkAgain={async () => null} />);

    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );

    await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
    const [shown] = toastStore.getSnapshot();
    expect(shown?.kind).toBe("error");
    expect(shown?.message).toBe("Could not check just now. Try again.");
    expect(shown?.duration).toBe(Number.POSITIVE_INFINITY);
    expectAlsoOnPage(screen, "Could not check just now. Try again.");
    expect(screen.getByRole("alert").textContent).toBe(
      "Could not check just now. Try again."
    );
  });

  it("when nothing has changed, says so in a toast and on the page (D24)", async () => {
    const user = userEvent.setup();
    render(
      <NoAccessYet me={ME.noAccess} checkAgain={async () => ME.noAccess} />
    );

    await user.click(
      await screen.findByRole("button", { name: "Check again" })
    );

    await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
    expect(toastStore.getSnapshot()[0]?.message).toBe(
      "Nothing has changed yet."
    );
    expectAlsoOnPage(screen, "Nothing has changed yet.");
  });
});

describe("Account deactivated", () => {
  it("says so, does not claim the roles are kept, and links the support contact", () => {
    render(<AccountDeactivated />);

    expect(h1s()).toHaveLength(1);
    expect(h1s()[0].textContent).toBe("Your account has been deactivated");
    expect(
      screen.getByText(
        "You can’t use BenchNotes until an administrator reactivates it."
      )
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/roles are kept/i);
    const link = screen.getByRole("link", {
      name: /Contact the BenchNotes team/,
    });
    expect(link.getAttribute("href")).toMatch(/^(mailto:|https:\/\/)/);
    expect(document.title).toBe("Account deactivated – BenchNotes");
  });

  it("opens an https support route in a new tab and says so", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPPORT_CONTACT",
      "https://support.example.test/help"
    );
    render(<AccountDeactivated />);
    const link = screen.getByRole("link", {
      name: "Contact the BenchNotes team (opens in a new tab)",
    });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });
});

describe("Not available in your role", () => {
  it("names where and as what, and offers the home page and Your access", () => {
    mockPersona = ME.legalTextManager;
    render(<NotAvailableInRole />);

    expect(h1s()).toHaveLength(1);
    expect(h1s()[0].textContent).toBe("This isn’t available in your role");
    expect(
      screen.getByText(/You may need a different role in this jurisdiction\./)
    ).toBeTruthy();
    expect(
      screen.getByText(/Immigration and Asylum Chamber as legal text manager/)
    ).toBeTruthy();
    // homeFor: an administrator's home is their area, not Today.
    expect(
      screen
        .getByRole("link", { name: "Go to your home page" })
        .getAttribute("href")
    ).toBe("/admin");
    expect(
      screen.getByRole("link", { name: "Ask for access" }).getAttribute("href")
    ).toBe("/account");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.title).toBe("Not available – BenchNotes");
  });

  it("sends a judge to Today", () => {
    mockPersona = ME.judge;
    render(<NotAvailableInRole />);
    expect(
      screen
        .getByRole("link", { name: "Go to your home page" })
        .getAttribute("href")
    ).toBe("/");
  });
});

describe("Not available in this jurisdiction", () => {
  it("suggests dictating to someone who can dictate", () => {
    mockPersona = ME.judge;
    render(<NotAvailableInJurisdiction />);

    expect(h1s()).toHaveLength(1);
    expect(h1s()[0].textContent).toBe(
      "Hearing recordings aren’t used in this jurisdiction"
    );
    expect(
      screen.getByText(
        "Switch jurisdiction at the top of the page, or dictate instead."
      )
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Go to your home page" })
        .getAttribute("href")
    ).toBe("/");
    expect(document.title).toBe("Not available – BenchNotes");
  });

  it("drops 'or dictate instead' while dictation is switched off", () => {
    mockPersona = ME.judge;
    vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "false");
    render(<NotAvailableInJurisdiction />);
    expect(
      screen.getByText("Switch jurisdiction at the top of the page.")
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/dictate/);
    vi.unstubAllEnvs();
  });

  it("drops 'or dictate instead' for someone who cannot dictate", () => {
    mockPersona = ME.legalTextManager;
    render(<NotAvailableInJurisdiction />);
    expect(
      screen.getByText("Switch jurisdiction at the top of the page.")
    ).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/dictate/);
  });
});
