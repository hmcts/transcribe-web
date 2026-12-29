import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CookieBanner } from "@/components/cookie-banner/cookie-banner";
import { CookieManagerInit } from "@/components/cookie-banner/cookie-manager-init";
import { COOKIE_BANNER_COPY } from "@/components/cookie-banner/copy";
import { CONSENT_COOKIE_NAME } from "@/lib/analytics-consent";

// DIAAT-567b, S-0.7, AC-X2, AC-X3: the cookie banner, GOV.UK top-of-page pattern, on the real
// @hmcts/cookie-manager (not mocked: it is the thing that shows, hides and writes the cookie).

function clearConsentCookie() {
  // biome-ignore lint/suspicious/noDocumentCookie: test cleanup of the consent cookie
  document.cookie = `${CONSENT_COOKIE_NAME}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
}

function banner(): HTMLElement {
  return document.querySelector(".cookie-banner") as HTMLElement;
}

function visibleText(el: HTMLElement): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

// The library emits its event before it shows the confirmation; focus moves a microtask later.
async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

function mount() {
  return render(
    <>
      <CookieManagerInit />
      <CookieBanner />
      <main id="main-content" tabIndex={-1}>
        <h1>The page</h1>
      </main>
    </>
  );
}

beforeEach(() => {
  clearConsentCookie();
  document.documentElement.style.removeProperty("--banner-h");
});
afterEach(() => {
  clearConsentCookie();
  vi.restoreAllMocks();
});

describe("the banner markup", () => {
  it("is a hidden region labelled Cookies on BenchNotes, kept out of search snippets", () => {
    const html = renderToStaticMarkup(<CookieBanner />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const region = doc.querySelector(".cookie-banner") as HTMLElement;
    expect(region.getAttribute("role")).toBe("region");
    expect(region.getAttribute("aria-label")).toBe("Cookies on BenchNotes");
    expect(region.hasAttribute("data-nosnippet")).toBe(true);
    // The library un-hides it after hydration, only when no choice has been made.
    expect(region.hasAttribute("hidden")).toBe(true);
  });

  it("is in the flow at the top of the page, not fixed to the bottom", () => {
    const html = renderToStaticMarkup(<CookieBanner />);
    expect(html).not.toMatch(/\bfixed\b|\bbottom-0\b/);
    expect(html).toContain("border-b");
    expect(html).toContain("max-w-[1160px]");
  });

  it("states the message honestly: it measures use and sets no analytics cookies", () => {
    mount();
    const message = banner().querySelector(
      ".cookie-banner-message"
    ) as HTMLElement;
    expect(
      within(message).getByRole("heading", {
        level: 2,
        name: "Cookies on BenchNotes",
      })
    ).toBeTruthy();
    const text = visibleText(message);
    expect(text).toContain(
      "We use some essential cookies to make this service work."
    );
    expect(text).toContain(
      "We'd also like to measure how the service is used, so we can make improvements. This does not set any analytics cookies."
    );
    // Both the live wording and the prototype's would be untrue today (OBS-3).
    expect(text).not.toContain("additional cookies");
    expect(text).not.toContain("like to use analytics cookies");
  });

  it("offers Accept analytics, Reject analytics and a link to the settings, with no label that says analytics cookies", () => {
    mount();
    const message = banner().querySelector(
      ".cookie-banner-message"
    ) as HTMLElement;
    const buttons = within(message).getAllByRole("button", { hidden: true });
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Accept analytics",
      "Reject analytics",
    ]);
    expect(
      within(message)
        .getByRole("link", { name: "View cookie settings", hidden: true })
        .getAttribute("href")
    ).toBe("/cookies");
    for (const label of [
      COOKIE_BANNER_COPY.accept,
      COOKIE_BANNER_COPY.reject,
      COOKIE_BANNER_COPY.viewSettings,
    ]) {
      expect(label).not.toMatch(/analytics cookies/i);
    }
  });

  it("uses the library's default class names, so cookie-manager can drive it", () => {
    mount();
    for (const cls of [
      "cookie-banner",
      "cookie-banner-accept-button",
      "cookie-banner-accept-message",
      "cookie-banner-reject-button",
      "cookie-banner-reject-message",
      "cookie-banner-hide-button",
    ]) {
      expect(document.querySelector(`.${cls}`), cls).not.toBeNull();
    }
  });

  it("has an accepted and a rejected confirmation, each a focusable alert with a settings link and a Hide button", () => {
    mount();
    for (const [kind, word] of [
      ["accept", "accepted"],
      ["reject", "rejected"],
    ] as const) {
      const state = banner().querySelector(
        `.cookie-banner-${kind}-message`
      ) as HTMLElement;
      expect(state.hasAttribute("hidden")).toBe(true);
      const alert = state.querySelector('[role="alert"]') as HTMLElement;
      expect(alert.getAttribute("tabindex")).toBe("-1");
      expect(visibleText(alert)).toBe(
        `You've ${word} analytics. You can change your cookie settings at any time.`
      );
      expect(
        within(alert)
          .getByRole("link", {
            name: "change your cookie settings",
            hidden: true,
          })
          .getAttribute("href")
      ).toBe("/cookies");
      expect(
        within(state).getByRole("button", {
          name: "Hide cookie message",
          hidden: true,
        })
      ).toBeTruthy();
    }
  });

  it("gives every control a visible border, so forced colours still shows the buttons", () => {
    mount();
    for (const button of banner().querySelectorAll("button")) {
      expect(button.className, button.textContent ?? "").toMatch(/\bborder\b/);
    }
  });
});

