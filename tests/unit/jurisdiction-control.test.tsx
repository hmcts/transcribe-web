import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ET_REF, ME } from "../access-helpers";

// DIAAT-551a, S-1.2, D1, D22, D23 (shell-16-switcher-role): the header's jurisdiction control.
// The save-first guard, the reload and the same-role-else-first rule are exercised through the
// real AccessProvider, as `jurisdiction-switch.test.tsx` does for the live selects.

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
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

import { ContextControls } from "@/components/shell/context-controls";
import { JurisdictionControl } from "@/components/shell/jurisdiction-control";
import { AccessApiError } from "@/lib/access/api";
import {
  JurisdictionSwitchError,
  onBeforeJurisdictionSwitch,
  stayInJurisdiction,
} from "@/lib/jurisdiction-switch";
import { BLOCK_MESSAGES } from "@/lib/shell/switch-reasons";
import { toastStore } from "@/lib/toast";
import { AccessProvider } from "@/providers/access";
import { expectLabelInName } from "../a11y/structure";
import { expectAlsoOnPage } from "./toast-content-on-page";

const assign = vi.fn();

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

const NAME = "IAC Immigration and Asylum Chamber. Change jurisdiction";

async function show(
  me: MeResponse = ME.multiAsAdministrator,
  props: React.ComponentProps<typeof JurisdictionControl> = {}
) {
  api.fetchMe.mockResolvedValue(me);
  render(
    <AccessProvider>
      <JurisdictionControl {...props} />
      <p>loaded</p>
    </AccessProvider>
  );
  await screen.findByText("loaded");
  await waitFor(() => expect(api.fetchMe).toHaveBeenCalled());
  return screen.queryByRole("button", { name: /Change jurisdiction$/ });
}

/** Radix opens its menu on pointer down. */
const openWithPointer = (button: HTMLElement) =>
  fireEvent.pointerDown(button, { button: 0, ctrlKey: false });

const toasts = () => toastStore.getSnapshot();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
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

describe("JurisdictionControl: what it shows", () => {
  it("is a menu button named '<code> <name>. Change jurisdiction', closed to begin with", async () => {
    const button = await show();
    expect(button?.getAttribute("aria-haspopup")).toBe("menu");
    expect(button?.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: NAME }).tagName).toBe("BUTTON");
    // The name is the full jurisdiction name, shown (cut with an ellipsis if long).
    expect(button?.textContent).toContain("Immigration and Asylum Chamber");
  });

  it("draws the code in a decorative chip: the code is in the name as hidden text", async () => {
    const button = await show();
    const chip = button?.querySelector('[aria-hidden="true"]');
    expect(chip?.textContent).toBe("IAC");
    expect(button?.className).toContain("h-[34px]");
    expect(button?.className).toContain("rounded-[9px]");
    expect(button?.className).toContain("border");
  });

  it("shows only the code at 761 to 960 px (compact), the name staying in the accessible name", async () => {
    const button = await show(ME.multiAsAdministrator, { compact: true });
    expect(screen.getByRole("button", { name: NAME })).toBe(button);
    const shownName = [...(button?.querySelectorAll("span") ?? [])].find(
      (s) => s.textContent === "Immigration and Asylum Chamber"
    );
    expect(shownName?.className).toContain("sr-only");
  });

  it("caps the name at 14 rem with an ellipsis", async () => {
    const button = await show();
    const shownName = [...(button?.querySelectorAll("span") ?? [])].find(
      (s) => s.textContent === "Immigration and Asylum Chamber"
    );
    expect(shownName?.className).toContain("max-w-[14rem]");
    expect(shownName?.className).toContain("truncate");
  });

  it("says 'All jurisdictions' when the active pair is global", async () => {
    const button = await show(ME.sysadminMultiAsSuper);
    // The chip shows "ALL", so the name starts with it like any other code.
    expect(button?.getAttribute("aria-label")).toBe(
      "ALL All jurisdictions. Change jurisdiction"
    );
    expect(
      screen.getByRole("button", {
        name: "ALL All jurisdictions. Change jurisdiction",
      })
    ).toBe(button);
  });

  it("starts its name with what is shown, the code chip then the name, 'ALL' included (AC-X6, 2.5.3)", async () => {
    const button = await show();
    expectLabelInName(button as Element, "IAC Immigration and Asylum Chamber");
    cleanup();
    const all = await show(ME.sysadminMultiAsSuper);
    expectLabelInName(all as Element, "ALL All jurisdictions");
    cleanup();
    // Compact: only the code is shown, and the name still starts with it.
    const compact = await show(ME.sysadminMultiAsSuper, { compact: true });
    expectLabelInName(compact as Element, "ALL");
  });

  it("is hidden when the user holds one jurisdiction and no global role: nothing to switch", async () => {
    expect(await show(ME.judge)).toBeNull();
  });

  it("is hidden for a user with a role in one jurisdiction and several roles there (the role control is for that)", async () => {
    const me: MeResponse = {
      ...ME.judge,
      assignments: [
        { jurisdiction: ET_REF, role: "Judge" },
        { jurisdiction: ET_REF, role: "LegalTextManager" },
      ],
    };
    expect(await show(me)).toBeNull();
  });

  it("is shown to a user with only a global role (one place to read where they are)", async () => {
    const button = await show(ME.jurisdictionSuperAdministrator);
    expect(button).not.toBeNull();
  });

  it("is not there for a user with no role", async () => {
    expect(await show({ ...ME.noAccess, status: "ready" })).toBeNull();
  });
});

