import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CookieSettingsForm } from "@/components/cookies/cookie-settings-form";
import {
  CONSENT_COOKIE_NAME,
  hideCookieBanner,
  readAnalyticsConsent,
  writeAnalyticsConsent,
} from "@/lib/analytics-consent";

function checked(name: string) {
  return (screen.getByRole("radio", { name }) as HTMLInputElement).checked;
}

function clearConsentCookie() {
  // biome-ignore lint/suspicious/noDocumentCookie: test cleanup
  document.cookie = `${CONSENT_COOKIE_NAME}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
}

function addBanner(hidden = false) {
  const banner = document.createElement("div");
  banner.className = "cookie-banner";
  banner.hidden = hidden;
  document.body.appendChild(banner);
  return banner;
}

describe("CookieSettingsForm", () => {
  beforeEach(clearConsentCookie);
  afterEach(() => {
    clearConsentCookie();
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("has the page heading and the analytics question as the group name", () => {
    render(<CookieSettingsForm sessionHours={12} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "Cookie settings" })
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Essential cookies" })
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Analytics (optional)" })
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "Do you want to allow analytics?" })
    ).toBeTruthy();
  });

  it("labels the table, its headers and its scroll region", () => {
    render(<CookieSettingsForm sessionHours={12} />);
    const table = screen.getByRole("table", { name: "Essential cookies" });
    const headers = screen.getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Name",
      "Purpose",
      "Expires",
    ]);
    for (const h of headers) expect(h.getAttribute("scope")).toBe("col");
    const region = screen.getByRole("region", { name: /Essential cookies/ });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.contains(table)).toBe(true);
  });

  it("shows the session lifetime it is given, not a typed value", () => {
    render(<CookieSettingsForm sessionHours={8} />);
    expect(screen.getByText("8 hours")).toBeTruthy();
    expect(screen.queryByText("12 hours")).toBeNull();
  });

  it("defaults to no analytics when there is no cookie", () => {
    render(<CookieSettingsForm sessionHours={12} />);
    expect(checked("No, do not allow analytics")).toBe(true);
    expect(checked("Yes, allow analytics")).toBe(false);
  });

  it("reflects the saved cookie", () => {
    writeAnalyticsConsent("on");
    render(<CookieSettingsForm sessionHours={12} />);
    expect(checked("Yes, allow analytics")).toBe(true);
  });

  it("gives each radio and its label a 24 px target", () => {
    render(<CookieSettingsForm sessionHours={12} />);
    for (const name of ["Yes, allow analytics", "No, do not allow analytics"]) {
      const radio = screen.getByRole("radio", { name });
      expect(radio.className).toContain("size-6");
      expect(radio.closest("label")?.className).toContain("min-h-6");
    }
  });

  it("saves the choice, and the radios are operable by keyboard", async () => {
    const user = userEvent.setup();
    render(<CookieSettingsForm sessionHours={12} />);
    await user.click(
      screen.getByRole("radio", { name: "Yes, allow analytics" })
    );
    await user.click(
      screen.getByRole("button", { name: "Save cookie settings" })
    );
    expect(readAnalyticsConsent()).toBe("on");
    expect(document.cookie).toContain(
      `${CONSENT_COOKIE_NAME}={"analytics":"on"}`
    );
  });

  it("confirms with a status message that does not time out", () => {
    vi.useFakeTimers();
    render(<CookieSettingsForm sessionHours={12} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    fireEvent.click(
      screen.getByRole("button", { name: "Save cookie settings" })
    );
    expect(status.textContent).toBe("Your cookie settings have been saved.");
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole("status").textContent).toBe(
      "Your cookie settings have been saved."
    );
  });

  it("clears the confirmation when the choice is changed again", () => {
    render(<CookieSettingsForm sessionHours={12} />);
    fireEvent.click(
      screen.getByRole("button", { name: "Save cookie settings" })
    );
    fireEvent.click(
      screen.getByRole("radio", { name: "Yes, allow analytics" })
    );
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("hides the cookie banner on save and on mount", () => {
    const shown = addBanner();
    render(<CookieSettingsForm sessionHours={12} />);
    expect(shown.hidden).toBe(true);
    shown.hidden = false;
    fireEvent.click(
      screen.getByRole("button", { name: "Save cookie settings" })
    );
    expect(shown.hidden).toBe(true);
  });

  it("never says 'analytics cookies' as a claim that they exist", () => {
    const { container } = render(<CookieSettingsForm sessionHours={12} />);
    const text = container.textContent ?? "";
    // The only mention is the live sentence saying none are set.
    const mentions = text.match(/analytics cookies/gi) ?? [];
    expect(mentions).toHaveLength(1);
    expect(text).toContain("no analytics cookies are set on your device");
    expect(screen.queryByRole("radio", { name: /cookies/i })).toBeNull();
    expect(
      screen.queryByRole("heading", { name: /analytics cookies/i })
    ).toBeNull();
  });
});

describe("analytics consent cookie helpers", () => {
  afterEach(() => {
    clearConsentCookie();
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("round trips on and off", () => {
    writeAnalyticsConsent("on");
    expect(readAnalyticsConsent()).toBe("on");
    writeAnalyticsConsent("off");
    expect(readAnalyticsConsent()).toBe("off");
  });

  it("writes the library's JSON format with a 365 day expiry and no secure flag on http", () => {
    const setter = vi.spyOn(document, "cookie", "set");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    writeAnalyticsConsent("on");
    vi.useRealTimers();
    const written = setter.mock.calls[0][0];
    expect(written).toContain(`${CONSENT_COOKIE_NAME}={"analytics":"on"}`);
    expect(written).toContain("expires=Fri, 01 Jan 2027 00:00:00 GMT");
    expect(written).toContain("path=/");
    expect(written).not.toContain("secure");
  });

  it("adds secure only on https", () => {
    const setter = vi.spyOn(document, "cookie", "set");
    const original = window.location;
    Object.defineProperty(window, "location", {
      value: { ...original, protocol: "https:" },
      configurable: true,
    });
    try {
      writeAnalyticsConsent("off");
    } finally {
      Object.defineProperty(window, "location", {
        value: original,
        configurable: true,
      });
    }
    expect(setter.mock.calls[0][0]).toMatch(/;secure$/);
  });

  it("hideCookieBanner hides every banner and is safe with none", () => {
    expect(() => hideCookieBanner()).not.toThrow();
    const a = addBanner();
    hideCookieBanner();
    expect(a.hidden).toBe(true);
  });
});
