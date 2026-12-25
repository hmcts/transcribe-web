import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminToManage } from "@/components/manage/admin-to-manage";
import { useManageFlag } from "@/hooks/use-manage-flag";
import { apiClient } from "@/lib/api-client";
import { RuntimeFlagsProvider } from "@/providers/runtime-flags";
import { ME } from "../access-helpers";

// DIAAT-564: the live /admin read no flags before the Manage area. With redesign_manage off,
// or the flags API down, it must show the tabs and never wait for a read that cannot succeed.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", () => ({ useAccess: () => ({ me: ME.judge }) }));
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams("tab=approvals&request=abc"),
}));

const request = vi.mocked(apiClient.request);

function Probe() {
  const { enabled, loaded } = useManageFlag();
  return <p>{`${enabled ? "on" : "off"}, ${loaded ? "loaded" : "waiting"}`}</p>;
}

beforeEach(() => {
  request.mockReset();
  replace.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("useManageFlag", () => {
  it("waits for the first read", () => {
    request.mockReturnValue(new Promise(() => undefined));
    render(
      <RuntimeFlagsProvider>
        <Probe />
      </RuntimeFlagsProvider>
    );
    expect(screen.getByText("off, waiting")).toBeTruthy();
  });

  it("settles on the deploy default (off) when the first read fails", async () => {
    request.mockResolvedValue({ error: "Backend unavailable", status: 502 });
    render(
      <RuntimeFlagsProvider>
        <Probe />
      </RuntimeFlagsProvider>
    );
    expect(await screen.findByText("off, loaded")).toBeTruthy();
  });

  it("settles on the deploy default (on) when the first read fails and the deploy says on", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({ error: "Backend unavailable", status: 502 });
    render(
      <RuntimeFlagsProvider>
        <Probe />
      </RuntimeFlagsProvider>
    );
    expect(await screen.findByText("on, loaded")).toBeTruthy();
  });
});

describe("/admin when the flags cannot be read", () => {
  const admin = () =>
    render(
      <RuntimeFlagsProvider>
        <AdminToManage>
          <p>the old tabs</p>
        </AdminToManage>
      </RuntimeFlagsProvider>
    );

  it("shows the Admin tabs, not Loading… for ever, when the first read fails", async () => {
    request.mockResolvedValue({ error: "Backend unavailable", status: 502 });
    admin();
    expect(screen.queryByText("the old tabs")).toBeNull();
    expect(await screen.findByText("the old tabs")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("goes to Manage, never showing the tabs, once the first read says on", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_manage: true },
    });
    admin();
    expect(screen.queryByText("the old tabs")).toBeNull();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/manage/requests/abc")
    );
    expect(screen.queryByText("the old tabs")).toBeNull();
  });
});
