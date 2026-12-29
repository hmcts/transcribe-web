import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import { FeatureFlagsPage } from "@/components/manage/feature-flags-page";
import { ManageFlagGate } from "@/components/manage/manage-flag-gate";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  MANAGE_OFF_ARRIVAL,
  MANAGE_UNKNOWN_ARRIVAL,
  REDESIGN_OFF_ARRIVAL,
  REDESIGN_ON_ARRIVAL,
} from "@/lib/manage/flag-names";
import { takeFlash } from "@/lib/manage/flash";
import { RuntimeFlagsProvider } from "@/providers/runtime-flags";
import { ME } from "../access-helpers";
import { DT } from "../jurisdiction-helpers";

// DIAAT-547: turning the redesign on and off, end to end: the real flags provider, admin page, Manage gate
// and both Feature flags screens. Only the API and the router are stand-ins, and the router does what
// Next does with two navigations in one go: the last one wins.

const nav = vi.hoisted(() => {
  let url = "/";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const visited: string[] = [];
  const open = (to: string) => {
    url = to;
    window.history.replaceState(null, "", to);
    for (const listener of listeners) listener();
  };
  const go = (to: string) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      visited.push(to);
      open(to);
    }, 5);
  };
  const router = { push: go, replace: go };
  return {
    visited,
    open,
    router,
    url: () => url,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
const useUrl = () => useSyncExternalStore(nav.subscribe, nav.url);

vi.mock("next/navigation", async () => ({
  ...(await vi.importActual<typeof import("next/navigation")>(
    "next/navigation"
  )),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => nav.router,
  usePathname: () => useUrl().split("?")[0],
  useSearchParams: () => new URLSearchParams(useUrl().split("?")[1] ?? ""),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => ME.sysadminOnly)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(DT),
}));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => <p>Jurisdictions panel</p>,
}));
vi.mock("@/components/admin/user-accounts-panel", () => ({
  UserAccountsPanel: () => <p>User accounts panel</p>,
}));

const request = vi.mocked(apiClient.request);
const NAME = "The redesign (all screens)";

/** An API whose list is right at once, and whose `/flags` may be slow to follow, or may fail. */
function serve(
  redesign: boolean,
  { flags = "stale" }: { flags?: "stale" | "failing" } = {}
) {
  let stored = redesign;
  const list = () => ({
    data: {
      flags: [
        {
          name: "redesign",
          value: stored,
          description: "",
          updated_at: null,
          updated_by: null,
        },
      ],
    },
  });
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      if (endpoint === "/admin/feature-flags") return list();
      if (endpoint === "/admin/feature-flags/redesign") {
        stored = JSON.parse(String(options?.body)).value;
        return list();
      }
      if (endpoint === "/flags") {
        return flags === "failing"
          ? { error: "Failed to fetch" }
          : {
              data: {
                dictation_enabled: true,
                redesign,
                redesign_manage: redesign,
              },
            };
      }
      throw new Error(`Unexpected ${options?.method ?? "GET"} ${endpoint}`);
    }
  );
}

function Pages() {
  const path = useUrl().split("?")[0];
  if (path === "/admin") return <AdminPage />;
  if (path.startsWith("/manage")) {
    return (
      <ManageFlagGate>
        {path === "/manage/flags" ? (
          <FeatureFlagsPage />
        ) : (
          <h1>Manage page {path}</h1>
        )}
      </ManageFlagGate>
    );
  }
  return <h1>Another page</h1>;
}

function start(at: string) {
  nav.open(at);
  render(
    <StrictMode>
      <RuntimeFlagsProvider>
        <main id="main-content">
          <Pages />
        </main>
      </RuntimeFlagsProvider>
    </StrictMode>
  );
}

async function turn(to: "on" | "off") {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("switch", { name: NAME }));
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", {
      name: `Turn ${to}`,
    })
  );
}
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
const said = (words: string) =>
  screen.getAllByRole("status").some((el) => el.textContent === words);

beforeEach(() => {
  request.mockReset();
  nav.visited.length = 0;
  takeFlash("");
});

