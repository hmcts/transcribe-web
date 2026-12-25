import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminToManage } from "@/components/manage/admin-to-manage";
import { ManageFlagGate } from "@/components/manage/manage-flag-gate";
import {
  MANAGE_OFF_ARRIVAL,
  MANAGE_UNKNOWN_ARRIVAL,
} from "@/lib/manage/flag-names";
import { takeFlash } from "@/lib/manage/flash";

// DIAAT-547: no lockout. The Manage pages exist only while the redesign is on, the Admin tabs only while it is
// off, and the redesign switch is on both. /manage/flags with the redesign off goes to the Feature flags tab of
// Admin; /admin?tab=feature-flags with it on goes to /manage/flags. The two never send a person back and forth.

let flag = { enabled: true, loaded: true, known: true };
let pathname = "/manage/flags";
let search = "tab=feature-flags";
const replace = vi.fn();
vi.mock("@/hooks/use-manage-flag", () => ({ useManageFlag: () => flag }));
vi.mock("@/hooks/use-legacy-redirect", () => ({
  focusMainWhenArrived: vi.fn(),
}));
vi.mock("next/navigation", async () => {
  const actual =
    await vi.importActual<typeof import("next/navigation")>("next/navigation");
  return {
    ...actual,
    notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
    },
    useRouter: () => ({ replace, push: vi.fn() }),
    usePathname: () => pathname,
    useSearchParams: () => new URLSearchParams(search),
  };
});

beforeEach(() => {
  flag = { enabled: true, loaded: true, known: true };
  pathname = "/manage/flags";
  search = "tab=feature-flags";
  replace.mockReset();
  takeFlash("");
});

const gate = () =>
  render(
    <ManageFlagGate>
      <p>the Manage page</p>
    </ManageFlagGate>
  );
const admin = () =>
  render(
    <AdminToManage>
      <p>the Admin tabs</p>
    </AdminToManage>
  );

describe("/manage/flags", () => {
  it("shows the page with the redesign on", () => {
    gate();
    expect(screen.getByText("the Manage page")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("with the redesign off goes to the Feature flags tab of Admin, once, with a message, and never shows not-found or a blank", async () => {
    flag = { enabled: false, loaded: true, known: true };
    const { rerender } = gate();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin?tab=feature-flags")
    );
    expect(screen.getByRole("status").textContent).toBe("Opening Admin…");
    rerender(
      <ManageFlagGate>
        <p>the Manage page</p>
      </ManageFlagGate>
    );
    expect(replace).toHaveBeenCalledTimes(1);
    expect(takeFlash("/admin?tab=feature-flags")).toBe(MANAGE_OFF_ARRIVAL);
    expect(screen.queryByText("the Manage page")).toBeNull();
  });

  it("does not say the redesign is off when the flags could not be read", async () => {
    flag = { enabled: false, loaded: true, known: false };
    gate();
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/admin?tab=feature-flags")
    );
    expect(takeFlash("/admin?tab=feature-flags")).toBe(MANAGE_UNKNOWN_ARRIVAL);
    expect(MANAGE_UNKNOWN_ARRIVAL).not.toMatch(/is (now )?off/);
  });

  it("waits until the flags have been read, and sends nobody anywhere before that", () => {
    flag = { enabled: false, loaded: false, known: false };
    gate();
    expect(screen.getByRole("status").textContent).toBe("Loading Manage…");
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("any other /manage address with the redesign off", () => {
  it.each([
    "/manage",
    "/manage/people",
    "/manage/flags/extra",
  ])("%s is not found, as before", (path) => {
    flag = { enabled: false, loaded: true, known: true };
    pathname = path;
    expect(() => gate()).toThrow("NEXT_NOT_FOUND");
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("/admin", () => {
  it("with the redesign off shows the Admin tabs", () => {
    flag = { enabled: false, loaded: true, known: true };
    admin();
    expect(screen.getByText("the Admin tabs")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("with the redesign on lands on the Feature flags page of Manage, where the switch is, for the tab address", async () => {
    admin();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/manage/flags"));
  });

  it("with the redesign on and no tab lands on Manage, whose menu has Feature flags", async () => {
    search = "";
    admin();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/manage"));
  });
});

describe("the two never send a person round in a circle", () => {
  it.each([
    true,
    false,
  ])("with the redesign %s, at most one of them moves, and the one that moves ends where the other stays", (enabled) => {
    flag = { enabled, loaded: true, known: true };
    pathname = "/manage/flags";
    const g = gate();
    const goesFromManage = replace.mock.calls.map(([to]) => to);
    g.unmount();
    replace.mockReset();
    search = "tab=feature-flags";
    admin();
    const goesFromAdmin = replace.mock.calls.map(([to]) => to);
    // On: Manage stays, Admin goes to Manage. Off: Manage goes to Admin, Admin stays.
    expect(goesFromManage.length === 0).toBe(enabled);
    expect(goesFromAdmin.length === 0).toBe(!enabled);
  });
});
