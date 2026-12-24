import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import { FeatureFlagsPanel } from "@/components/admin/feature-flags-panel";
import type { MeResponse } from "@/lib/access/types";
import type { FeatureFlag } from "@/lib/admin-feature-flags-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { setFlash, takeFlash } from "@/lib/manage/flash";
import { REDESIGN_OFF_ARRIVAL } from "@/lib/manage/flag-names";
import { ME } from "../access-helpers";
import { DT } from "../jurisdiction-helpers";

// DIAAT-392: Admin > Feature flags, for feature_flags.manage.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin",
}));
vi.mock("@/hooks/use-legacy-redirect", () => ({
  focusMainWhenArrived: vi.fn(),
}));
const pinRedesign = vi.fn();
const reload = vi.fn();
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useRuntimeFlags: () => ({ reload, pinRedesign }),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.sysadminOnly;
// DIAAT-564: /admin shows the tabs once the runtime flags have been read and redesign_manage is off.
vi.mock("@/hooks/use-manage-flag", () => ({
  useManageFlag: () => ({ enabled: false, loaded: true }),
}));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(DT),
}));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => <div>Jurisdictions panel</div>,
}));
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

const dictation = (value: boolean, over: Partial<FeatureFlag> = {}): FeatureFlag => ({
  name: "dictation_enabled",
  value,
  description: "Live dictation",
  updated_at: null,
  updated_by: null,
  ...over,
});

function serve(initial: FeatureFlag[] = [dictation(true)]) {
  let flags = initial;
  request.mockImplementation(async (endpoint: string, options?: RequestInit) => {
    const method = options?.method ?? "GET";
    if (endpoint === "/admin/feature-flags") return { data: { flags } };
    if (endpoint === "/admin/feature-flags/dictation_enabled" && method === "PUT") {
      const { value } = JSON.parse(String(options?.body));
      flags = [dictation(value, { updated_at: "2026-11-05T12:00:00Z", updated_by: "oleg@example.test" })];
      return { data: { flags } };
    }
    if (endpoint === "/flags") return { data: { dictation_enabled: true } };
    throw new Error(`Unexpected ${method} ${endpoint}`);
  });
}

beforeEach(() => {
  persona = ME.sysadminOnly;
  request.mockReset();
  push.mockReset();
  pinRedesign.mockReset();
  reload.mockReset();
  takeFlash("");
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("Feature flags", () => {
  it("lists each flag with what it does and its state", async () => {
    serve([dictation(true, { updated_at: "2026-11-05T12:00:00Z", updated_by: "oleg@example.test" })]);
    render(<FeatureFlagsPanel />);

    expect(await screen.findByText("dictation_enabled")).toBeTruthy();
    expect(screen.getByText("Live dictation")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "dictation_enabled" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/by oleg@example.test/)).toBeTruthy();
  });

  it("switches a flag with PUT {value}, and shows what the API now has", async () => {
    serve();
    const user = userEvent.setup();
    render(<FeatureFlagsPanel />);

    await user.click(await screen.findByRole("switch", { name: "dictation_enabled" }));

    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "dictation_enabled" }).getAttribute("aria-checked")).toBe("false")
    );
    const put = request.mock.calls.find(([, o]) => o?.method === "PUT");
    expect(put?.[0]).toBe("/admin/feature-flags/dictation_enabled");
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ value: false });
    expect(toast.success).toHaveBeenCalledWith("dictation_enabled is now off");
  });

  it("leaves the switch where the API has it, and says why, when a change is refused", async () => {
    serve();
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) =>
      options?.method === "PUT" ? { error: "Needs feature_flags.manage", status: 403 } : base(endpoint, options)
    );
    const user = userEvent.setup();
    render(<FeatureFlagsPanel />);

    await user.click(await screen.findByRole("switch", { name: "dictation_enabled" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Needs feature_flags.manage"));
    expect(screen.getByRole("switch", { name: "dictation_enabled" }).getAttribute("aria-checked")).toBe("true");
  });

  it("offers a retry when the flags cannot be loaded", async () => {
    serve();
    request.mockResolvedValueOnce({ error: "Unavailable", status: 503 });
    const user = userEvent.setup();
    render(<FeatureFlagsPanel />);

    expect(await screen.findByText("Unavailable")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("dictation_enabled")).toBeTruthy();
  });
});

