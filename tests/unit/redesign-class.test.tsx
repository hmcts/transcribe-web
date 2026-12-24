import { render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RedesignClass } from "@/components/shell/redesign-class";
import { apiClient } from "@/lib/api-client";
import { RuntimeFlagsProvider } from "@/providers/runtime-flags";
import { ME } from "../access-helpers";

// DIAAT-547: `bn` on <html> follows the redesign_shell flag. app/layout.tsx renders
// it from the deploy default; RedesignClass switches it when the runtime flag differs.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", () => ({ useAccess: () => ({ me: ME.judge }) }));
const request = vi.mocked(apiClient.request);

const hasBn = () => document.documentElement.classList.contains("bn");
const mount = () =>
  render(
    <RuntimeFlagsProvider>
      <RedesignClass />
    </RuntimeFlagsProvider>
  );

beforeEach(() => request.mockReset());
afterEach(() => {
  vi.unstubAllEnvs();
  document.documentElement.className = "";
});

describe("RedesignClass", () => {
  it("renders nothing", () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    const { container } = mount();
    expect(container.innerHTML).toBe("");
  });

  it("leaves <html> without bn when no flag is set anywhere", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mount();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(hasBn()).toBe(false);
  });

  it("adds bn when the API says redesign_shell is on and the default is off", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: true },
    });
    mount();
    await waitFor(() => expect(hasBn()).toBe(true));
  });

  it("removes bn when the API says it is off and the server rendered it from the default", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    document.documentElement.classList.add("bn");
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: false },
    });
    mount();
    expect(hasBn()).toBe(true);
    await waitFor(() => expect(hasBn()).toBe(false));
  });

  it("keeps bn from the default when the flags cannot be read", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    document.documentElement.classList.add("bn");
    request.mockResolvedValue({ error: "down", status: 503 });
    mount();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(hasBn()).toBe(true);
  });

  it("follows a later change and leaves other classes (next-themes') alone", async () => {
    document.documentElement.classList.add("dark");
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_shell: true },
    });
    mount();
    await waitFor(() => expect(hasBn()).toBe(true));

    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: false },
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(hasBn()).toBe(false));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
