import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// DIAAT-551a, D1, D23 (shell-16-switcher-role): the interim role control. A native select,
// kept for the people who hold more than one role in a jurisdiction until DIAAT-555.

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
let transcripts = {
  isRecording: false,
  selectedRecordingMode: null as string | null,
  isProcessingTranscription: false,
};
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => transcripts,
}));
const api = vi.hoisted(() => ({
  fetchMe: vi.fn(),
  postContext: vi.fn(),
  postLeaveJurisdiction: vi.fn(),
  postRefreshSession: vi.fn(),
}));
vi.mock("@/lib/access/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/api")>()),
  ...api,
}));

import { RoleControl } from "@/components/shell/role-control";
import { AccessApiError } from "@/lib/access/api";
import {
  JurisdictionSwitchError,
  onBeforeJurisdictionSwitch,
  stayInJurisdiction,
} from "@/lib/jurisdiction-switch";
import { toastStore } from "@/lib/toast";
import { AccessProvider } from "@/providers/access";

const assign = vi.fn();

async function show(
  me: MeResponse,
  props: React.ComponentProps<typeof RoleControl> = {}
) {
  api.fetchMe.mockResolvedValue(me);
  render(
    <AccessProvider>
      <RoleControl {...props} />
      <p>loaded</p>
    </AccessProvider>
  );
  await screen.findByText("loaded");
  await waitFor(() => expect(api.fetchMe).toHaveBeenCalled());
  return screen.queryByRole("combobox", {
    name: "Role",
  }) as HTMLSelectElement | null;
}

const optionsOf = (select: HTMLSelectElement) =>
  [...select.options].map((option) => option.textContent);
const toasts = () => toastStore.getSnapshot();

beforeEach(() => {
  pathname = "/";
  transcripts = {
    isRecording: false,
    selectedRecordingMode: null,
    isProcessingTranscription: false,
  };
  window.sessionStorage.clear();
  for (const fn of Object.values(api)) fn.mockReset();
  toastStore.reset();
  assign.mockReset();
  vi.stubGlobal("location", { ...window.location, assign, pathname });
});
afterEach(() => {
  vi.unstubAllGlobals();
  stayInJurisdiction();
  toastStore.reset();
});

describe("RoleControl: when it shows", () => {
  it("is a native select labelled 'Role', with the user's roles in the active jurisdiction", async () => {
    const role = await show(ME.manyJurisdictions);
    expect(role?.tagName).toBe("SELECT");
    expect(optionsOf(role as HTMLSelectElement)).toEqual([
      "Judge",
      "Legal text manager",
    ]);
    expect(role?.value).toBe("Judge");
  });

  it("is not shown with one role in the jurisdiction (nothing to choose)", async () => {
    expect(await show(ME.judge)).toBeNull();
    expect(screen.queryByText("Role")).toBeNull();
  });

  it("is not shown with one role even when the user holds roles elsewhere", async () => {
    // Judge in ET and administrator in IAC: one role in each jurisdiction.
    expect(await show(ME.multiAsAdministrator)).toBeNull();
  });

  it("is not there for a user with no role", async () => {
    expect(await show({ ...ME.noAccess, status: "ready" })).toBeNull();
  });

  it("lists the global roles when All jurisdictions is active", async () => {
    const role = await show(ME.sysadminMultiAsSystem);
    expect(optionsOf(role as HTMLSelectElement)).toEqual([
      "Jurisdiction super administrator",
      "System administrator",
    ]);
    expect(role?.value).toBe("SystemAdministrator");
  });

  it("lists only the roles held where the user is working, not another jurisdiction's", async () => {
    const me: MeResponse = {
      ...ME.manyJurisdictions,
      active: ME.manyJurisdictions.assignments[0] ?? null,
    };
    // IAC: one role, so nothing to choose.
    expect(await show(me)).toBeNull();
  });
});

describe("RoleControl: the label", () => {
  it("is hidden text in the header, so the select is still named 'Role'", async () => {
    const role = await show(ME.manyJurisdictions);
    const label = document.querySelector(`label[for="${role?.id}"]`);
    expect(label?.textContent).toBe("Role");
    expect(label?.className).toContain("sr-only");
  });

  it("is visible in the Menu sheet (stacked)", async () => {
    const role = await show(ME.manyJurisdictions, { stacked: true });
    const label = document.querySelector(`label[for="${role?.id}"]`);
    expect(label?.textContent).toBe("Role");
    expect(label?.className).not.toContain("sr-only");
  });
});

describe("RoleControl: styling", () => {
  it("is 38 px high with a 1 px input border, and a visible focus ring", async () => {
    const role = await show(ME.manyJurisdictions);
    expect(role?.className).toContain("h-[38px]");
    expect(role?.className).toContain("border-input");
    expect(role?.className).toMatch(/\bborder\b/);
    expect(role?.className).toContain("focus-visible:outline-[3px]");
  });
});