describe("a flag that is on but has no effect (DIAAT-433)", () => {
  const asyncPrep = (value: boolean): FeatureFlag => ({
    name: "async_upload_preparation",
    value,
    description: "Prepare uploads in the background",
    updated_at: null,
    updated_by: null,
    requires: [],
    in_effect: value,
  });
  const longRecordings = (value: boolean, asyncOn: boolean): FeatureFlag => ({
    name: "long_recordings_enabled",
    value,
    description: "Recordings over 4 hours",
    updated_at: null,
    updated_by: null,
    requires: ["async_upload_preparation"],
    in_effect: value && asyncOn,
  });

  function serveDependency(asyncOn: boolean, longOn = true) {
    let flags = [asyncPrep(asyncOn), longRecordings(longOn, asyncOn)];
    request.mockImplementation(async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/feature-flags") return { data: { flags } };
      if (endpoint === "/admin/feature-flags/async_upload_preparation" && method === "PUT") {
        const { value } = JSON.parse(String(options?.body));
        flags = [asyncPrep(value), longRecordings(longOn, value)];
        return { data: { flags } };
      }
      if (endpoint === "/flags") return { data: {} };
      throw new Error(`Unexpected ${method} ${endpoint}`);
    });
  }

  const note = /No effect until async_upload_preparation is turned on\./;

  it("says which required flag is off, and describes the switch with it", async () => {
    serveDependency(false);
    render(<FeatureFlagsPanel />);

    const shown = await screen.findByText(note);
    expect(
      screen.getByRole("switch", { name: "long_recordings_enabled" }).getAttribute("aria-describedby")
    ).toBe(shown.id);
    expect(screen.getAllByText(/No effect/)).toHaveLength(1);
  });

  it("says nothing when the flag takes effect", async () => {
    serveDependency(true);
    render(<FeatureFlagsPanel />);

    await screen.findByText("long_recordings_enabled");
    expect(screen.queryByText(/No effect/)).toBeNull();
  });

  it("says nothing when the flag is off", async () => {
    serveDependency(false, false);
    render(<FeatureFlagsPanel />);

    await screen.findByText("long_recordings_enabled");
    expect(screen.queryByText(/No effect/)).toBeNull();
  });

  it("says nothing when the API does not send the new fields", async () => {
    serve([dictation(true)]);
    render(<FeatureFlagsPanel />);

    await screen.findByText("dictation_enabled");
    expect(screen.queryByText(/No effect/)).toBeNull();
  });

  it("gives a general note when the API does not say which flags it requires", async () => {
    serve([dictation(true, { in_effect: false })]);
    render(<FeatureFlagsPanel />);

    expect(await screen.findByText("No effect: a flag it depends on is off.")).toBeTruthy();
  });

  it("drops the note once the required flag is turned on", async () => {
    serveDependency(false);
    const user = userEvent.setup();
    render(<FeatureFlagsPanel />);

    await screen.findByText(note);
    await user.click(screen.getByRole("switch", { name: "async_upload_preparation" }));

    await waitFor(() => expect(screen.queryByText(/No effect/)).toBeNull());
  });
});

describe("the template flags (DIAAT-563)", () => {
  const templateFlags = (redesign: boolean, versioning: boolean): FeatureFlag[] => [
    {
      name: "templates_redesign",
      value: redesign,
      description: "Use the redesigned Templates pages in Admin",
      updated_at: null,
      updated_by: null,
      requires: [],
      in_effect: redesign,
    },
    {
      name: "template_versioning",
      value: versioning,
      description: "Changing a live template makes a new version in draft",
      updated_at: null,
      updated_by: null,
      requires: ["templates_redesign"],
      in_effect: versioning && redesign,
    },
  ];

  it("says template_versioning has no effect until templates_redesign is on, with no web change for the names", async () => {
    serve(templateFlags(false, true));
    render(<FeatureFlagsPanel />);

    const shown = await screen.findByText("No effect until templates_redesign is turned on.");
    expect(
      screen.getByRole("switch", { name: "template_versioning" }).getAttribute("aria-describedby")
    ).toBe(shown.id);
    expect(screen.getByRole("switch", { name: "templates_redesign" })).toBeTruthy();
    expect(screen.getAllByText(/No effect/)).toHaveLength(1);
  });

  it("says nothing when both are on, or when versioning is off", async () => {
    serve(templateFlags(true, true));
    const { unmount } = render(<FeatureFlagsPanel />);
    await screen.findByText("template_versioning");
    expect(screen.queryByText(/No effect/)).toBeNull();
    unmount();

    serve(templateFlags(false, false));
    render(<FeatureFlagsPanel />);
    await screen.findByText("template_versioning");
    expect(screen.queryByText(/No effect/)).toBeNull();
  });
});

