import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api-client", () => ({
  apiClient: {
    request: vi.fn(),
  },
}));

import { apiClient } from "@/lib/api-client";
import AccessGate from "@/providers/access-gate";
import { AppAccessGate } from "@/providers/app-access-gate";

describe("AccessGate", () => {
  it("shows access verification loading state initially", () => {
    vi.mocked(apiClient.request).mockReturnValue(
      new Promise((_resolve) => {
        /* never resolves */
      })
    );
    render(
      <AccessGate>
        <div>content</div>
      </AccessGate>
    );
    expect(screen.getByText("Access Verification")).toBeTruthy();
    expect(screen.queryByText("content")).toBeNull();
  });

  it("renders children when access is allowed", async () => {
    vi.mocked(apiClient.request).mockResolvedValue({
      data: {
        should_show_coming_soon: false,
        should_show_onboarding: false,
      },
    });

    render(
      <AccessGate>
        <div>protected content</div>
      </AccessGate>
    );
    await waitFor(() =>
      expect(screen.getByText("protected content")).toBeTruthy()
    );
  });

  it("shows redirecting state when coming-soon redirect is triggered", async () => {
    vi.mocked(apiClient.request).mockResolvedValue({
      data: {
        should_show_coming_soon: true,
        should_show_onboarding: false,
      },
    });

    // Simulate not being on /coming-soon
    Object.defineProperty(window, "location", {
      value: { pathname: "/", search: "", href: "/" },
      writable: true,
    });

    render(
      <AccessGate>
        <div>content</div>
      </AccessGate>
    );
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Redirecting" })).toBeTruthy()
    );
  });

  it("renders children on API error when already on coming-soon page", async () => {
    vi.mocked(apiClient.request).mockRejectedValue(new Error("Network error"));

    Object.defineProperty(window, "location", {
      value: { pathname: "/coming-soon", search: "", href: "/coming-soon" },
      writable: true,
    });

    render(
      <AccessGate>
        <div>fallback content</div>
      </AccessGate>
    );
    await waitFor(() =>
      expect(screen.getByText("fallback content")).toBeTruthy()
    );
  });
});

// DIAAT-565a (shell-18-states-core): under `redesign_shell` there is no "Access Verification" or
// "Redirecting" page, and a failed check is "could not load", not a trip to /coming-soon. The
// describe above keeps asserting today's behaviour with the flag off.
describe("AccessGate with redesign_shell on", () => {
  const at = (pathname: string) =>
    Object.defineProperty(window, "location", {
      value: { pathname, search: "", href: pathname },
      writable: true,
    });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("checking is a skeleton with a polite status, and no 'Access Verification'", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.mocked(apiClient.request).mockReturnValue(new Promise(() => undefined));
    at("/");
    render(
      <AccessGate>
        <div>content</div>
      </AccessGate>
    );

    expect(screen.getByRole("status").textContent).toBe("Loading BenchNotes…");
    expect(screen.queryByText("Access Verification")).toBeNull();
    expect(screen.queryByText("Verifying access...")).toBeNull();
    expect(screen.queryByText("content")).toBeNull();
  });

  it("an error from the onboarding check shows could not load, with Try again, and does not redirect", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.mocked(apiClient.request).mockRejectedValueOnce(
      new Error("Network error")
    );
    at("/hearings");
    render(
      <AccessGate>
        <div>protected content</div>
      </AccessGate>
    );

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "BenchNotes couldn’t load",
      })
    ).toBeTruthy();
    expect(window.location.href).toBe("/hearings");
    expect(screen.queryByText("protected content")).toBeNull();

    vi.mocked(apiClient.request).mockResolvedValue({
      data: { should_show_coming_soon: false, should_show_onboarding: false },
    });
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByText("protected content")).toBeTruthy()
    );
  });

  it("still redirects to /coming-soon when the API says so, drawing a skeleton meanwhile", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.mocked(apiClient.request).mockResolvedValue({
      data: { should_show_coming_soon: true, should_show_onboarding: false },
    });
    at("/");
    render(
      <AccessGate>
        <div>content</div>
      </AccessGate>
    );

    await waitFor(() => expect(window.location.href).toBe("/coming-soon"));
    expect(screen.queryByRole("heading", { name: "Redirecting" })).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading BenchNotes…");
  });

  it("lets /coming-soon render when the check fails there (it needs nothing from the API)", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.mocked(apiClient.request).mockRejectedValue(new Error("Network error"));
    at("/coming-soon");
    render(
      <AccessGate>
        <div>fallback content</div>
      </AccessGate>
    );
    await waitFor(() =>
      expect(screen.getByText("fallback content")).toBeTruthy()
    );
  });

  it("is not met by a user without app.access (AppAccessGate skips it)", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.mocked(apiClient.request).mockClear();
    // With no provider `useAccess` is the neutral value: nothing is permitted, as for a
    // system-only user with no jurisdiction.
    render(
      <AppAccessGate>
        <div>system page</div>
      </AppAccessGate>
    );
    expect(screen.getByText("system page")).toBeTruthy();
    expect(apiClient.request).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
