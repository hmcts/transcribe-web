import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The root layout for a visitor with no session on a page that opens before
 * sign-in (D26): none of the providers that call the API may be mounted, since
 * the shared API client sends any 401 to sign-in.
 */
const { mounted, requestHeaders } = vi.hoisted(() => ({
  mounted: [] as string[],
  requestHeaders: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => requestHeaders.get(name) ?? null,
  }),
}));
vi.mock("next/font/google", () => ({ Inter: () => ({ className: "inter" }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/privacy" }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

const passthrough =
  (name: string) =>
  ({ children }: { children?: React.ReactNode }) => {
    mounted.push(name);
    return <>{children}</>;
  };
vi.mock("@/components/cookie-banner/cookie-banner", () => ({
  CookieBanner: passthrough("CookieBanner"),
}));
vi.mock("@/components/cookie-banner/cookie-manager-init", () => ({
  CookieManagerInit: passthrough("CookieManagerInit"),
}));
vi.mock("@/components/layout/header", () => ({
  default: passthrough("Header"),
}));
vi.mock("@/components/states/status-banners", () => ({
  StatusBanners: passthrough("StatusBanners"),
}));
vi.mock("@/providers/theme-provider", () => ({
  ThemeProvider: passthrough("ThemeProvider"),
}));
vi.mock("@/providers/access", () => ({
  AccessProvider: passthrough("AccessProvider"),
}));
vi.mock("@/providers/app-access-gate", () => ({
  AppAccessGate: passthrough("AppAccessGate"),
}));
vi.mock("@/providers/feedback", () => ({
  FeedbackProvider: passthrough("FeedbackProvider"),
}));
vi.mock("@/providers/jurisdiction", () => ({
  JurisdictionProvider: passthrough("JurisdictionProvider"),
}));
vi.mock("@/providers/page-view-tracker", () => ({
  default: passthrough("PageViewTracker"),
}));
vi.mock("@/providers/runtime-flags", () => ({
  RuntimeFlagsProvider: passthrough("RuntimeFlagsProvider"),
  // RedesignClass and ChromeFrame read the flag; off is the deploy default.
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/telemetry-bootstrap", () => ({
  default: passthrough("TelemetryBootstrap"),
}));
vi.mock("@/providers/transcripts", () => ({
  TranscriptsProvider: passthrough("TranscriptsProvider"),
}));
vi.mock("@/providers/user-settings", () => ({
  UserSettingsProvider: passthrough("UserSettingsProvider"),
}));

const API_PROVIDERS = [
  "AccessProvider",
  "RuntimeFlagsProvider",
  "UserSettingsProvider",
  "TelemetryBootstrap",
  "PageViewTracker",
  "AppAccessGate",
  "JurisdictionProvider",
  "TranscriptsProvider",
  "FeedbackProvider",
  "Header",
  // DIAAT-565a: reads the access state and the flag; the signed-out page has no use for it.
  "StatusBanners",
];

async function render() {
  const { default: RootLayout } = await import("@/app/layout");
  return renderToStaticMarkup(
    await RootLayout({ children: <h1>The page</h1> })
  );
}

describe("the root layout", () => {
  beforeEach(() => {
    mounted.length = 0;
    requestHeaders.clear();
    requestHeaders.set("x-nonce", "n");
  });
  afterEach(() => vi.unstubAllEnvs());

  describe("signed out (x-signed-out: 1)", () => {
    beforeEach(() => requestHeaders.set("x-signed-out", "1"));

    it("mounts no provider that calls the API, only the theme, the cookie manager and the banner", async () => {
      await render();
      for (const name of API_PROVIDERS)
        expect(mounted, name).not.toContain(name);
      expect(mounted).toEqual(
        expect.arrayContaining([
          "ThemeProvider",
          "CookieManagerInit",
          "CookieBanner",
        ])
      );
    });

    it("wraps the page in the public shell: one main, a sign-in link, a footer", async () => {
      const html = await render();
      expect(html.match(/<main/g)).toHaveLength(1);
      expect(html).toContain('id="main-content"');
      expect(html).toContain("The page");
      expect(html).toContain("Sign in");
      expect(html).toContain("<footer");
      expect(html).not.toContain("<header></header>");
    });

    it("links the accessibility statement only when its mode allows it", async () => {
      vi.stubEnv("ACCESSIBILITY_STATEMENT", "");
      expect(await render()).not.toContain("Accessibility statement");
      vi.stubEnv("ACCESSIBILITY_STATEMENT", "preview");
      expect(await render()).toContain("Accessibility statement");
    });
  });

  describe("signed in, or with the header absent", () => {
    it("mounts the whole tree, as before", async () => {
      await render();
      for (const name of API_PROVIDERS) expect(mounted, name).toContain(name);
    });

    // Documented, not hidden: a visitor whose session cookie is present but whose
    // server session has ended gets the signed-in layout, because the proxy only
    // sees the cookie. AccessProvider then meets a 401 and the shared API client
    // sends them to sign-in, as it does on every page today.
    it("treats a request the proxy did not mark as signed in, including a stale session cookie", async () => {
      requestHeaders.set("x-signed-out", "0");
      await render();
      expect(mounted).toContain("AccessProvider");
    });
  });
});
