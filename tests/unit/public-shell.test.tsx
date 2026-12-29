import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PublicShell } from "@/components/layout/public-shell";

let pathname = "/privacy";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function renderShell(accessibilityVisible = false) {
  return render(
    <PublicShell accessibilityVisible={accessibilityVisible}>
      <h1>The page</h1>
    </PublicShell>
  );
}

describe("the public shell (D26)", () => {
  it("has a skip link as the first focusable element, which reaches the one main", async () => {
    pathname = "/privacy";
    renderShell();
    await userEvent.tab();
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    expect(document.activeElement).toBe(skip);
    expect(skip.getAttribute("href")).toBe("#main-content");
    const mains = screen.getAllByRole("main");
    expect(mains).toHaveLength(1);
    expect(mains[0].id).toBe("main-content");
    expect(
      within(mains[0]).getByRole("heading", { name: "The page" })
    ).toBeTruthy();
  });

  it("renders the top slot (the cookie banner) after the skip link and before the header", async () => {
    render(
      <PublicShell
        accessibilityVisible={false}
        topSlot={<div data-testid="slot">Banner</div>}
      >
        <h1>The page</h1>
      </PublicShell>
    );
    const slot = screen.getByTestId("slot");
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    const header = screen.getByRole("banner");
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(skip, slot)).toBe(true);
    expect(follows(slot, header)).toBe(true);
    // The skip link is still the first thing the keyboard reaches.
    await userEvent.tab();
    expect(document.activeElement).toBe(skip);
  });

  it("has a Sign in link that comes back to this page", () => {
    pathname = "/cookies";
    renderShell();
    const signIn = screen.getByRole("link", { name: "Sign in" });
    expect(signIn.getAttribute("href")).toBe(
      `/auth/login?returnTo=${encodeURIComponent("/cookies")}`
    );
  });

  it("has the wordmark, which goes to the home page", () => {
    renderShell();
    expect(
      screen.getByRole("link", { name: "BenchNotes home" }).getAttribute("href")
    ).toBe("/");
  });

  it("has the shared footer, signed out: cookies, privacy and the copyright line, in that order, and no Help link", () => {
    renderShell(false);
    const footer = screen.getByRole("contentinfo", { name: "Support links" });
    expect(
      within(footer).getByRole("link", { name: "Privacy" }).getAttribute("href")
    ).toBe("/privacy");
    expect(
      within(footer).getByRole("link", { name: "Cookies" }).getAttribute("href")
    ).toBe("/cookies");
    expect(within(footer).getByText(/Crown copyright/)).toBeTruthy();
    expect(
      within(footer)
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual(["Cookies", "Privacy"]);
    expect(screen.queryByRole("link", { name: /help/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /feedback/i })).toBeNull();
  });

  it("links the accessibility statement only when it may be read", () => {
    const { unmount } = renderShell(false);
    expect(
      screen.queryByRole("link", { name: "Accessibility statement" })
    ).toBeNull();
    unmount();
    renderShell(true);
    expect(
      screen
        .getByRole("link", { name: "Accessibility statement" })
        .getAttribute("href")
    ).toBe("/accessibility");
  });
});
