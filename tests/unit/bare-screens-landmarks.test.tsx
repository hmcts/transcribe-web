import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessApiError } from "@/lib/access/api";
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneMain,
} from "../a11y/structure";
import { ME } from "../access-helpers";

// DIAAT-550b: the screens drawn before there is a working context (and the ones that stand in
// for the app while it loads) are one page like any other: exactly one main, which is the
// skip link's target, and no skip link of their own (app/layout.tsx renders the one, first in
// the body; a second would be a second Tab stop to the same place).

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: () => (
    <button type="button" aria-label="Theme">
      Theme
    </button>
  ),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));

const api = vi.hoisted(() => ({
  fetchMe: vi.fn(),
  fetchCurrentJurisdiction: vi.fn(),
  fetchPublicJurisdictions: vi.fn(),
  fetchMyAccessRequests: vi.fn(),
}));
vi.mock("@/lib/access/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/api")>()),
  ...api,
}));

import { apiClient } from "@/lib/api-client";
import { AccessProvider } from "@/providers/access";
import AccessGate from "@/providers/access-gate";
import { JurisdictionProvider } from "@/providers/jurisdiction";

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

const NEVER = new Promise<never>(() => undefined);

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  for (const fn of Object.values(api)) fn.mockReset();
  api.fetchPublicJurisdictions.mockResolvedValue([]);
  api.fetchMyAccessRequests.mockResolvedValue([]);
  // The screens drawn before a context read the redesign flag once (GET /api/flags).
  vi.mocked(apiClient.request).mockReset();
  vi.mocked(apiClient.request).mockResolvedValue({
    data: { dictation_enabled: true },
  });
  window.sessionStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function expectOnePageMain(container: HTMLElement) {
  expectOneMain(container);
  const main = container.querySelector("main") as HTMLElement;
  expect(main.id).toBe("main-content");
  expect(main.getAttribute("tabindex")).toBe("-1");
  expect(screen.queryByText("Skip to main content")).toBeNull();
  expect(container.querySelector('a[href="#main-content"]')).toBeNull();
  expectNoDuplicateIds(container);
  expectAccessibleNames(container);
  // The brand, the way out and the theme are in the header, not in the main.
  expect(main.querySelector("header")).toBeNull();
  expect(screen.getByRole("navigation", { name: "Account" })).toBeTruthy();
}

function renderAccess() {
  return render(
    <AccessProvider>
      <p>the app</p>
    </AccessProvider>
  );
}

describe("the bare screens: one main, no skip link", () => {
  it("loading who the user is", () => {
    api.fetchMe.mockReturnValue(NEVER);
    const { container } = renderAccess();
    expect(screen.getByText("Loading your access...")).toBeTruthy();
    expectOnePageMain(container);
  });

  it("could not load", async () => {
    api.fetchMe.mockRejectedValue(new AccessApiError("network"));
    const { container } = renderAccess();
    await screen.findByRole("button", { name: "Try again" });
    expectOnePageMain(container);
  });

  it("the account was deactivated", async () => {
    api.fetchMe.mockRejectedValue(
      new AccessApiError("deactivated", 403, "user_deactivated")
    );
    const { container } = renderAccess();
    await screen.findByRole("heading", {
      name: "Your account has been deactivated",
    });
    expectOnePageMain(container);
  });

  it("signing in", async () => {
    api.fetchMe.mockRejectedValue(new AccessApiError("no", 401));
    const { container } = renderAccess();
    await screen.findByText("Signing you in...");
    expectOnePageMain(container);
  });

  it("signing in as a persona, in local development", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEV_LOGIN", "true");
    api.fetchMe.mockRejectedValue(new AccessApiError("no", 401));
    const { container } = renderAccess();
    await screen.findByRole("heading", { name: "Sign in as a persona" });
    expectOnePageMain(container);
  });

  it("choosing where and as what to work", async () => {
    api.fetchMe.mockResolvedValue(ME.choose);
    // The picker reads the front-door flag once (usePreContextRedesign).
    vi.mocked(apiClient.request).mockResolvedValue({
      data: { dictation_enabled: true },
    } as never);
    const { container } = renderAccess();
    await screen.findByRole("heading", {
      name: "Choose where and as what you are working",
    });
    expectOnePageMain(container);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("the redesigned picker (redesign_front_door)", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    api.fetchMe.mockResolvedValue(ME.choose);
    vi.mocked(apiClient.request).mockResolvedValue({
      data: { dictation_enabled: true },
    } as never);
    const { container } = renderAccess();
    await screen.findByRole("heading", {
      name: "Where are you working today?",
    });
    expectOnePageMain(container);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("no access yet", async () => {
    api.fetchMe.mockResolvedValue(ME.noAccess);
    const { container } = renderAccess();
    await screen.findByRole("heading", {
      name: "You don't have access to BenchNotes yet",
    });
    expectOnePageMain(container);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("loading the jurisdiction", async () => {
    api.fetchMe.mockResolvedValue(ME.judge);
    api.fetchCurrentJurisdiction.mockReturnValue(NEVER);
    const { container } = render(
      <AccessProvider>
        <JurisdictionProvider>
          <p>the app</p>
        </JurisdictionProvider>
      </AccessProvider>
    );
    await screen.findByText("Loading your jurisdiction...");
    expectOnePageMain(container);
  });

  it("the jurisdiction could not load", async () => {
    api.fetchMe.mockResolvedValue(ME.judge);
    api.fetchCurrentJurisdiction.mockRejectedValue(new AccessApiError("down"));
    const { container } = render(
      <AccessProvider>
        <JurisdictionProvider>
          <p>the app</p>
        </JurisdictionProvider>
      </AccessProvider>
    );
    await screen.findByRole("heading", { name: "BenchNotes could not load" });
    expectOnePageMain(container);
  });

  it("verifying access", () => {
    vi.mocked(apiClient.request).mockReturnValue(NEVER);
    // The gate is inside the access provider in the app.
    api.fetchMe.mockResolvedValue(ME.judge);
    const { container } = render(
      <AccessProvider>
        <AccessGate>
          <p>the app</p>
        </AccessGate>
      </AccessProvider>
    );
    return screen
      .findByRole("heading", { name: "Access Verification" })
      .then(() => expectOnePageMain(container));
  });

  it("the page the gate lets through is not wrapped a second time", async () => {
    vi.mocked(apiClient.request).mockResolvedValue({
      data: { should_show_coming_soon: false, should_show_onboarding: false },
    });
    api.fetchMe.mockResolvedValue(ME.judge);
    const { container } = render(
      <AccessProvider>
        <AccessGate>
          <p>the app</p>
        </AccessGate>
      </AccessProvider>
    );
    await screen.findByText("the app");
    expect(container.querySelector("main")).toBeNull();
  });
});
