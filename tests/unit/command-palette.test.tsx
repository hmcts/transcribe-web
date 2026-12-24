import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import type { HearingIndexItem } from "@/lib/hearings/use-hearing-index";
import { ME } from "../access-helpers";

// DIAAT-550c, AC-X2, AC-X5: the command palette (shell-14): the trigger, Ctrl or Cmd K, the
// cmdk dialog, the results and their words, the announcement, and the keys.

let mockPersona: MeResponse = ME.judge;
let mockFlags: Record<string, boolean> = {};
let mockDictation = true;
let mockIsRecording = false;
let mockItems: HearingIndexItem[] = [];
let mockLoading = false;
let mockFailed = false;
const mockPush = vi.fn();
const mockAnnounce = vi.fn();
const indexCalls: boolean[] = [];

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: mockPush }),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isRecording: mockIsRecording,
    selectedRecordingMode: null,
    isProcessingTranscription: false,
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => mockDictation,
  useRedesignFlag: (name: string) => mockFlags[name] ?? false,
}));
vi.mock("@/lib/announce", () => ({
  announce: (message: string) => mockAnnounce(message),
}));
vi.mock("@/lib/hearings/use-hearing-index", () => ({
  useHearingIndex: (enabled = false) => {
    indexCalls.push(enabled);
    return { items: mockItems, loading: mockLoading, failed: mockFailed };
  },
}));

import { PaletteTrigger } from "@/components/shell/palette-trigger";

const NAME = "Find a hearing or action";
// The trigger button's name is the label and the key hint it shows (WCAG 2.5.3).
const BUTTON = /^Find a hearing or action (Ctrl K|⌘K)$/;

function hearing(over: Partial<HearingIndexItem> & { id: string }) {
  return {
    reference: over.id.toUpperCase(),
    title: null,
    type: "Case management",
    status: "draft",
    href: `/recording/jobs/${over.id}`,
    ...over,
  } as HearingIndexItem;
}

const THREE = [
  hearing({ id: "ab-1", reference: "EA/00012/2025", status: "review" }),
  hearing({ id: "ab-2", reference: "HU/00044/2025", type: "Bail" }),
  hearing({ id: "ab-3", reference: "EA/00099/2024", status: "issued" }),
];

function Page() {
  return (
    <>
      <button type="button">Before</button>
      <PaletteTrigger />
    </>
  );
}

function setup(ui = <Page />) {
  const user = userEvent.setup();
  render(ui);
  return user;
}

const palette = () => screen.getByRole("dialog", { name: NAME });
const input = () => screen.getByRole("combobox", { name: NAME });

beforeEach(() => {
  mockItems = THREE;
  // jsdom has no layout: cmdk measures and scrolls its list.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
  );
});