describe("the Feature flags tab", () => {
  it("is there for feature_flags.manage and for nobody else", async () => {
    serve();
    const tabsFor = async (me: MeResponse) => {
      persona = me;
      const { unmount } = render(<AdminPage />);
      const names = (await screen.findAllByRole("tab")).map((t) => t.textContent?.trim());
      unmount();
      return names;
    };

    expect(await tabsFor(ME.sysadminOnly)).toContain("Feature flags");
    request.mockClear();
    for (const other of [ME.jurisdictionAdministrator, ME.jurisdictionSuperAdministrator, ME.legalTextManager]) {
      expect(await tabsFor(other)).not.toContain("Feature flags");
    }
    // A role without the permission never asks for the flags.
    expect(request.mock.calls.some(([e]) => String(e).startsWith("/admin/feature-flags"))).toBe(false);
  });

  it("opens the working Feature flags panel", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(await screen.findByRole("tab", { name: "Feature flags" }));

    expect(
      (
        await screen.findByRole("switch", { name: "dictation_enabled" })
      ).getAttribute("aria-checked")
    ).toBe("true");
    expect(screen.getByText("Live dictation")).toBeTruthy();
    expect(request).toHaveBeenCalledWith("/admin/feature-flags", {
      method: "GET",
      cache: "no-store",
    });
  });
});