describe("JurisdictionControl: the menu", () => {
  it("opens a menu headed 'Working in' with a radio item for each jurisdiction, the current one checked", async () => {
    const button = await show(ME.manyJurisdictions);
    expect(button?.textContent).toContain("Employment Tribunal");
    openWithPointer(button as HTMLElement);

    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Working in")).toBeTruthy();
    const items = within(menu).getAllByRole("menuitemradio");
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
      "false",
    ]);
    expect(button?.getAttribute("aria-expanded")).toBe("true");
    // A check mark in the current one (and in no other).
    const checked = items.filter(
      (i) => i.getAttribute("aria-checked") === "true"
    );
    expect(checked).toHaveLength(1);
    expect(checked[0]?.querySelector("svg")).not.toBeNull();
    expect(items[0]?.querySelector("svg")).toBeNull();
  });

  it("lists each jurisdiction with its name and the roles held there, and 'All jurisdictions' last (D1 point 3, DIAAT-406)", async () => {
    const button = await show(ME.manyJurisdictions);
    openWithPointer(button as HTMLElement);
    const items = await screen.findAllByRole("menuitemradio");

    expect(items.map((i) => i.textContent)).toEqual([
      "IACImmigration and Asylum ChamberJudge",
      "ETEmployment TribunalJudge · Legal text manager",
      "SSCSSocial Security and Child SupportJurisdiction administrator",
      "ALLAll jurisdictionsJurisdiction super administrator",
    ]);
    // The chip is decorative.
    expect(items[0]?.querySelector('[aria-hidden="true"]')?.textContent).toBe(
      "IAC"
    );
  });

  it("has no 'All jurisdictions' item without a global assignment", async () => {
    const button = await show(ME.jurisdictionAdministratorInTwo);
    openWithPointer(button as HTMLElement);
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual([
      "ETEmployment TribunalJurisdiction administrator",
      "IACImmigration and Asylum ChamberJurisdiction administrator",
    ]);
    expect(screen.queryByText("All jurisdictions")).toBeNull();
  });

  it("never lists the system administrator as a jurisdiction: it is a role under All jurisdictions", async () => {
    const button = await show(ME.sysadminMultiAsSystem);
    openWithPointer(button as HTMLElement);
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual([
      "ETEmployment TribunalJudge",
      "ALLAll jurisdictionsJurisdiction super administrator · System administrator",
    ]);
  });

  it("says Draft or Test beside a jurisdiction that is not live (DIAAT-345), in words a screen reader gets", async () => {
    const me: MeResponse = {
      ...ME.multiAsAdministrator,
      assignments: [
        { jurisdiction: { ...ET_REF, stage: "draft" }, role: "Judge" },
        ...ME.multiAsAdministrator.assignments.slice(1),
      ],
    };
    const button = await show(me);
    openWithPointer(button as HTMLElement);
    const item = (
      await screen.findAllByRole("menuitemradio")
    )[0] as HTMLElement;
    expect(item.textContent).toContain("Draft");
    expect(item.textContent).toContain("(Draft: not live yet)");
  });

  it("ends with a separator and 'Request access to another jurisdiction' linking to /account, if the user may request access", async () => {
    const button = await show(ME.manyJurisdictions);
    openWithPointer(button as HTMLElement);
    const menu = await screen.findByRole("menu");
    const link = within(menu).getByRole("menuitem", {
      name: "Request access to another jurisdiction",
    });
    expect(link.getAttribute("href")).toBe("/account");
    expect(within(menu).getByRole("separator")).toBeTruthy();
  });

  it("leaves the request link out when access.request is not held (permissions, not role names)", async () => {
    const me: MeResponse = {
      ...ME.manyJurisdictions,
      permissions: ME.manyJurisdictions.permissions.filter(
        (p) => p !== "access.request"
      ),
    };
    const button = await show(me);
    openWithPointer(button as HTMLElement);
    await screen.findByRole("menu");
    expect(screen.queryByText(/Request access/)).toBeNull();
    expect(screen.queryByRole("separator")).toBeNull();
  });
});

