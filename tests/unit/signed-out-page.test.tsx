import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import SignedOutPage, { metadata } from "@/app/signed-out/page";
import { PublicShell } from "@/components/layout/public-shell";
import { isNoContextPage, isPublicContentPage } from "@/lib/public-pages";

// DIAAT-565a (shell-20-signed-out, D26, D39).
let pathname = "/signed-out";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

describe("the signed-out page", () => {
  it("is titled 'You’ve signed out'", () => {
    expect(metadata.title).toBe("You’ve signed out");
  });

  it("has one h1, the shared-computer line and the Microsoft account line", () => {
    render(<SignedOutPage />);
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["You’ve signed out"]);
    expect(
      screen.getByText("If you’re on a shared computer, close the browser too.")
    ).toBeTruthy();
    expect(
      screen.getByText("You’ll sign in with your Microsoft work account.")
    ).toBeTruthy();
  });

  it("says nothing about work being saved until an owner confirms it (D39)", () => {
    const { container } = render(<SignedOutPage />);
    expect(container.textContent).not.toMatch(/saved|not lost|safe/i);
  });

  it("offers Sign in again as a plain link to the login route, returning to the home page", () => {
    render(<SignedOutPage />);
    const link = screen.getByRole("link", { name: "Sign in again" });
    expect(link.getAttribute("href")).toBe("/auth/login?returnTo=%2F");
  });

  it("brings its own tokens (bn) and no brand, skip link, main or footer of its own", () => {
    const { container } = render(<SignedOutPage />);
    expect(container.firstElementChild?.classList.contains("bn")).toBe(true);
    expect(screen.queryByRole("main")).toBeNull();
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(screen.queryByRole("banner")).toBeNull();
    expect(screen.queryByText(/skip to/i)).toBeNull();
  });

  it("is a public page and a no-context page (works signed out, and in a dev-login run)", () => {
    expect(isPublicContentPage("/signed-out")).toBe(true);
    expect(isNoContextPage("/signed-out")).toBe(true);
  });

  describe("inside the public shell", () => {
    it("has the shell's one skip link, one main, header and footer, and the link is keyboard reachable", async () => {
      render(
        <PublicShell accessibilityVisible={false}>
          <SignedOutPage />
        </PublicShell>
      );
      expect(screen.getAllByRole("main")).toHaveLength(1);
      expect(
        screen.getAllByRole("link", { name: /skip to main/i })
      ).toHaveLength(1);
      expect(screen.getAllByRole("contentinfo")).toHaveLength(1);
      const main = screen.getByRole("main");
      const again = within(main).getByRole("link", { name: "Sign in again" });
      // Tab until the page's own link has focus (the shell's tab stops are not counted), and
      // check by accessible name that the skip link comes first and nothing traps focus.
      const stops: string[] = [];
      for (let i = 0; i < 12 && document.activeElement !== again; i++) {
        await userEvent.tab();
        stops.push(
          document.activeElement?.getAttribute("aria-label") ??
            document.activeElement?.textContent?.trim() ??
            ""
        );
      }
      expect(document.activeElement).toBe(again);
      expect(stops[0]).toMatch(/skip to main/i);
      expect(stops.at(-1)).toBe("Sign in again");
    });

    it("header Sign in on an ordinary public page still returns to that page", () => {
      pathname = "/privacy";
      render(
        <PublicShell accessibilityVisible={false}>
          <SignedOutPage />
        </PublicShell>
      );
      expect(
        screen.getByRole("link", { name: "Sign in" }).getAttribute("href")
      ).toBe("/auth/login?returnTo=%2Fprivacy");
    });

    it("header Sign in does not return to the signed-out page", () => {
      pathname = "/signed-out";
      render(
        <PublicShell accessibilityVisible={false}>
          <SignedOutPage />
        </PublicShell>
      );
      expect(
        screen.getByRole("link", { name: "Sign in" }).getAttribute("href")
      ).toBe("/auth/login?returnTo=%2F");
    });
  });
});