describe("RoleControl: changing the role", () => {
  it("switches within the jurisdiction with that pair (DIAAT-406)", async () => {
    api.postContext.mockResolvedValue(ME.manyJurisdictions);
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(role, { target: { value: "LegalTextManager" } });
    });
    expect(api.postContext).toHaveBeenCalledWith({
      jurisdiction: "ET",
      role: "LegalTextManager",
    });
    await waitFor(() => expect(assign).toHaveBeenCalled());
  });

  it("switches a system administrator to SystemAdministrator and stays on Admin when it may use it", async () => {
    pathname = "/admin";
    vi.stubGlobal("location", { ...window.location, assign, pathname });
    api.postContext.mockResolvedValue(ME.sysadminMultiAsSystem);
    const role = (await show(ME.sysadminMultiAsSuper)) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(role, { target: { value: "SystemAdministrator" } });
    });
    expect(api.postContext).toHaveBeenCalledWith({
      jurisdiction: null,
      role: "SystemAdministrator",
    });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/admin"));
  });

  it("does nothing when the current role is chosen again", async () => {
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(role, { target: { value: "Judge" } });
    });
    expect(api.postContext).not.toHaveBeenCalled();
  });

  it("is held while the tab reloads, so a second change cannot race it", async () => {
    api.postContext.mockResolvedValue(ME.manyJurisdictions);
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(role, { target: { value: "LegalTextManager" } });
    });
    await waitFor(() =>
      expect(role.getAttribute("aria-disabled")).toBe("true")
    );
    await act(async () => {
      fireEvent.change(role, { target: { value: "Judge" } });
    });
    expect(api.postContext).toHaveBeenCalledTimes(1);
  });

  it("stays put and says why when the switch is refused, with the live words as a toast that never expires", async () => {
    const unregister = onBeforeJurisdictionSwitch(async () => {
      throw new JurisdictionSwitchError("unsaved_changes");
    });
    try {
      const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
      await act(async () => {
        fireEvent.change(role, { target: { value: "LegalTextManager" } });
      });
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(toasts()[0]?.kind).toBe("error");
      expect(toasts()[0]?.message).toBe(
        "Save or discard your changes, then switch."
      );
      expect(toasts()[0]?.duration).toBe(Number.POSITIVE_INFINITY);
      expect(role.value).toBe("Judge");
      expect(api.postContext).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it("says the work is saved when only the switch failed", async () => {
    api.postContext.mockRejectedValue(
      new AccessApiError("Not yours", 403, "context_not_available")
    );
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(role, { target: { value: "LegalTextManager" } });
    });
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(String(toasts()[0]?.message)).toContain(
      "Your work is saved, but the change did not work, so you are still working in Employment Tribunal: Judge"
    );
    await waitFor(() => expect(role.getAttribute("aria-disabled")).toBeNull());
  });
});

describe("RoleControl: while a dictation is live or an upload is processed", () => {
  it.each([
    [
      "a dictation is live",
      { isRecording: true },
      "Pause dictation, then switch.",
    ],
    [
      "an upload is processing",
      { isProcessingTranscription: true },
      "Wait for what you are submitting, uploading or saving to finish, then switch.",
    ],
  ] as const)("stays in place, aria-disabled and described by the reason, when %s", async (_what, state, words) => {
    transcripts = { ...transcripts, ...state };
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    expect(role.getAttribute("aria-disabled")).toBe("true");
    expect(role.disabled).toBe(false);
    expect(
      document.getElementById(role.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe(words);
  });

  it("refuses a change, names the reason and keeps the role", async () => {
    transcripts = { ...transcripts, isRecording: true };
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(role, { target: { value: "LegalTextManager" } });
    });
    expect(api.postContext).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]?.message).toBe("Pause dictation, then switch.");
  });

  it("opens nothing on a press or an arrow key, and says why instead", async () => {
    transcripts = { ...transcripts, isRecording: true };
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    expect(fireEvent.mouseDown(role)).toBe(false);
    expect(fireEvent.keyDown(role, { key: "ArrowDown" })).toBe(false);
    expect(toasts()).toHaveLength(1);
    // A key that does not open a select is left alone.
    expect(fireEvent.keyDown(role, { key: "Tab" })).toBe(true);
  });

  it("works as normal when nothing stops a switch", async () => {
    const role = (await show(ME.manyJurisdictions)) as HTMLSelectElement;
    expect(role.getAttribute("aria-disabled")).toBeNull();
    expect(fireEvent.mouseDown(role)).toBe(true);
    expect(toasts()).toHaveLength(0);
  });
});