describe("turning the redesign on in Admin", () => {
  it.each([
    ["/admin, with the tab clicked", "/admin", true],
    ["/admin?tab=feature-flags", "/admin?tab=feature-flags", false],
    [
      "another tab's address, with the tab clicked",
      "/admin?tab=user-accounts",
      true,
    ],
  ])("from %s lands on the Feature flags page of Manage, in one move, and says it is on", async (_, at, click) => {
    serve(false);
    start(at);
    if (click) {
      await userEvent
        .setup()
        .click(await screen.findByRole("tab", { name: "Feature flags" }));
      expect(nav.url()).toBe(at); // a tab does not change the address
    }
    await turn("on");
    await settle();
    expect(nav.url()).toBe("/manage/flags");
    expect(nav.visited).toEqual(["/manage/flags"]);
    expect(said(REDESIGN_ON_ARRIVAL)).toBe(true);
    const sw = await screen.findByRole("switch", { name: NAME });
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  it("and a later visit to plain /admin is an ordinary visit: to the Manage start page, with no message", async () => {
    serve(false);
    start("/admin?tab=feature-flags");
    await turn("on");
    await settle();
    act(() => nav.open("/admin"));
    await settle();
    expect(nav.url()).toBe("/manage");
    act(() => nav.open("/manage/flags"));
    await settle();
    expect(said(REDESIGN_ON_ARRIVAL)).toBe(false);
  });
});

describe("turning the redesign off on Manage", () => {
  it("lands on the Feature flags tab of Admin, in one move, and says it is now off", async () => {
    serve(true);
    start("/manage/flags");
    await turn("off");
    await settle();
    expect(nav.visited).toEqual(["/admin?tab=feature-flags"]);
    expect(said(REDESIGN_OFF_ARRIVAL)).toBe(true);
    const sw = await screen.findByRole("switch", { name: NAME });
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("when the person opened another Manage page before it was saved, they still get to the switch, not to not-found", async () => {
    serve(true);
    const base = request.getMockImplementation() as typeof apiClient.request;
    let finish: () => void = () => undefined;
    request.mockImplementation(async (endpoint, options) => {
      if (options?.method === "PUT") {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      }
      return base(endpoint, options);
    });
    start("/manage/flags");
    await turn("off");
    act(() => nav.open("/manage/people"));
    await screen.findByText("Manage page /manage/people");
    await act(async () => finish());
    await settle();
    expect(nav.visited).toEqual(["/admin?tab=feature-flags"]);
    expect(said(REDESIGN_OFF_ARRIVAL)).toBe(true);
  });

  it("when the person left Manage before it was saved, nobody moves them and no message is left", async () => {
    serve(true);
    const base = request.getMockImplementation() as typeof apiClient.request;
    let finish: () => void = () => undefined;
    request.mockImplementation(async (endpoint, options) => {
      if (options?.method === "PUT") {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      }
      return base(endpoint, options);
    });
    start("/manage/flags");
    await turn("off");
    act(() => nav.open("/hearings"));
    await act(async () => finish());
    await settle();
    expect(nav.url()).toBe("/hearings");
    // Then a direct visit is a direct visit.
    act(() => nav.open("/manage/flags"));
    await settle();
    expect(nav.url()).toBe("/admin?tab=feature-flags");
    expect(said(MANAGE_OFF_ARRIVAL)).toBe(true);
  });
});

describe("when the flags have never been read", () => {
  it("turning it on in Admin still goes to Manage and stays there, with the right message", async () => {
    serve(false, { flags: "failing" });
    start("/admin?tab=feature-flags");
    await turn("on");
    await settle();
    expect(nav.visited).toEqual(["/manage/flags"]);
    expect(said(REDESIGN_ON_ARRIVAL)).toBe(true);
  });

  it("a direct visit to /manage/flags does not say that the redesign is off", async () => {
    serve(true, { flags: "failing" });
    start("/manage/flags");
    await waitFor(() => expect(nav.url()).toBe("/admin?tab=feature-flags"));
    await settle();
    expect(said(MANAGE_UNKNOWN_ARRIVAL)).toBe(true);
    expect(said(MANAGE_OFF_ARRIVAL)).toBe(false);
  });
});
