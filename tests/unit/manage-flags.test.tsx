import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FeatureFlagsPage } from "@/components/manage/feature-flags-page";
import type { FeatureFlag } from "@/lib/admin-feature-flags-api";
import { apiClient } from "@/lib/api-client";
import { dependencyNote, REDESIGN_ON_ARRIVAL } from "@/lib/manage/flag-names";
import { setFlash, takeFlash } from "@/lib/manage/flash";

// DIAAT-564 M-13, S-6.13, DIAAT-392, DIAAT-433: Manage > Feature flags.

const reload = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
const pinRedesign = vi.fn();
vi.mock("@/providers/runtime-flags", () => ({
  useRuntimeFlags: () => ({ reload, pinRedesign }),
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock("@/hooks/use-legacy-redirect", () => ({
  focusMainWhenArrived: vi.fn(),
}));

import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

const flag = (
  name: string,
  value: boolean,
  over: Partial<FeatureFlag> = {}
): FeatureFlag => ({
  name,
  value,
  description: `About ${name}`,
  updated_at: null,
  updated_by: null,
  ...over,
});

function serve(initial: FeatureFlag[]) {
  let flags = initial;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/feature-flags") return { data: { flags } };
      const put = /^\/admin\/feature-flags\/(.+)$/.exec(endpoint);
      if (put && method === "PUT") {
        const { value } = JSON.parse(String(options?.body));
        flags = flags.map((f) =>
          f.name === put[1]
            ? {
                ...f,
                value,
                updated_at: "2026-11-05T12:00:00Z",
                updated_by: "oleg@example.test",
              }
            : f
        );
        return { data: { flags } };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const puts = () => request.mock.calls.filter(([, o]) => o?.method === "PUT");

beforeEach(() => {
  request.mockReset();
  reload.mockReset();
  pinRedesign.mockReset();
  push.mockReset();
  takeFlash("");
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("Manage > Feature flags", () => {
  it("shows the readable name as the heading, the key beside it and the API's description", async () => {
    serve([flag("dictation_enabled", true, { description: "Live dictation" })]);
    render(<FeatureFlagsPage />);

    expect(
      await screen.findByRole("heading", { level: 2, name: "Dictation" })
    ).toBeTruthy();
    expect(screen.getByText("dictation_enabled")).toBeTruthy();
    expect(screen.getByText("Live dictation")).toBeTruthy();
    const sw = screen.getByRole("switch", { name: "Dictation" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.getAttribute("aria-describedby")).toBe(
      "flag-dictation_enabled-description"
    );
  });

  it("falls back to the key for a flag with no readable name", async () => {
    serve([flag("some_new_flag", false)]);
    render(<FeatureFlagsPage />);

    expect(
      await screen.findByRole("heading", { level: 2, name: "some_new_flag" })
    ).toBeTruthy();
    expect(screen.getByRole("switch", { name: "some_new_flag" })).toBeTruthy();
  });

  it("says when a flag last changed and by whom, or that it never changed", async () => {
    serve([
      flag("dictation_enabled", true, {
        updated_at: "2026-11-05T12:00:00Z",
        updated_by: "oleg@example.test",
      }),
      flag("multi_day_hearings", false),
    ]);
    render(<FeatureFlagsPage />);

    expect(
      await screen.findByText(/Last changed .*2026.* by oleg@example\.test/)
    ).toBeTruthy();
    expect(screen.getByText("Never changed")).toBeTruthy();
  });

  it("explains the switch's reach in the subtitle", async () => {
    serve([flag("dictation_enabled", true)]);
    render(<FeatureFlagsPage />);

    expect(
      await screen.findByText(
        "Switches for the whole service. Changes apply without a release, the next time someone loads a page."
      )
    ).toBeTruthy();
  });

  it("offers a retry when the flags cannot be loaded", async () => {
    serve([flag("dictation_enabled", true)]);
    request.mockResolvedValueOnce({ error: "Unavailable", status: 503 });
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    expect(await screen.findByText("Unavailable")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("dictation_enabled")).toBeTruthy();
  });
});

describe("the dependency notice (DIAAT-433)", () => {
  const asyncPrep = (value: boolean) =>
    flag("async_upload_preparation", value, { requires: [], in_effect: value });
  const longRecordings = (value: boolean, asyncOn: boolean) =>
    flag("long_recordings_enabled", value, {
      requires: ["async_upload_preparation"],
      in_effect: value && asyncOn,
    });

  it("names the flag it waits for by its readable name, and describes the switch with it", async () => {
    serve([asyncPrep(false), longRecordings(true, false)]);
    render(<FeatureFlagsPage />);

    const shown = await screen.findByText(
      "Has no effect until “Background upload preparation” is on."
    );
    const sw = screen.getByRole("switch", { name: "Long recordings" });
    expect(sw.getAttribute("aria-describedby")).toContain(
      shown.closest("[id]")?.id ?? "none"
    );
    expect(screen.getAllByText(/Has no effect/)).toHaveLength(1);
  });

  it("says nothing when the flag takes effect, when it is off, or when the API sends no fields", async () => {
    serve([
      asyncPrep(true),
      longRecordings(true, true),
      flag("multi_day_hearings", false),
      flag("dictation_enabled", true),
    ]);
    render(<FeatureFlagsPage />);
    await screen.findByText("long_recordings_enabled");
    expect(screen.queryByText(/Has no effect/)).toBeNull();
  });

  it("says nothing for a flag that is off even when what it requires is off", async () => {
    serve([asyncPrep(false), longRecordings(false, false)]);
    render(<FeatureFlagsPage />);
    await screen.findByText("long_recordings_enabled");
    expect(screen.queryByText(/Has no effect/)).toBeNull();
  });

  it("gives a general note when in_effect is false and the API does not say what it requires", async () => {
    serve([flag("dictation_enabled", true, { in_effect: false })]);
    render(<FeatureFlagsPage />);
    expect(
      await screen.findByText("Has no effect: a flag it depends on is off.")
    ).toBeTruthy();
  });

  it("names every flag it waits for", () => {
    const all = [
      flag("a_flag", false),
      flag("b_flag", false),
      flag("c_flag", true, {
        requires: ["a_flag", "b_flag"],
        in_effect: false,
      }),
    ];
    expect(dependencyNote(all[2], all)).toBe(
      "Has no effect until “a_flag” and “b_flag” are on."
    );
  });

  it("drops the notice once the required flag is turned on", async () => {
    serve([asyncPrep(false), longRecordings(true, false)]);
    // The API recomputes in_effect when the required flag changes.
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) => {
      const answer = await base(endpoint, options);
      const data = (answer as { data?: { flags: FeatureFlag[] } }).data;
      if (data) {
        const on = (key: string) =>
          data.flags.some((f) => f.name === key && f.value);
        data.flags = data.flags.map((f) => ({
          ...f,
          in_effect: f.value && (f.requires ?? []).every(on),
        }));
      }
      return answer;
    });
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await screen.findByText(/Has no effect until/);
    await user.click(
      screen.getByRole("switch", { name: "Background upload preparation" })
    );
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Turn on",
      })
    );

    await waitFor(() => expect(screen.queryByText(/Has no effect/)).toBeNull());
  });
});

describe("changing a flag asks first", () => {
  it("opens a named confirm saying it reaches every user, and changes nothing yet", async () => {
    serve([flag("dictation_enabled", true)]);
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await user.click(await screen.findByRole("switch", { name: "Dictation" }));

    const dialog = await screen.findByRole("alertdialog", {
      name: "Turn off “Dictation”?",
    });
    expect(
      within(dialog).getByText(
        "This changes BenchNotes for every user in every jurisdiction."
      )
    ).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Turn off" })
    ).toBeTruthy();
    expect(puts()).toHaveLength(0);
  });

  it("says Turn on for a flag that is off", async () => {
    serve([flag("multi_day_hearings", false)]);
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await user.click(
      await screen.findByRole("switch", { name: "Multi-day hearings" })
    );

    const dialog = await screen.findByRole("alertdialog", {
      name: "Turn on “Multi-day hearings”?",
    });
    expect(
      within(dialog).getByRole("button", { name: "Turn on" })
    ).toBeTruthy();
  });

  it("does nothing on Cancel, and gives focus back to the switch", async () => {
    serve([flag("dictation_enabled", true)]);
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await user.click(await screen.findByRole("switch", { name: "Dictation" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      })
    );

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(puts()).toHaveLength(0);
    expect(
      screen
        .getByRole("switch", { name: "Dictation" })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(reload).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole("switch", { name: "Dictation" })
    );
  });

  it("does nothing on Escape", async () => {
    serve([flag("dictation_enabled", true)]);
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await user.click(await screen.findByRole("switch", { name: "Dictation" }));
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(puts()).toHaveLength(0);
  });

  it("sends PUT {value}, shows what the API now has, reloads the runtime flags and says so", async () => {
    serve([flag("dictation_enabled", true)]);
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await user.click(await screen.findByRole("switch", { name: "Dictation" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Turn off",
      })
    );

    await waitFor(() =>
      expect(
        screen
          .getByRole("switch", { name: "Dictation" })
          .getAttribute("aria-checked")
      ).toBe("false")
    );
    expect(puts()).toHaveLength(1);
    expect(puts()[0][0]).toBe("/admin/feature-flags/dictation_enabled");
    expect(JSON.parse(String(puts()[0][1]?.body))).toEqual({ value: false });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Dictation is now off");
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "Dictation is now off")
    ).toBe(true);
    expect(
      screen.getByText(/Last changed .* by oleg@example\.test/)
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("leaves the switch where the API has it, and says why, when a change is refused", async () => {
    serve([flag("dictation_enabled", true)]);
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) =>
      options?.method === "PUT"
        ? { error: "Needs feature_flags.manage", status: 403 }
        : base(endpoint, options)
    );
    const user = userEvent.setup();
    render(<FeatureFlagsPage />);

    await user.click(await screen.findByRole("switch", { name: "Dictation" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Turn off",
      })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Needs feature_flags.manage")
    );
    expect(
      screen
        .getByRole("switch", { name: "Dictation" })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(reload).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });
});

// DIAAT-547: the one redesign switch, first, in its own "Redesign" section.
describe("the redesign switch", () => {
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
  const NAME = "The redesign (all screens)";
  // The API lists the older flags and the redesign switch, in its own order (the switch last).
  const all = (redesign: boolean) => [
    flag("dictation_enabled", true),
    flag("multi_day_hearings", false),
    flag("redesign", redesign, { description: "The redesign of BenchNotes." }),
  ];

  it("shows it first, in a Redesign section, with its readable name, the key and the description, then Other feature flags", async () => {
    serve(all(false));
    render(<FeatureFlagsPage />);

    const section = await screen.findByRole("heading", {
      level: 2,
      name: "Redesign",
    });
    const redesignList = screen.getByRole("list", { name: "Redesign" });
    expect(section.closest("section")?.contains(redesignList)).toBe(true);
    expect(within(redesignList).getAllByRole("listitem")).toHaveLength(1);
    expect(
      within(redesignList).getByRole("heading", { level: 3, name: NAME })
    ).toBeTruthy();
    expect(within(redesignList).getByText("redesign")).toBeTruthy();
    expect(
      within(redesignList).getByText("The redesign of BenchNotes.")
    ).toBeTruthy();
    const sw = screen.getByRole("switch", { name: NAME });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.className).toMatch(/\bh-6\b/); // a 24 px target
    const rows = Array.from(document.querySelectorAll("[data-flag]")).map(
      (el) => el.getAttribute("data-flag")
    );
    expect(rows).toEqual([
      "redesign",
      "dictation_enabled",
      "multi_day_hearings",
    ]);
    expect(
      screen.getByRole("heading", { level: 2, name: "Other feature flags" })
    ).toBeTruthy();
    expect(
      within(
        screen.getByRole("list", { name: "Other feature flags" })
      ).getAllByRole("listitem")
    ).toHaveLength(2);
  });

  it("shows exactly one redesign toggle and none of the 16 pieces, by key or by name", async () => {
    serve(all(true));
    render(<FeatureFlagsPage />);
    await screen.findByText("dictation_enabled");
    expect(screen.getAllByRole("switch")).toHaveLength(3);
    for (const name of SIXTEEN_NAMES)
      expect(screen.queryByText(name)).toBeNull();
    for (const text of [
      /Redesigned/,
      /old version/i,
      /redesign switch/,
      /Off \(old/,
      /On while/,
    ])
      expect(screen.queryByText(text)).toBeNull();
    expect(screen.getAllByRole("switch", { name: /redesign/i })).toHaveLength(
      1
    );
  });

  it("with an API that does not list it the page is the one list it was", async () => {
    serve([flag("dictation_enabled", true)]);
    render(<FeatureFlagsPage />);
    expect(
      await screen.findByRole("list", { name: "Feature flags" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Redesign" })).toBeNull();
    expect(
      screen.getByRole("heading", { level: 2, name: "Dictation" })
    ).toBeTruthy();
  });

  it("asks before turning it on, saying it changes the app for every user in every jurisdiction, and changes nothing yet", async () => {
    const user = userEvent.setup();
    serve(all(false));
    render(<FeatureFlagsPage />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(`Turn on “${NAME}”?`)).toBeTruthy();
    expect(
      within(dialog).getByText(
        /every user in every jurisdiction: everyone gets the redesigned screens/
      )
    ).toBeTruthy();
    expect(puts()).toHaveLength(0);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(puts()).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it("asks before turning it off, saying nothing saved is deleted", async () => {
    const user = userEvent.setup();
    serve(all(true));
    render(<FeatureFlagsPage />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(`Turn off “${NAME}”?`)).toBeTruthy();
    expect(within(dialog).getByText(/Nothing saved is deleted/)).toBeTruthy();
    expect(
      within(dialog).getByText(/every user in every jurisdiction/)
    ).toBeTruthy();
  });

  it("turned OFF here: saves it, pins the new value and reads the flags again; the gate around the page makes the move (redesign-switch-journey.test.tsx)", async () => {
    const user = userEvent.setup();
    serve(all(true));
    render(<FeatureFlagsPage />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Turn off",
      })
    );
    await waitFor(() => expect(pinRedesign).toHaveBeenCalledWith(false));
    expect(puts()).toHaveLength(1);
    expect(puts()[0][0]).toBe("/admin/feature-flags/redesign");
    expect(JSON.parse(String(puts()[0][1]?.body))).toEqual({ value: false });
    expect(reload).toHaveBeenCalled();
    // A second move from here would race the gate's.
    expect(push).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith(
      "The redesign is now off. Everyone gets the app as it was before; nothing saved was deleted."
    );
  });

  it("on a failed save it stays put, pins nothing, goes nowhere and says why", async () => {
    const user = userEvent.setup();
    serve(all(true));
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) =>
      options?.method === "PUT"
        ? { error: "Needs feature_flags.manage", status: 403 }
        : base(endpoint, options)
    );
    render(<FeatureFlagsPage />);
    await user.click(await screen.findByRole("switch", { name: NAME }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Turn off",
      })
    );
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Needs feature_flags.manage")
    );
    expect(push).not.toHaveBeenCalled();
    expect(pinRedesign).not.toHaveBeenCalled();
    expect(takeFlash("/manage/flags")).toBeNull();
    expect(
      screen.getByRole("switch", { name: NAME }).getAttribute("aria-checked")
    ).toBe("true");
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === "Needs feature_flags.manage")
    ).toBe(true);
    // the page is usable again
    expect(
      screen.getByRole("switch", { name: NAME }).hasAttribute("disabled")
    ).toBe(false);
  });

  it("another flag changes in place: no pin and no move", async () => {
    const user = userEvent.setup();
    serve(all(true));
    render(<FeatureFlagsPage />);
    await user.click(await screen.findByRole("switch", { name: "Dictation" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Turn off",
      })
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Dictation is now off")
    );
    expect(push).not.toHaveBeenCalled();
    expect(pinRedesign).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it("shows the message left by the page that sent the person here", async () => {
    setFlash(REDESIGN_ON_ARRIVAL, "/manage/flags");
    serve(all(true));
    render(<FeatureFlagsPage />);
    await screen.findByText("dictation_enabled");
    expect(
      screen
        .getAllByRole("status")
        .some((s) => s.textContent === REDESIGN_ON_ARRIVAL)
    ).toBe(true);
    expect(takeFlash("/manage/flags")).toBeNull(); // taken once
  });
});
