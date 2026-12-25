import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicationProvider } from "@/components/layout/publication-context";
import { AppFooter } from "@/components/shell/app-footer";
import { PAGE_ROUTES } from "@/lib/page-routes";

// DIAAT-550b (S-0.2, D26, D16): the support links at the foot of the page.

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: React.ComponentProps<"a">) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const feedback = vi.hoisted(() => ({
  enabled: false,
  openFeedback: vi.fn(),
}));
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: feedback.enabled,
    openFeedback: feedback.openFeedback,
    setAbout: () => undefined,
  }),
}));

beforeEach(() => {
  feedback.enabled = false;
  feedback.openFeedback.mockReset();
});

function renderFooter({
  accessibilityVisible,
  signedOut,
}: {
  accessibilityVisible?: boolean;
  signedOut?: boolean;
} = {}) {
  const footer = <AppFooter signedOut={signedOut} />;
  return render(
    accessibilityVisible === undefined ? (
      footer
    ) : (
      <PublicationProvider accessibilityVisible={accessibilityVisible}>
        {footer}
      </PublicationProvider>
    )
  );
}

function linkNames(): string[] {
  return within(screen.getByRole("contentinfo"))
    .getAllByRole("link")
    .map((link) => link.textContent ?? "");
}

describe("AppFooter, signed in", () => {
  it("is the footer landmark, named Support links, with its items in a list", () => {
    renderFooter({ accessibilityVisible: true });
    const footer = screen.getByRole("contentinfo", { name: "Support links" });
    expect(footer.tagName).toBe("FOOTER");
    expect(within(footer).getByRole("list")).toBeTruthy();
  });

  it("links Help, Cookies and Privacy and ends with the copyright line, in that order", () => {
    renderFooter({ accessibilityVisible: false });
    expect(linkNames()).toEqual(["Help", "Cookies", "Privacy"]);
    const items = within(screen.getByRole("contentinfo"))
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(items).toEqual(["Help", "Cookies", "Privacy", "© Crown copyright"]);
  });

  it("gives each link the address of its page", () => {
    renderFooter({ accessibilityVisible: true });
    const hrefs = Object.fromEntries(
      within(screen.getByRole("contentinfo"))
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")])
    );
    expect(hrefs).toEqual({
      Help: "/help",
      "Accessibility statement": "/accessibility",
      Cookies: "/cookies",
      Privacy: "/privacy",
    });
  });

  it("shows Give feedback, between Help and the statement, only while reports are switched on", () => {
    renderFooter({ accessibilityVisible: true });
    expect(screen.queryByRole("button", { name: "Give feedback" })).toBeNull();
    expect(linkNames()).toEqual([
      "Help",
      "Accessibility statement",
      "Cookies",
      "Privacy",
    ]);
  });

  it("Give feedback is a button, in order, that opens the form from itself", async () => {
    feedback.enabled = true;
    renderFooter({ accessibilityVisible: true });
    const footer = screen.getByRole("contentinfo");
    const items = within(footer)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(items).toEqual([
      "Help",
      "Give feedback",
      "Accessibility statement",
      "Cookies",
      "Privacy",
      "© Crown copyright",
    ]);
    const button = within(footer).getByRole("button", {
      name: "Give feedback",
    });
    expect(button.tagName).toBe("BUTTON");
    expect(button.getAttribute("type")).toBe("button");
    expect(within(footer).queryByRole("link", { name: "Give feedback" })).toBe(
      null
    );
    await userEvent.click(button);
    expect(feedback.openFeedback).toHaveBeenCalledTimes(1);
    expect(feedback.openFeedback).toHaveBeenCalledWith(button);
  });

  it("Give feedback can be reached and used from the keyboard", async () => {
    feedback.enabled = true;
    renderFooter({ accessibilityVisible: false });
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Help" })
    );
    await userEvent.tab();
    const button = screen.getByRole("button", { name: "Give feedback" });
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard("{Enter}");
    expect(feedback.openFeedback).toHaveBeenCalledWith(button);
  });

  it("leaves the accessibility statement out until it may be linked (D16)", () => {
    renderFooter({ accessibilityVisible: false });
    expect(
      screen.queryByRole("link", { name: "Accessibility statement" })
    ).toBeNull();
  });

  it("links the statement when the layout says it may be", () => {
    renderFooter({ accessibilityVisible: true });
    expect(
      screen
        .getByRole("link", { name: "Accessibility statement" })
        .getAttribute("href")
    ).toBe("/accessibility");
  });

  it("fails closed: with no publication provider the statement is not linked", () => {
    renderFooter();
    expect(
      screen.queryByRole("link", { name: "Accessibility statement" })
    ).toBeNull();
  });
});

