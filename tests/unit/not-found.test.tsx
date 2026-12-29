import { readdirSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import NotFoundPage, { metadata } from "@/app/not-found";
import { NotFoundState } from "@/components/states";
import type { MeResponse } from "@/lib/access/types";
import { pageTitle } from "@/lib/product";
import { ROUTES } from "@/lib/routes";
import { ME } from "../access-helpers";

// DIAAT-553a, S-0.6: the Not found screen, its title, and the three retired pages.

let persona: MeResponse | null = ME.judge;
vi.mock("@/providers/access", async () => {
  const helpers = await import("../access-helpers");
  const real =
    await vi.importActual<typeof import("@/providers/access")>(
      "@/providers/access"
    );
  return {
    ...real,
    // No persona: no provider, so the neutral default that a signed-out visitor gets.
    useAccess: () =>
      persona ? helpers.accessValue(persona) : real.NEUTRAL_ACCESS,
  };
});
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

afterEach(() => {
  persona = ME.judge;
  vi.unstubAllEnvs();
});

const homeLink = () =>
  screen.getByRole("link", { name: "Go to your home page" });

describe("the Not found page (app/not-found.tsx)", () => {
  it("has one h1 with the words of the prototype, and the explanation", () => {
    render(<NotFoundPage />);
    const headings = screen.getAllByRole("heading");
    expect(headings).toHaveLength(1);
    expect(headings[0].tagName).toBe("H1");
    expect(headings[0].textContent).toBe("We can’t find that page");
    expect(
      screen.getByText(
        "It may have moved, or you may not have access to it in this jurisdiction."
      )
    ).toBeTruthy();
  });

  it('is titled "Page not found – BenchNotes" through the layout\'s template', () => {
    expect(metadata.title).toBe("Page not found");
    expect(pageTitle("Page not found")).toBe("Page not found – BenchNotes");
  });

  it("offers one action, a link, and nothing is a button", () => {
    render(<NotFoundState />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("hides the icon tile from assistive technology", () => {
    const { container } = render(<NotFoundState />);
    expect(
      container
        .querySelector('[data-slot="empty-state-icon"]')
        ?.getAttribute("aria-hidden")
    ).toBe("true");
  });

  it("can be reached by keyboard: Tab lands on the link", async () => {
    render(<NotFoundState />);
    await userEvent.tab();
    expect(document.activeElement).toBe(homeLink());
  });

  it.each([
    ["a judge", ME.judge, ROUTES.home],
    [
      "a jurisdiction administrator with no dictation",
      ME.jurisdictionAdministrator,
      ROUTES.admin,
    ],
    [
      "a system administrator with no jurisdiction",
      ME.sysadminOnly,
      ROUTES.admin,
    ],
    ["someone with no role anywhere", ME.noAccess, ROUTES.home],
  ])("sends %s to their home page", (_name, who, href) => {
    persona = who;
    render(<NotFoundState />);
    expect(homeLink().getAttribute("href")).toBe(href);
  });

  it("sends an administrator to the redesigned Manage when that flag is on", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    persona = ME.sysadminOnly;
    render(<NotFoundState />);
    expect(homeLink().getAttribute("href")).toBe(ROUTES.manage);
  });

  it("works with no provider at all (a signed-out visitor): home is /, which sends them to sign in", () => {
    persona = null;
    render(<NotFoundState />);
    expect(homeLink().getAttribute("href")).toBe("/");
    // A plain link, not a client navigation: `/` is behind sign-in.
    expect(homeLink().tagName).toBe("A");
  });
});

describe("the retired pages", () => {
  function pageFiles(directory: string, route = ""): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isFile())
        return /^(page|layout)\.[jt]sx?$/.test(entry.name)
          ? [`${route}/${entry.name}`]
          : [];
      return entry.isDirectory()
        ? pageFiles(join(directory, entry.name), `${route}/${entry.name}`)
        : [];
    });
  }

  it.each([
    "/support",
    "/unauthorised",
    "/speech-demo",
  ])("has no page or layout left under app%s (the proxy redirects the address)", (route) => {
    const files = pageFiles(join(process.cwd(), "app"));
    expect(files.filter((file) => file.startsWith(`${route}/`))).toEqual([]);
  });

  it("keeps what looks like an orphan but is not: /upload and /coming-soon", () => {
    const files = pageFiles(join(process.cwd(), "app"));
    expect(files).toContain("/upload/page.tsx");
    expect(files).toContain("/coming-soon/page.tsx");
  });
});
