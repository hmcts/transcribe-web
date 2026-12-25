import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  SESSION_ENDED_DEFAULT_MESSAGE,
  SessionEndedBanner,
  SIGN_IN_AGAIN_HREF,
} from "@/components/states/session-ended-banner";
import {
  isSessionEstablished,
  markSessionEstablished,
  resetSessionState,
  setSessionEndHandled,
  shouldHoldSessionEnd,
} from "@/lib/access/session-state";

// DIAAT-565a: "Signed out while working". The provider and client behaviour that triggers it is
// in access-provider.test.tsx and lib-api-client.test.ts; this file is the banner itself and the
// small state that decides whether a 401 may leave the page where it is.

describe("SessionEndedBanner", () => {
  it("is a red alert that says the person was signed out and that changes are not being saved", () => {
    render(<SessionEndedBanner />);

    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("data-variant")).toBe("red");
    expect(alert.textContent).toContain("You’ve been signed out.");
    expect(alert.textContent).toContain(
      "Changes on this page aren’t being saved. Sign in again in a new tab, then come back."
    );
    expect(SESSION_ENDED_DEFAULT_MESSAGE).toBe(
      "Changes on this page aren’t being saved. Sign in again in a new tab, then come back."
    );
  });

  it("does not claim anything is kept or restored (D39)", () => {
    render(<SessionEndedBanner />);

    expect(screen.getByRole("alert").textContent).not.toMatch(
      /saved locally|restore|kept|your work is saved/i
    );
  });

  it("offers Sign in again in a new tab, named so, so this page is not thrown away", () => {
    render(<SessionEndedBanner />);

    const link = screen.getByRole("link", {
      name: "Sign in again (opens in a new tab)",
    });
    expect(link.getAttribute("href")).toBe("/auth/login?returnTo=%2F");
    expect(SIGN_IN_AGAIN_HREF).toBe("/auth/login?returnTo=%2F");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("takes the page's own sentence (the Notes unit says what happens to a transcript)", () => {
    render(<SessionEndedBanner message="Your transcript isn’t being saved." />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("You’ve been signed out.");
    expect(alert.textContent).toContain("Your transcript isn’t being saved.");
    expect(alert.textContent).not.toContain("Changes on this page");
  });

  it("has an icon that is hidden from assistive technology", () => {
    render(<SessionEndedBanner />);

    expect(
      screen
        .getByRole("alert")
        .querySelector('[data-slot="notice-icon"]')
        ?.getAttribute("aria-hidden")
    ).toBe("true");
  });
});

describe("session state", () => {
  it("holds a 401 only for a tab that has loaded `me` and has a banner to show", () => {
    resetSessionState();
    expect(isSessionEstablished()).toBe(false);
    expect(shouldHoldSessionEnd()).toBe(false);

    setSessionEndHandled(true);
    expect(shouldHoldSessionEnd()).toBe(false); // nothing to lose yet

    markSessionEstablished();
    expect(isSessionEstablished()).toBe(true);
    expect(shouldHoldSessionEnd()).toBe(true);

    setSessionEndHandled(false);
    expect(shouldHoldSessionEnd()).toBe(false); // flag off: redirect as before
    resetSessionState();
  });
});