afterEach(() => {
  mockPersona = ME.judge;
  mockFlags = {};
  mockDictation = true;
  mockIsRecording = false;
  mockItems = [];
  mockLoading = false;
  mockFailed = false;
  mockPush.mockReset();
  mockAnnounce.mockReset();
  indexCalls.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the trigger", () => {
  it("is a button named for what it does, with its shortcut, in the palette slot", () => {
    setup();
    const button = screen.getByRole("button", { name: BUTTON });
    expect(button.closest('[data-slot="palette"]')).not.toBeNull();
    expect(button.getAttribute("aria-keyshortcuts")).toBe("Meta+K Control+K");
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.className).toContain("h-[34px]");
    expect(button.className).toContain("min-w-[230px]");
    // The words and the hint show; the hint is not read twice.
    expect(within(button).getByText(NAME)).toBeTruthy();
    const hint = button.querySelector("kbd") as HTMLElement;
    expect(hint.textContent).toBe("Ctrl K");
    expect(hint.getAttribute("aria-hidden")).toBe("true");
  });

  it("keeps only the icon from 1100 px down, the name staying on the button", () => {
    setup();
    const button = screen.getByRole("button", { name: BUTTON });
    expect(button.className).toContain("max-[1100px]:min-w-0");
    expect(within(button).getByText(NAME).className).toContain(
      "max-[1100px]:hidden"
    );
    expect(button.querySelector("kbd")?.className).toContain(
      "max-[1100px]:hidden"
    );
    expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
  });

  it("shows the Command key hint on an Apple platform", async () => {
    vi.spyOn(window.navigator, "platform", "get").mockReturnValue("MacIntel");
    setup();
    expect(
      (await screen.findByRole("button", { name: BUTTON })).querySelector("kbd")
        ?.textContent
    ).toBe("⌘K");
    vi.restoreAllMocks();
  });

  it("is absent for someone who cannot dictate or own recordings", () => {
    mockPersona = ME.jurisdictionAdministrator;
    setup();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    expect(document.querySelector('[data-slot="palette"]')).toBeNull();
  });

  it("is absent while a session is live, as the navigation links are", () => {
    mockIsRecording = true;
    setup();
    expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
  });

  it("closes the palette when a session goes live, so it does not come back open", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page />);
    await user.keyboard("{Control>}k{/Control}");
    expect(palette()).toBeTruthy();
    mockIsRecording = true;
    rerender(<Page />);
    expect(screen.queryByRole("dialog")).toBeNull();
    mockIsRecording = false;
    rerender(<Page />);
    expect(screen.getByRole("button", { name: BUTTON })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the palette with a click", async () => {
    const user = setup();
    await user.click(screen.getByRole("button", { name: BUTTON }));
    expect(palette()).toBeTruthy();
    expect(document.activeElement).toBe(input());
  });
});