describe("the choice, on the real cookie manager", () => {
  it("shows the banner on a first visit and writes nothing until a choice is made", () => {
    mount();
    expect(banner().hidden).toBe(false);
    expect(document.cookie).not.toContain(CONSENT_COOKIE_NAME);
  });

  it("stays hidden once a choice has been remembered", () => {
    // biome-ignore lint/suspicious/noDocumentCookie: seeds the cookie the library reads
    document.cookie = `${CONSENT_COOKIE_NAME}=${JSON.stringify({ analytics: "off" })};path=/`;
    mount();
    expect(banner().hidden).toBe(true);
  });

  it("Accept analytics: writes analytics on, says so, and moves focus to the confirmation", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
    await settle();
    expect(decodeURIComponent(document.cookie)).toContain(
      `${CONSENT_COOKIE_NAME}={"analytics":"on"}`
    );
    const alert = screen.getByRole("alert");
    expect(visibleText(alert)).toBe(
      "You've accepted analytics. You can change your cookie settings at any time."
    );
    expect(document.activeElement).toBe(alert);
    // The message is gone, the confirmation is the only state showing.
    expect(
      (banner().querySelector(".cookie-banner-message") as HTMLElement).hidden
    ).toBe(true);
  });

  it("Reject analytics: writes analytics off, says so, and moves focus to the confirmation", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject analytics" }));
    await settle();
    expect(decodeURIComponent(document.cookie)).toContain(
      `${CONSENT_COOKIE_NAME}={"analytics":"off"}`
    );
    const alert = screen.getByRole("alert");
    expect(visibleText(alert)).toContain("You've rejected analytics.");
    expect(document.activeElement).toBe(alert);
  });

  it("Hide cookie message: hides the banner and moves focus to the page's h1", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject analytics" }));
    await settle();
    fireEvent.click(
      screen.getByRole("button", { name: "Hide cookie message" })
    );
    await settle();
    expect(banner().hidden).toBe(true);
    const h1 = screen.getByRole("heading", { level: 1, name: "The page" });
    expect(h1.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(h1);
  });
});

describe("the banner's height for the header (--banner-h)", () => {
  type Observer = { callback: () => void; observed: Element[] };
  const observers: Observer[] = [];
  let bottom = 0;

  beforeEach(() => {
    observers.length = 0;
    bottom = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        o: Observer;
        constructor(callback: () => void) {
          this.o = { callback, observed: [] };
          observers.push(this.o);
        }
        observe(el: Element) {
          this.o.observed.push(el);
        }
        disconnect() {
          this.o.observed = [];
        }
        unobserve() {
          this.o.observed = [];
        }
      }
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const b = this.classList.contains("cookie-banner") ? bottom : 0;
        return { bottom: b, top: b - 100, height: 100 } as DOMRect;
      }
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const value = () =>
    document.documentElement.style.getPropertyValue("--banner-h");

  it("is 0 while the banner is hidden (set late by the library after hydration)", () => {
    const { container } = render(<CookieBanner />);
    expect(container.querySelector(".cookie-banner")).not.toBeNull();
    expect(value()).toBe("0px");
  });

  it("follows the banner when it appears late, without a layout jump beyond its own height", () => {
    render(<CookieBanner />);
    expect(observers[0].observed[0]).toBe(banner());
    bottom = 96;
    act(() => observers[0].callback());
    expect(value()).toBe("96px");
    bottom = 0;
    act(() => observers[0].callback());
    expect(value()).toBe("0px");
  });

  it("is the part still on screen while the page scrolls: it shrinks to 0 and never goes negative", () => {
    render(<CookieBanner />);
    for (const [bannerBottom, expected] of [
      [96, "96px"],
      [40, "40px"],
      [-20, "0px"],
    ] as const) {
      bottom = bannerBottom;
      act(() => {
        window.dispatchEvent(new Event("scroll"));
      });
      expect(value(), `bottom ${bannerBottom}`).toBe(expected);
    }
  });

  it("is removed when the banner goes (no stale offset left on the page)", () => {
    bottom = 96;
    const { unmount } = render(<CookieBanner />);
    expect(value()).toBe("96px");
    unmount();
    expect(value()).toBe("");
  });
});