describe("AppFooter, signedOut", () => {
  it("has Cookies, Privacy and the copyright line only: no Help, no Give feedback", () => {
    feedback.enabled = true;
    renderFooter({ accessibilityVisible: false, signedOut: true });
    const footer = screen.getByRole("contentinfo", { name: "Support links" });
    expect(linkNames()).toEqual(["Cookies", "Privacy"]);
    expect(within(footer).queryByRole("link", { name: /help/i })).toBeNull();
    expect(within(footer).queryByRole("button")).toBeNull();
    expect(
      within(footer)
        .getAllByRole("listitem")
        .map((item) => item.textContent)
    ).toEqual(["Cookies", "Privacy", "© Crown copyright"]);
  });

  it("adds the statement, before Cookies, when it may be linked", () => {
    renderFooter({ accessibilityVisible: true, signedOut: true });
    expect(linkNames()).toEqual([
      "Accessibility statement",
      "Cookies",
      "Privacy",
    ]);
  });
});

describe("AppFooter, destinations and presentation", () => {
  it("links only to pages that exist (PAGE_ROUTES)", () => {
    feedback.enabled = true;
    for (const signedOut of [false, true]) {
      const { unmount } = renderFooter({
        accessibilityVisible: true,
        signedOut,
      });
      for (const link of within(screen.getByRole("contentinfo")).getAllByRole(
        "link"
      )) {
        expect(PAGE_ROUTES).toContain(link.getAttribute("href"));
      }
      unmount();
    }
  });

  it("every link is underlined, has a 24 px target and a visible focus ring", () => {
    renderFooter({ accessibilityVisible: true });
    for (const link of within(screen.getByRole("contentinfo")).getAllByRole(
      "link"
    )) {
      expect(link.className).toContain("underline");
      expect(link.className).toContain("min-h-6");
      expect(link.className).toContain("focus-visible:ring-2");
    }
  });

  it("has a top border, wraps, and pads as the prototype does (22 28, 18 14 under 761 px)", () => {
    renderFooter();
    const footer = screen.getByRole("contentinfo");
    expect(footer.className).toContain("border-t");
    expect(footer.className).toContain("px-[14px]");
    expect(footer.className).toContain("pt-[18px]");
    expect(footer.className).toContain("min-[761px]:px-7");
    expect(footer.className).toContain("min-[761px]:pt-[22px]");
    expect(footer.className).toContain("text-[13px]");
    const list = within(footer).getByRole("list");
    expect(list.className).toContain("flex-wrap");
    expect(list.className).toContain("gap-5");
  });

  it("grows its bottom padding by the dictation dock's height (--dock-h) and the status banner stack's (--banner-bottom-h), and by nothing without them", () => {
    renderFooter();
    const footer = screen.getByRole("contentinfo");
    expect(footer.className).toContain(
      "pb-[calc(18px+var(--dock-h,0px)+var(--banner-bottom-h,0px))]"
    );
    expect(footer.className).toContain(
      "min-[761px]:pb-[calc(22px+var(--dock-h,0px)+var(--banner-bottom-h,0px))]"
    );
  });

  it("does not read the environment or the server-only function (D16: the layout passes the boolean)", () => {
    const source = readFileSync(
      path.resolve(__dirname, "../../components/shell/app-footer.tsx"),
      "utf8"
    );
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/process\.env/);
    expect(code).not.toMatch(/lib\/content\/publication/);
    expect(code).not.toMatch(/accessibilityStatementVisible/);
  });
});
