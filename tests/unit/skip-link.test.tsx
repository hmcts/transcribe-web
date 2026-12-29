import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkipLink } from "@/components/shell/skip-link";

// DIAAT-550b (S-0.2, AC-X9): one skip link, first in the body, that moves focus to the main.

describe("SkipLink", () => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrollIntoView.mockReset();
    Element.prototype.scrollIntoView = scrollIntoView;
  });
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is a link to #main-content named Skip to main content", () => {
    render(<SkipLink />);
    const link = screen.getByRole("link", { name: "Skip to main content" });
    expect(link.getAttribute("href")).toBe("#main-content");
  });

  it("is hidden until it has focus, then fixed at the top left above everything", () => {
    render(<SkipLink />);
    const classes = screen
      .getByRole("link", { name: "Skip to main content" })
      .className.split(/\s+/);
    // Visually hidden (still reachable) until focused.
    expect(classes).toContain("sr-only");
    expect(classes).toContain("focus:not-sr-only");
    // Top 10 px, left 12 px, padding 10 14, radius 7, z-index 100 (P:85-86).
    expect(classes).toEqual(
      expect.arrayContaining([
        "focus:top-[10px]",
        "focus:left-3",
        "focus:px-[14px]",
        "focus:py-[10px]",
        "focus:rounded-[7px]",
        "focus:z-[100]",
      ])
    );
  });

  it("uses the live shadcn variables, not the --bn tokens that exist only under .bn", () => {
    const html = renderToStaticMarkup(<SkipLink />);
    expect(html).toContain("bg-foreground");
    expect(html).toContain("text-background");
    expect(html).not.toContain("--bn");
    expect(html).not.toMatch(/bg-bn|text-bn/);
  });

  it("is the first Tab stop, ahead of the page", async () => {
    render(
      <>
        <SkipLink />
        <header>
          <a href="/somewhere">Somewhere</a>
        </header>
        <main id="main-content" tabIndex={-1}>
          <h1>Page</h1>
          <button type="button">Go</button>
        </main>
      </>
    );
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Skip to main content" })
    );
    // And the main is not a Tab stop of its own.
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("link", { name: "Somewhere" })
    );
  });

  it("focuses the main, scrolls it into view, and does not follow the hash", () => {
    render(
      <>
        <SkipLink />
        <main id="main-content" tabIndex={-1}>
          <h1>Page</h1>
        </main>
      </>
    );
    const main = document.getElementById("main-content") as HTMLElement;
    const link = screen.getByRole("link", { name: "Skip to main content" });
    // fireEvent returns false when the handler called preventDefault.
    const notPrevented = fireEvent.click(link);
    expect(notPrevented).toBe(false);
    expect(document.activeElement).toBe(main);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(main);
  });

  it("works from the keyboard (Enter on the focused link)", async () => {
    render(
      <>
        <SkipLink />
        <main id="main-content" tabIndex={-1}>
          <h1>Page</h1>
        </main>
      </>
    );
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement).toBe(
      document.getElementById("main-content")
    );
  });

  it("leaves the hash link to do its job when the page has no main yet", () => {
    render(<SkipLink />);
    const notPrevented = fireEvent.click(
      screen.getByRole("link", { name: "Skip to main content" })
    );
    expect(notPrevented).toBe(true);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

// The layout: exactly one skip link on a page, and it is the first thing a keyboard reaches.

const { requestHeaders } = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => requestHeaders.get(name) ?? null,
  }),
}));
vi.mock("next/font/google", () => ({ Inter: () => ({ className: "inter" }) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/privacy",
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

const passthrough = ({ children }: { children?: React.ReactNode }) => (
  <>{children}</>
);
vi.mock("@/components/cookie-banner/cookie-banner", () => ({
  CookieBanner: () => (
    <div
      className="cookie-banner"
      role="region"
      aria-label="Cookies on BenchNotes"
    >
      <button type="button">Accept analytics</button>
    </div>
  ),
}));
vi.mock("@/components/cookie-banner/cookie-manager-init", () => ({
  CookieManagerInit: () => null,
}));
// The header has a link, so "first focusable" means something.
vi.mock("@/components/layout/header", () => ({
  default: () => (
    <header>
      <a href="/header-link">Header link</a>
    </header>
  ),
}));
vi.mock("@/providers/theme-provider", () => ({ ThemeProvider: passthrough }));
// StatusBanners (DIAAT-565a, BD-shell-19-7) reads the access state and the flag: by default
// nothing is wrong and nothing shows; one test turns the other-tab bar on.
const banner = vi.hoisted(() => ({ on: false }));
vi.mock("@/providers/access", () => ({
  AccessProvider: passthrough,
  useAccess: () => ({ stale: banner.on, sessionEnded: false }),
}));
vi.mock("@/providers/app-access-gate", () => ({ AppAccessGate: passthrough }));
vi.mock("@/providers/feedback", () => ({ FeedbackProvider: passthrough }));
vi.mock("@/providers/jurisdiction", () => ({
  JurisdictionProvider: passthrough,
}));
vi.mock("@/providers/page-view-tracker", () => ({ default: () => null }));
vi.mock("@/providers/runtime-flags", () => ({
  RuntimeFlagsProvider: passthrough,
  useRedesignFlag: () => false,
  // The command palette's hearing list reads it; off by default.
  useHearingWorkspace: () => false,
}));
vi.mock("@/providers/telemetry-bootstrap", () => ({ default: () => null }));
vi.mock("@/providers/transcripts", () => ({
  TranscriptsProvider: passthrough,
}));
vi.mock("@/providers/user-settings", () => ({
  UserSettingsProvider: passthrough,
}));

async function renderLayout(): Promise<Document> {
  const { default: RootLayout } = await import("@/app/layout");
  const html = renderToStaticMarkup(
    await RootLayout({
      children: (
        <>
          <h1>The page</h1>
          <a href="/in-page">In page</a>
        </>
      ),
    })
  );
  return new DOMParser().parseFromString(html, "text/html");
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

function skipLinks(doc: Document): Element[] {
  return [...doc.querySelectorAll("a")].filter(
    (a) => a.textContent?.trim() === "Skip to main content"
  );
}

describe("the root layout's skip link", () => {
  beforeEach(() => {
    requestHeaders.clear();
    requestHeaders.set("x-nonce", "n");
  });

  describe("signed in", () => {
    it("has exactly one skip link, to the main, and it is the first focusable element", async () => {
      const doc = await renderLayout();
      const links = skipLinks(doc);
      expect(links).toHaveLength(1);
      expect(links[0].getAttribute("href")).toBe("#main-content");
      expect(doc.querySelector("#main-content")?.tagName).toBe("MAIN");
      expect(doc.querySelector(FOCUSABLE)).toBe(links[0]);
    });

    it("renders it as the first child of the body, ahead of the top slot", async () => {
      const doc = await renderLayout();
      const [first, second] = [...doc.body.children];
      expect(first).toBe(skipLinks(doc)[0]);
      expect(second.id).toBe("top-slot");
    });

    it("orders the body: skip link, top slot, the app (header then main), then the live regions", async () => {
      const doc = await renderLayout();
      const ids = [...doc.body.children].map(
        (el) => el.id || el.tagName.toLowerCase()
      );
      expect(ids.indexOf("top-slot")).toBe(1);
      const frame = [...doc.body.children].findIndex((el) =>
        el.querySelector("main")
      );
      const status = ids.indexOf("sr-status");
      const toasts = ids.indexOf("toasts");
      expect(frame).toBeGreaterThan(1);
      // Siblings of the provider tree, so a re-render of the app never replaces them.
      expect(status).toBeGreaterThan(frame);
      expect(toasts).toBeGreaterThan(frame);
      // The top slot holds the cookie banner (content-6), above the header; the header is
      // before the main.
      expect(doc.querySelector("#top-slot")?.childElementCount).toBe(1);
      const header = doc.querySelector("header") as Element;
      const main = doc.querySelector("main") as Element;
      expect(
        header.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // And neither region is inside the main.
      expect(main.querySelector("#sr-status, #toasts")).toBeNull();
    });

    it("puts a showing banner (here the flag-off bar) after the page, not before the header (WCAG 2.4.3)", async () => {
      banner.on = true;
      try {
        const doc = await renderLayout();
        const button = doc.querySelector('[role="alert"] button') as Element;
        expect(button?.textContent).toBe("Reload this tab");
        const stack = button;
        const focusable = [...doc.querySelectorAll(FOCUSABLE)];
        // Skip link first; the banner's button comes after the header's and the page's links.
        expect(focusable[0]).toBe(skipLinks(doc)[0]);
        const header = doc.querySelector("header") as Element;
        const main = doc.querySelector("main") as Element;
        for (const before of [header, main]) {
          expect(
            before.compareDocumentPosition(stack) &
              Node.DOCUMENT_POSITION_FOLLOWING
          ).toBeTruthy();
        }
        expect(focusable.indexOf(button)).toBeGreaterThan(
          focusable.indexOf(doc.querySelector('a[href="/in-page"]') as Element)
        );
      } finally {
        banner.on = false;
      }
    });

    it("puts the cookie banner after the skip link, above the header, once, and not at the bottom of the body", async () => {
      const doc = await renderLayout();
      const banners = doc.querySelectorAll(".cookie-banner");
      expect(banners).toHaveLength(1);
      const banner = banners[0];
      const precedes = (a: Element, b: Element) =>
        Boolean(
          a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      expect(banner.closest("#top-slot")).toBe(doc.querySelector("#top-slot"));
      expect(precedes(skipLinks(doc)[0], banner)).toBe(true);
      expect(precedes(banner, doc.querySelector("header") as Element)).toBe(
        true
      );
      expect(precedes(banner, doc.querySelector("main") as Element)).toBe(true);
      // Keyboard order: skip link, then the banner's controls, then the header.
      const focusable = [...doc.querySelectorAll(FOCUSABLE)].map(
        (el) => el.textContent
      );
      expect(focusable.slice(0, 3)).toEqual([
        "Skip to main content",
        "Accept analytics",
        "Header link",
      ]);
      expect(
        doc.body.lastElementChild?.classList.contains("cookie-banner")
      ).toBe(false);
    });

    it("has one main, with the page in it", async () => {
      const doc = await renderLayout();
      const mains = doc.querySelectorAll('main, [role="main"]');
      expect(mains).toHaveLength(1);
      expect(mains[0].id).toBe("main-content");
      expect(mains[0].getAttribute("tabindex")).toBe("-1");
      expect(mains[0].querySelector("h1")?.textContent).toBe("The page");
    });
  });

  describe("signed out (the public branch)", () => {
    beforeEach(() => requestHeaders.set("x-signed-out", "1"));

    it("adds none of its own: the public shell's is the only one, and first", async () => {
      const doc = await renderLayout();
      const links = skipLinks(doc);
      expect(links).toHaveLength(1);
      expect(links[0].getAttribute("href")).toBe("#main-content");
      expect(doc.querySelector(FOCUSABLE)).toBe(links[0]);
      expect(doc.querySelector("#top-slot")).toBeNull();
      expect(doc.querySelectorAll('main, [role="main"]')).toHaveLength(1);
    });

    it("puts the cookie banner after the public shell's skip link and before its header, once", async () => {
      const doc = await renderLayout();
      const banners = doc.querySelectorAll(".cookie-banner");
      expect(banners).toHaveLength(1);
      const banner = banners[0];
      const precedes = (a: Element, b: Element) =>
        Boolean(
          a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      expect(precedes(skipLinks(doc)[0], banner)).toBe(true);
      expect(precedes(banner, doc.querySelector("header") as Element)).toBe(
        true
      );
      expect(precedes(banner, doc.querySelector("main") as Element)).toBe(true);
      expect(
        [...doc.querySelectorAll(FOCUSABLE)]
          .slice(0, 2)
          .map((el) => el.textContent)
      ).toEqual(["Skip to main content", "Accept analytics"]);
    });
  });
});