describe("the shortcut", () => {
  it("opens with Ctrl K, focuses the input, and toggles closed", async () => {
    const user = setup();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.keyboard("{Control>}k{/Control}");
    expect(palette()).toBeTruthy();
    expect(document.activeElement).toBe(input());
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens with Cmd K", async () => {
    const user = setup();
    await user.keyboard("{Meta>}k{/Meta}");
    expect(palette()).toBeTruthy();
  });

  it("prevents the browser's own action when it acts, and not when it does not", async () => {
    setup();
    const acted = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    await act(async () => {
      window.dispatchEvent(acted);
    });
    expect(acted.defaultPrevented).toBe(true);

    const plain = new KeyboardEvent("keydown", {
      key: "k",
      cancelable: true,
      bubbles: true,
    });
    const shifted = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
      bubbles: true,
    });
    await act(async () => {
      window.dispatchEvent(plain);
      window.dispatchEvent(shifted);
    });
    // A single key is not a shortcut (AC-X5); Ctrl Shift K is not this one.
    expect(plain.defaultPrevented).toBe(false);
    expect(shifted.defaultPrevented).toBe(false);
  });

  it("does nothing for someone who is not judge-capable, and leaves the key to the browser", async () => {
    mockPersona = ME.jurisdictionAdministrator;
    setup();
    const event = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    await act(async () => {
      window.dispatchEvent(event);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(event.defaultPrevented).toBe(false);
  });

  it("does nothing while the feedback dialog (an open dialog) is open", async () => {
    const user = setup(
      <>
        <Page />
        <div role="dialog" aria-label="Send feedback" data-state="open" />
      </>
    );
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog", { name: NAME })).toBeNull();
  });

  it("does nothing while any other modal is open", async () => {
    const user = setup(
      <>
        <Page />
        <div aria-modal="true" role="presentation" />
      </>
    );
    await user.keyboard("{Meta>}k{/Meta}");
    expect(screen.queryByRole("dialog", { name: NAME })).toBeNull();
  });

  it("does nothing while a session is live", async () => {
    mockIsRecording = true;
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the dialog", () => {
  async function open() {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    return user;
  }

  it("is a named modal with a described combobox, a listbox and the prototype's words", async () => {
    await open();
    const dialog = palette();
    expect(dialog.getAttribute("aria-label")).toBe(NAME);
    expect(input().getAttribute("placeholder")).toBe(
      "Search hearings, or type a command…"
    );
    const help = document.getElementById(
      input().getAttribute("aria-describedby") ?? ""
    );
    expect(help?.textContent).toBe(
      "Results appear below. Use the down arrow to move to them."
    );
    expect(help?.className).toContain("sr-only");
    expect(within(dialog).getByRole("listbox")).toBeTruthy();
    // 620 px wide, 12vh down, radius 20 under the redesign.
    expect(dialog.className).toContain("[--dlg-w:min(620px,calc(100vw-32px))]");
    expect(dialog.className).toContain("[.bn_&]:top-[12vh]");
    expect(dialog.className).toContain("[--dlg-max-h:calc(100vh-12vh-16px)]");
  });

  it("lists the hearings and the actions as two groups, each row a named option", async () => {
    await open();
    const hearings = screen.getByRole("group", { name: "Hearings" });
    const actions = screen.getByRole("group", { name: "Actions" });
    expect(within(hearings).getAllByRole("option")).toHaveLength(3);
    const first = within(hearings).getAllByRole("option")[0] as HTMLElement;
    // The reference is bold, the type muted, the status a badge with its word.
    expect(first.querySelector("b")?.textContent).toBe("EA/00012/2025");
    expect(first.textContent).toContain("Case management");
    expect(first.textContent).toContain("Needs review");
    expect(
      within(actions)
        .getAllByRole("option")
        .map((option) => option.textContent)
    ).toEqual(["Dictate now", "Upload a recording", "All hearings", "Help"]);
  });

  it("lists at most six hearings", async () => {
    mockItems = Array.from({ length: 9 }, (_, i) =>
      hearing({ id: `r-${i}`, reference: `REF ${i}` })
    );
    await open();
    expect(
      within(screen.getByRole("group", { name: "Hearings" })).getAllByRole(
        "option"
      )
    ).toHaveLength(6);
  });

  it("filters hearings by reference, ignoring case, and actions by label", async () => {
    const user = await open();
    await user.type(input(), "ea/0001");
    const hearings = screen.getByRole("group", { name: "Hearings" });
    expect(
      within(hearings)
        .getAllByRole("option")
        .map((o) => o.querySelector("b")?.textContent)
    ).toEqual(["EA/00012/2025"]);
    expect(screen.queryByRole("group", { name: "Actions" })).toBeNull();

    await user.clear(input());
    await user.type(input(), "HELP");
    expect(screen.queryByRole("group", { name: "Hearings" })).toBeNull();
    expect(
      within(screen.getByRole("group", { name: "Actions" })).getAllByRole(
        "option"
      )
    ).toHaveLength(1);
  });

  it("searches the title as well as the reference, and shows the title in place of the type", async () => {
    mockItems = [
      hearing({ id: "t-1", reference: "X/1", title: "Rivera v Home Office" }),
    ];
    const user = await open();
    await user.type(input(), "rivera");
    const option = screen.getByRole("option");
    expect(option.textContent).toContain("Rivera v Home Office");
    expect(option.textContent).not.toContain("Case management");
  });

  it("does not show a dictation, which has no address of its own yet", async () => {
    mockItems = [
      hearing({
        id: "dictation:9",
        reference: "Dictation 9",
        href: "/hearings?type=dictation",
      }),
      hearing({ id: "recording:2", reference: "REC 2" }),
    ];
    await open();
    const hearings = screen.getByRole("group", { name: "Hearings" });
    expect(within(hearings).getAllByRole("option")).toHaveLength(1);
    expect(screen.queryByText("Dictation 9")).toBeNull();
  });

  it("says when nothing matches, and the count is 'No results'", async () => {
    const user = await open();
    await user.type(input(), "zzz");
    expect(screen.getByText("Nothing matches “zzz”.")).toBeTruthy();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("says it is loading while the hearings load and nothing else matches", async () => {
    mockLoading = true;
    mockItems = [];
    const user = await open();
    await user.type(input(), "EA/");
    expect(screen.getByText("Loading hearings…")).toBeTruthy();
    expect(screen.queryByText(/Nothing matches/)).toBeNull();
  });

  it("says it is loading above the actions even when the query is empty", async () => {
    mockLoading = true;
    mockItems = [];
    await open();
    expect(screen.getByText("Loading hearings…")).toBeTruthy();
    // Not a result: only the actions are options.
    expect(
      screen.getAllByRole("option").map((o) => o.textContent)
    ).not.toContain("Loading hearings…");
    expect(screen.getByRole("option", { name: "Help" })).toBeTruthy();
  });

  it("says so when the recordings could not be loaded", async () => {
    mockFailed = true;
    mockItems = [];
    await open();
    expect(screen.getByText(/Some hearings could not be loaded/)).toBeTruthy();
  });

  it("asks for the hearings only while it is open", async () => {
    setup();
    expect(indexCalls.length).toBeGreaterThan(0);
    expect(indexCalls.every((enabled) => enabled === false)).toBe(true);
    const before = indexCalls.length;
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(indexCalls.slice(before).every((enabled) => enabled === true)).toBe(
      true
    );
    await userEvent.keyboard("{Escape}");
    expect(indexCalls[indexCalls.length - 1]).toBe(false);
  });
});

describe("announcements", () => {
  it("says the number of results 400 ms after typing stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<Page />);
    await user.keyboard("{Control>}k{/Control}");
    // Opening says nothing.
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(mockAnnounce).not.toHaveBeenCalled();

    await user.type(input(), "ea/0");
    expect(mockAnnounce).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(mockAnnounce).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(mockAnnounce).toHaveBeenCalledTimes(1);
    expect(mockAnnounce).toHaveBeenLastCalledWith("2 results");

    await user.clear(input());
    await user.type(input(), "HU/");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(mockAnnounce).toHaveBeenLastCalledWith("1 result");

    await user.clear(input());
    await user.type(input(), "zzz");
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(mockAnnounce).toHaveBeenLastCalledWith("No results");
  });
});

describe("the keys", () => {
  it("highlights the first result and opens it with Enter, closing the palette", async () => {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    const options = screen.getAllByRole("option");
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Enter}");
    expect(mockPush).toHaveBeenCalledWith("/recording/jobs/ab-1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the first hearing with Enter when the hearings arrive after it opened", async () => {
    mockItems = [];
    mockLoading = true;
    const user = userEvent.setup();
    const { rerender } = render(<Page />);
    await user.keyboard("{Control>}k{/Control}");
    // Cold open: only the actions, the first of them highlighted.
    expect(
      screen.getAllByRole("option")[0]?.getAttribute("aria-selected")
    ).toBe("true");
    mockItems = THREE;
    mockLoading = false;
    rerender(<Page />);
    const options = screen.getAllByRole("option");
    expect(options[0]?.textContent).toContain("EA/00012/2025");
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(
      options.filter((o) => o.getAttribute("aria-selected") === "true")
    ).toHaveLength(1);
    await user.keyboard("{Enter}");
    expect(mockPush).toHaveBeenCalledWith("/recording/jobs/ab-1");
  });

  it("puts the highlight back on the first result when the query changes it", async () => {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.type(input(), "HU/");
    expect(
      screen.getAllByRole("option")[0]?.getAttribute("aria-selected")
    ).toBe("true");
    await user.keyboard("{Enter}");
    expect(mockPush).toHaveBeenCalledWith("/recording/jobs/ab-2");
  });

  it("moves through the results with the arrow keys while focus stays in the input", async () => {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("{ArrowDown}");
    const options = screen.getAllByRole("option");
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    expect(input().getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    expect(document.activeElement).toBe(input());
    await user.keyboard("{ArrowUp}{ArrowUp}");
    // From the first, Up wraps to the last: Help.
    expect(
      screen
        .getAllByRole("option")
        .find((o) => o.getAttribute("aria-selected") === "true")?.textContent
    ).toBe("Help");
    await user.keyboard("{Enter}");
    expect(mockPush).toHaveBeenCalledWith("/help");
  });

  it("opens an action by clicking it", async () => {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    await user.click(screen.getByRole("option", { name: "All hearings" }));
    expect(mockPush).toHaveBeenCalledWith("/decisions");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape and returns focus to the trigger it was opened from", async () => {
    const user = setup();
    const trigger = screen.getByRole("button", { name: BUTTON });
    await user.click(trigger);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on Escape and returns focus to what had it when the shortcut opened it", async () => {
    const user = setup();
    const before = screen.getByRole("button", { name: "Before" });
    before.focus();
    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(before);
  });

  it("does not take focus back after a result is chosen: the new page's heading has it", async () => {
    const user = setup();
    const before = screen.getByRole("button", { name: "Before" });
    before.focus();
    await user.keyboard("{Control>}k{/Control}{Enter}");
    expect(mockPush).toHaveBeenCalled();
    expect(document.activeElement).not.toBe(before);
  });

  it("does not bind Ctrl N, P, J or K to moving, which would take the shortcut and clash with dictation commands", async () => {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("{Control>}n{/Control}");
    expect(
      screen.getAllByRole("option")[0]?.getAttribute("aria-selected")
    ).toBe("true");
  });
});

describe("the actions", () => {
  async function labels() {
    const user = setup();
    await user.keyboard("{Control>}k{/Control}");
    return within(screen.getByRole("group", { name: "Actions" }))
      .getAllByRole("option")
      .map((option) => option.textContent);
  }

  it("offers the live destinations while the redesign pages are off", async () => {
    expect(await labels()).toEqual([
      "Dictate now",
      "Upload a recording",
      "All hearings",
      "Help",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "Dictate now" }));
    expect(mockPush).toHaveBeenCalledWith("/record?mode=mic");
  });

  it("offers Start a new hearing only while redesign_new_hearing is on", async () => {
    mockFlags = {
      redesign_new_hearing: true,
      hearing_records: true,
      hearing_workspace: true,
    };
    const result = await labels();
    expect(result[0]).toBe("Start a new hearing");
    await userEvent.click(
      screen.getByRole("option", { name: "Start a new hearing" })
    );
    expect(mockPush).toHaveBeenCalledWith("/hearings/new");
  });

  it.each([
    "redesign_new_hearing",
    "hearing_records",
    "hearing_workspace",
  ])("does not offer Start a new hearing with only %s missing", async (missing) => {
    mockFlags = {
      redesign_new_hearing: true,
      hearing_records: true,
      hearing_workspace: true,
      [missing]: false,
    };
    const result = await labels();
    expect(result).not.toContain("Start a new hearing");
    expect(result).toContain("Dictate now");
    expect(result).toContain("Upload a recording");
  });

  it("sends Dictate now to the workspace while hearing_workspace is on", async () => {
    mockFlags = { hearing_workspace: true };
    await labels();
    await userEvent.click(screen.getByRole("option", { name: "Dictate now" }));
    expect(mockPush).toHaveBeenCalledWith("/hearing/current/notes");
  });

  it("sends Upload a recording to Add a recording while redesign_add_recording is on", async () => {
    mockFlags = { redesign_add_recording: true };
    await labels();
    await userEvent.click(
      screen.getByRole("option", { name: "Upload a recording" })
    );
    expect(mockPush).toHaveBeenCalledWith("/hearings/add-recording");
  });

  it("sends All hearings to the Hearings list while redesign_hearings is on", async () => {
    mockFlags = { redesign_hearings: true };
    await labels();
    await userEvent.click(screen.getByRole("option", { name: "All hearings" }));
    expect(mockPush).toHaveBeenCalledWith("/hearings");
  });

  it("hides Dictate now when dictation is switched off", async () => {
    mockDictation = false;
    expect(await labels()).toEqual([
      "Upload a recording",
      "All hearings",
      "Help",
    ]);
  });

  it("hides Dictate now, and All hearings, from someone who cannot dictate (recordings only)", async () => {
    mockPersona = {
      ...ME.judge,
      permissions: ME.judge.permissions.filter((p) => p !== "dictation.use"),
    };
    expect(await labels()).toEqual([
      "Upload a recording",
      "All hearings",
      "Help",
    ]);
    await userEvent.click(screen.getByRole("option", { name: "All hearings" }));
    expect(mockPush).toHaveBeenCalledWith("/recording");
  });
});