// DIAAT-547: the "Redesign" section of the live panel: the one redesign switch, then the other flags.
describe("the Redesign section (DIAAT-547)", () => {
  const NAME = "The redesign (all screens)";
  const f = (name: string, value: boolean, over: Partial<FeatureFlag> = {}): FeatureFlag => ({
    name,
    value,
    description: `About ${name}`,
    updated_at: null,
    updated_by: null,
    ...over,
  });
  const SIXTEEN_NAMES = [
    "redesign_shell",
    "redesign_front_door",
    "redesign_hearings",
    "redesign_today",
    "redesign_add_recording",
    "redesign_new_hearing",
    "redesign_manage",
    "hearing_workspace",
    "templates_redesign",
    "hearing_records",
    "union_roles",
    "hearing_draft_routes",
    "transcript_export",
    "decision_tab",
    "hearing_assistant",
    "template_versioning",
  ];
  const all = (redesign: boolean) => [
    f("dictation_enabled", true),
    f("multi_day_hearings", false),
    f("redesign", redesign, { description: "The redesign of BenchNotes." }),
  ];
  function serveAll(initial: FeatureFlag[]) {
    let flags = initial;
    request.mockImplementation(async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/feature-flags") return { data: { flags } };
      const put = /^\/admin\/feature-flags\/(.+)$/.exec(endpoint);
      if (put && method === "PUT") {
        const { value } = JSON.parse(String(options?.body));
        flags = flags.map((x) => (x.name === put[1] ? { ...x, value } : x));
        return { data: { flags } };
      }
      if (endpoint === "/flags") return { data: { dictation_enabled: true } };
      throw new Error(`Unexpected ${method} ${endpoint}`);
    });
  }
  const puts = () => request.mock.calls.filter(([, o]) => o?.method === "PUT");

  it("puts a Redesign section first with the one switch, then Other feature flags with the rest under their keys", async () => {
    serveAll(all(false));
    render(<FeatureFlagsPanel />);
    const heading = await screen.findByRole("heading", { level: 3, name: "Redesign" });
    const list = screen.getByRole("list", { name: "Redesign" });
    expect(heading.closest("section")?.contains(list)).toBe(true);
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(within(list).getByRole("heading", { level: 4, name: NAME })).toBeTruthy();
    expect(within(list).getByText("redesign")).toBeTruthy();
    expect(within(list).getByText("The redesign of BenchNotes.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: NAME }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("switch", { name: NAME }).className).toMatch(/\bh-6\b/);
    expect(screen.getByRole("heading", { level: 3, name: "Other feature flags" })).toBeTruthy();
    const others = screen.getByRole("list", { name: "Other feature flags" });
    expect(within(others).getAllByRole("listitem")).toHaveLength(2);
    expect(within(others).getByRole("switch", { name: "dictation_enabled" })).toBeTruthy();
  });

  it("shows exactly one redesign switch and none of the 16 pieces", async () => {
    serveAll(all(true));
    render(<FeatureFlagsPanel />);
    await screen.findByText("dictation_enabled");
    expect(screen.getAllByRole("switch")).toHaveLength(3);
    expect(screen.getAllByRole("switch", { name: /redesign/i })).toHaveLength(1);
    for (const name of SIXTEEN_NAMES) expect(screen.queryByText(name)).toBeNull();
    expect(screen.queryByText(/old version/i)).toBeNull();
  });

  it("is the one flat list it was when the API does not list the redesign switch", async () => {
    serveAll([f("dictation_enabled", true), f("multi_day_hearings", false)]);
    render(<FeatureFlagsPanel />);
    await screen.findByText("multi_day_hearings");
    expect(screen.queryByRole("heading", { name: "Redesign" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Other feature flags" })).toBeNull();
    expect(screen.getAllByRole("list")).toHaveLength(1);
  });

  it("asks before turning it on, saying what it does to every user, and Cancel changes nothing", async () => {
    const user = userEvent.setup();
    serveAll(all(false));
    render(<FeatureFlagsPanel />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(`Turn on “${NAME}”?`)).toBeTruthy();
    expect(within(dialog).getByText(/every user in every jurisdiction: everyone gets the redesigned screens/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(puts()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("turned ON here: saves it, pins the new value, and reads the flags again; the gate around the page makes the move (redesign-switch-journey.test.tsx)", async () => {
    const user = userEvent.setup();
    serveAll(all(false));
    render(<FeatureFlagsPanel />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(pinRedesign).toHaveBeenCalledWith(true));
    expect(puts()).toHaveLength(1);
    expect(puts()[0][0]).toBe("/admin/feature-flags/redesign");
    expect(JSON.parse(String(puts()[0][1]?.body))).toEqual({ value: true });
    expect(reload).toHaveBeenCalled();
    // A second move from here would race the gate's.
    expect(push).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith("The redesign is now on. Everyone gets the redesigned screens.");
  });

  it("turned OFF here (the panel showed a stale state): stays and says so, with no move", async () => {
    const user = userEvent.setup();
    serveAll(all(true));
    render(<FeatureFlagsPanel />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(/Nothing saved is deleted/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Turn off" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "The redesign is now off. Everyone gets the app as it was before; nothing saved was deleted."
      )
    );
    expect(pinRedesign).toHaveBeenCalledWith(false);
    expect(push).not.toHaveBeenCalled();
  });

  it("on a failed save it stays put, pins nothing, goes nowhere and says why", async () => {
    const user = userEvent.setup();
    serveAll(all(false));
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) =>
      options?.method === "PUT" ? { error: "Needs feature_flags.manage", status: 403 } : base(endpoint, options)
    );
    render(<FeatureFlagsPanel />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Needs feature_flags.manage"));
    expect(push).not.toHaveBeenCalled();
    expect(pinRedesign).not.toHaveBeenCalled();
    expect(takeFlash("/admin?tab=feature-flags")).toBeNull();
    expect(screen.getByRole("switch", { name: NAME }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getAllByRole("status").some((s) => s.textContent === "Needs feature_flags.manage")).toBe(true);
  });

  it("another flag is switched as before, with its key in the message, and no confirm, pin or move", async () => {
    const user = userEvent.setup();
    serveAll(all(true));
    render(<FeatureFlagsPanel />);
    await user.click(await screen.findByRole("switch", { name: "dictation_enabled" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("dictation_enabled is now off"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(pinRedesign).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it("shows the message left by the page that sent the person here (the redesign was turned off on Manage)", async () => {
    setFlash(REDESIGN_OFF_ARRIVAL, "/admin?tab=feature-flags");
    serveAll(all(false));
    render(<FeatureFlagsPanel />);
    await screen.findByText("dictation_enabled");
    expect(screen.getAllByRole("status").some((s) => s.textContent === REDESIGN_OFF_ARRIVAL)).toBe(true);
    expect(takeFlash("/admin?tab=feature-flags")).toBeNull();
  });
});