describe("JurisdictionControl: keyboard", () => {
  it("opens with Enter, moves with the arrow keys, and Escape closes it with focus back on the button", async () => {
    const user = userEvent.setup();
    const button = (await show(ME.manyJurisdictions)) as HTMLElement;
    button.focus();
    await user.keyboard("{Enter}");

    const menu = await screen.findByRole("menu");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // Opening with the keyboard puts focus on the first item; the arrows move it.
    await waitFor(() =>
      expect(menu.contains(document.activeElement)).toBe(true)
    );
    const first = document.activeElement as HTMLElement;
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).not.toBe(first);
    expect(menu.contains(document.activeElement)).toBe(true);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(first);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(api.postContext).not.toHaveBeenCalled();
  });

  it("chooses with Enter on an item", async () => {
    const user = userEvent.setup();
    api.postContext.mockResolvedValue(ME.manyJurisdictions);
    const button = (await show(ME.manyJurisdictions)) as HTMLElement;
    button.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menu");
    // First item is IAC.
    await user.keyboard("{Enter}");

    await waitFor(() =>
      expect(api.postContext).toHaveBeenCalledWith({
        jurisdiction: "IAC",
        role: "Judge",
      })
    );
  });
});

describe("JurisdictionControl: choosing", () => {
  const choose = async (
    me: MeResponse,
    itemText: RegExp,
    then: MeResponse = me
  ) => {
    api.postContext.mockResolvedValue(then);
    const button = (await show(me)) as HTMLElement;
    openWithPointer(button);
    const items = await screen.findAllByRole("menuitemradio");
    const item = items.find((i) => itemText.test(i.textContent ?? ""));
    await act(async () => {
      fireEvent.click(item as HTMLElement);
    });
  };

  it("keeps the role when the new jurisdiction has it (DIAAT-406)", async () => {
    await choose(ME.manyJurisdictions, /^IAC/);
    expect(api.postContext).toHaveBeenLastCalledWith({
      jurisdiction: "IAC",
      role: "Judge",
    });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
  });

  it("takes the first role held there when the current role is not held there (DIAAT-406)", async () => {
    await choose(ME.manyJurisdictions, /^SSCS/);
    expect(api.postContext).toHaveBeenLastCalledWith({
      jurisdiction: "SSCS",
      role: "JurisdictionAdministrator",
    });
  });

  it("switches to the global roles under All jurisdictions (DIAAT-406)", async () => {
    await choose(ME.manyJurisdictions, /^ALL/);
    expect(api.postContext).toHaveBeenLastCalledWith({
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
  });

  it("takes a system administrator acting as Judge to their first global role", async () => {
    await choose(ME.sysadminMultiAsJudge, /^ALL/, ME.sysadminMultiAsSuper);
    expect(api.postContext).toHaveBeenCalledWith({
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
  });

  it("does nothing when the current jurisdiction is chosen again", async () => {
    const button = (await show(ME.manyJurisdictions)) as HTMLElement;
    openWithPointer(button);
    const items = await screen.findAllByRole("menuitemradio");
    await act(async () => {
      fireEvent.click(items[1] as HTMLElement);
    });
    expect(api.postContext).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
  });

  it("saves the tab's work, switches with the server, then reloads the tab, which stays busy meanwhile", async () => {
    const order: string[] = [];
    const unregister = onBeforeJurisdictionSwitch(async () => {
      order.push("saved");
    });
    try {
      await choose(ME.multiAsAdministrator, /^ET/, ME.multiAsJudge);
      await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
      expect(order).toEqual(["saved", "saved"]);
      expect(api.postContext).toHaveBeenCalledWith({
        jurisdiction: "ET",
        role: "Judge",
      });
      // No second switch can race the reload.
      const button = screen.getByRole("button", {
        name: /Change jurisdiction$/,
      });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      openWithPointer(button);
      expect(screen.queryByRole("menu")).toBeNull();
    } finally {
      unregister();
    }
  });

  it("stays on the Admin page when the new context may use it, and leaves it when not", async () => {
    pathname = "/admin";
    vi.stubGlobal("location", { ...window.location, assign, pathname });
    await choose(ME.multiAsAdministrator, /^ET/, ME.multiAsJudge);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
  });
});

describe("JurisdictionControl: a switch that is refused or fails", () => {
  const tryChoose = async () => {
    const button = (await show()) as HTMLElement;
    openWithPointer(button);
    const items = await screen.findAllByRole("menuitemradio");
    await act(async () => {
      fireEvent.click(
        items.find((i) => /^ET/.test(i.textContent ?? "")) as HTMLElement
      );
    });
    return button;
  };
  const refusedWith = (
    step: ConstructorParameters<typeof JurisdictionSwitchError>[0]
  ) =>
    onBeforeJurisdictionSwitch(async () => {
      throw new JurisdictionSwitchError(step);
    });

  it.each([
    [
      "busy",
      "Wait for what you are submitting, uploading or saving to finish, then switch.",
    ],
    ["unsaved_changes", "Save or discard your changes, then switch."],
    [
      "restore_pending",
      "Restore or discard the unsaved work found from earlier, then switch.",
    ],
    ["recording", "Stop or discard your screen recording, then switch."],
  ] as const)("shows the live words for '%s' as an error toast that never expires, and the tab stays", async (step, words) => {
    const unregister = refusedWith(step);
    try {
      const button = await tryChoose();
      await waitFor(() => expect(toasts()).toHaveLength(1));
      const toast = toasts()[0];
      expect(toast?.kind).toBe("error");
      expect(toast?.message).toBe(words);
      expect(toast?.duration).toBe(Number.POSITIVE_INFINITY);
      expect(api.postContext).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
      // Nothing changed, and the control is usable again.
      await waitFor(() =>
        expect(button.getAttribute("aria-disabled")).toBeNull()
      );
      expect(button.textContent).toContain("Immigration and Asylum Chamber");
    } finally {
      unregister();
    }
  });

  it("says the work could not be saved and where the person still is, when saving fails", async () => {
    const unregister = onBeforeJurisdictionSwitch(async () => {
      throw new Error("save failed");
    });
    try {
      await tryChoose();
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(String(toasts()[0]?.message)).toContain(
        "Your work could not be saved, so you are still working in Immigration and Asylum Chamber: Jurisdiction administrator"
      );
      expect(api.postContext).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });

  it("says the work is saved when only the switch failed", async () => {
    api.postContext.mockRejectedValue(
      new AccessApiError("Not yours", 403, "context_not_available")
    );
    await tryChoose();
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(String(toasts()[0]?.message)).toContain(
      "Your work is saved, but the change did not work"
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it("puts the session's context back when the final save fails, as the person is told they have not moved", async () => {
    api.postContext.mockResolvedValue(ME.multiAsJudge);
    let saves = 0;
    const unregister = onBeforeJurisdictionSwitch(async () => {
      saves += 1;
      if (saves === 2) throw new Error("save failed");
    });
    try {
      await tryChoose();
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(api.postContext.mock.calls.map(([pair]) => pair)).toEqual([
        { jurisdiction: "ET", role: "Judge" },
        { jurisdiction: "IAC", role: "JurisdictionAdministrator" },
      ]);
      expect(assign).not.toHaveBeenCalled();
    } finally {
      unregister();
    }
  });
});

describe("JurisdictionControl: guards are visible, not silent (551a)", () => {
  const BLOCKS = [
    [
      "a dictation is live",
      { isRecording: true },
      BLOCK_MESSAGES.dictation_live,
      "Pause dictation, then switch.",
    ],
    [
      "a recording mode is chosen",
      { selectedRecordingMode: "mic" },
      BLOCK_MESSAGES.dictation_live,
      "Pause dictation, then switch.",
    ],
    [
      "an upload or submission is processing",
      { isProcessingTranscription: true },
      BLOCK_MESSAGES.busy_upload,
      "Wait for what you are submitting, uploading or saving to finish, then switch.",
    ],
  ] as const;

  it.each(
    BLOCKS
  )("while %s, the button stays in place, aria-disabled and described by the reason", async (_what, state, reason, words) => {
    transcripts = { ...transcripts, ...state };
    const button = (await show()) as HTMLElement;
    expect(reason).toBe(words);
    expect(button).not.toBeNull();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    // Not natively disabled: it stays focusable and can say why.
    expect((button as HTMLButtonElement).disabled).toBe(false);
    const described = document.getElementById(
      button.getAttribute("aria-describedby") ?? "none"
    );
    expect(described?.textContent).toBe(words);
    expect(described?.className).toContain("sr-only");
    // The name is unchanged: the reason is a description.
    expect(screen.getByRole("button", { name: NAME })).toBe(button);
    // It looks disabled.
    expect(button.className).toContain("aria-disabled:opacity-[.55]");
  });

  it.each(
    BLOCKS
  )("while %s, pressing it opens no menu, names the reason and the action, and changes nothing", async (_what, state, _reason, words) => {
    transcripts = { ...transcripts, ...state };
    const button = (await show(ME.manyJurisdictions)) as HTMLElement;
    openWithPointer(button);

    expect(screen.queryByRole("menu")).toBeNull();
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(toasts()).toHaveLength(1);
    expect(toasts()[0]?.message).toBe(words);
    expect(api.postContext).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("the keyboard gets the same message: Enter and the Down arrow open nothing", async () => {
    transcripts = { ...transcripts, isRecording: true };
    const button = (await show(ME.manyJurisdictions)) as HTMLElement;
    button.focus();
    fireEvent.keyDown(button, { key: "Enter" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(toasts()[0]?.message).toBe("Pause dictation, then switch.");
    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(screen.queryByRole("menu")).toBeNull();
    // Pressing again replaces the message, it does not stack.
    expect(toasts()).toHaveLength(1);
    expect(document.activeElement).toBe(button);
  });

  it("a live dictation wins over an upload: the action is to pause", async () => {
    transcripts = {
      ...transcripts,
      isRecording: true,
      isProcessingTranscription: true,
    };
    const button = (await show()) as HTMLElement;
    expect(
      document.getElementById(button.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe("Pause dictation, then switch.");
  });

  it("is a normal button again once nothing stops a switch", async () => {
    const button = (await show(ME.manyJurisdictions)) as HTMLElement;
    expect(button.getAttribute("aria-disabled")).toBeNull();
    expect(button.getAttribute("aria-describedby")).toBeNull();
    openWithPointer(button);
    expect(await screen.findByRole("menu")).toBeTruthy();
  });
});

describe("ContextControls: both controls and the status", () => {
  it("is one group named 'Where and as what you are working', with a status that says 'Switching...' while a switch runs", async () => {
    api.fetchMe.mockResolvedValue(ME.manyJurisdictions);
    api.postContext.mockResolvedValue(ME.manyJurisdictions);
    render(
      <AccessProvider>
        <ContextControls />
        <p>loaded</p>
      </AccessProvider>
    );
    await screen.findByText("loaded");
    const group = await screen.findByRole("group", {
      name: "Where and as what you are working",
    });
    const status = within(group).getByRole("status");
    expect(status.textContent).toBe("");
    // In the bar the status is read, not drawn.
    expect(status.className).toContain("sr-only");

    openWithPointer(
      within(group).getByRole("button", { name: /Change jurisdiction$/ })
    );
    const items = await screen.findAllByRole("menuitemradio");
    await act(async () => {
      fireEvent.click(items[0] as HTMLElement);
    });
    await waitFor(() => expect(status.textContent).toBe("Switching..."));
    // Not aria-busy: that on an ancestor of a live region holds its announcement back.
    expect(group.getAttribute("aria-busy")).toBeNull();
    expect(status.closest("[aria-busy]")).toBeNull();
    // The role control is held too, so a second change cannot race the reload.
    expect(
      within(group)
        .getByRole("combobox", { name: "Role" })
        .getAttribute("aria-disabled")
    ).toBe("true");
  });

  it("draws the status in the Menu sheet (stacked), with the controls one under the other", async () => {
    api.fetchMe.mockResolvedValue(ME.manyJurisdictions);
    render(
      <AccessProvider>
        <ContextControls stacked />
      </AccessProvider>
    );
    const group = await screen.findByRole("group", {
      name: "Where and as what you are working",
    });
    expect(group.className).toContain("flex-col");
    expect(within(group).getByRole("status").className).not.toContain(
      "sr-only"
    );
  });

  describe("a failed switch is also said on the page (D24, BD-shell-16-3)", () => {
    const words = "Save or discard your changes, then switch.";
    const failAndShow = async (stacked: boolean) => {
      api.fetchMe.mockResolvedValue(ME.manyJurisdictions);
      const unregister = onBeforeJurisdictionSwitch(async () => {
        throw new JurisdictionSwitchError("unsaved_changes");
      });
      render(
        <AccessProvider>
          <ContextControls stacked={stacked} />
        </AccessProvider>
      );
      const group = await screen.findByRole("group", {
        name: "Where and as what you are working",
      });
      expect(within(group).queryByRole("alert")).toBeNull();
      openWithPointer(
        within(group).getByRole("button", { name: /Change jurisdiction$/ })
      );
      const items = await screen.findAllByRole("menuitemradio");
      await act(async () => {
        // A choice other than where the person is now.
        fireEvent.click(
          items.find(
            (i) => i.getAttribute("aria-checked") === "false"
          ) as HTMLElement
        );
      });
      // The jsdom menu can stay open after a choice; an open menu hides the page from the
      // accessibility tree, so close it as the person would.
      await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
      if (screen.queryByRole("menu")) await userEvent.keyboard("{Escape}");
      return { group, unregister };
    };

    it("puts the words of the error toast in a role=alert line, read not drawn in the bar", async () => {
      const { group, unregister } = await failAndShow(false);
      try {
        await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
        expect(toastStore.getSnapshot()[0]?.message).toBe(words);
        const alert = within(group).getByRole("alert");
        expect(alert.textContent).toBe(words);
        expect(alert.className).toContain("sr-only");
        expectAlsoOnPage(screen, words);
      } finally {
        unregister();
      }
    });

    it("draws the line in the Menu sheet (stacked)", async () => {
      const { group, unregister } = await failAndShow(true);
      try {
        await waitFor(() => expect(toastStore.getSnapshot()).toHaveLength(1));
        const alert = await within(group).findByRole("alert");
        expect(alert.textContent).toBe(words);
        expect(alert.className).not.toContain("sr-only");
      } finally {
        unregister();
      }
    });

    it("takes the line away when the next switch starts", async () => {
      const { group, unregister } = await failAndShow(false);
      try {
        await within(group).findByRole("alert");
      } finally {
        unregister();
      }
      // The next try succeeds: it starts by clearing what the last one said.
      api.postContext.mockResolvedValue(ME.manyJurisdictions);
      openWithPointer(
        within(group).getByRole("button", { name: /Change jurisdiction$/ })
      );
      const items = await screen.findAllByRole("menuitemradio");
      await act(async () => {
        fireEvent.click(
          items.find(
            (i) => i.getAttribute("aria-checked") === "false"
          ) as HTMLElement
        );
      });
      await waitFor(() =>
        expect(within(group).queryByRole("alert")).toBeNull()
      );
    });
  });

  it("renders nothing for a user with one jurisdiction and one role", async () => {
    api.fetchMe.mockResolvedValue(ME.judge);
    render(
      <AccessProvider>
        <ContextControls />
        <p>loaded</p>
      </AccessProvider>
    );
    await screen.findByText("loaded");
    await waitFor(() => expect(api.fetchMe).toHaveBeenCalled());
    expect(screen.queryByRole("group")).toBeNull();
  });
});
