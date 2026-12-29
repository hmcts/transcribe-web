import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import {
  DictationDock,
  dockStatus,
  formatElapsed,
  METER_BARS,
} from "@/components/workspace/dictation/dock";
import type { Dictation } from "@/components/workspace/dictation/use-dictation";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";

// DIAAT-547, workspace-14: the floating dictation dock. The dock draws what the dictation hook
// says; these tests give it a hand-made dictation and check names, states, the one live region,
// the timer, the meter, dictation off, the buttons with and without a template, and the height it
// publishes for the footer and the page's scroll padding.

const h = vi.hoisted(() => ({
  dictationEnabled: { current: true },
  decisionTab: { current: false },
  push: vi.fn(),
  onLevel: { current: null as null | ((level: number) => void) },
  levelActive: { current: false },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useDictationEnabled: () => h.dictationEnabled.current,
  useDecisionTab: () => h.decisionTab.current,
}));
vi.mock("@/components/audio/animated-microphone", () => ({
  default: () => null,
  useMicrophoneLevel: (active: boolean, onLevel: (level: number) => void) => {
    h.levelActive.current = active;
    h.onLevel.current = onLevel;
  },
}));

const SECTIONS = [
  { key: "box:background", label: "Background", color: "bg-blue-500" },
  { key: "box:reasons", label: "Reasons", color: "bg-amber-500" },
];

function makeDictation(over: Record<string, unknown> = {}): Dictation {
  return {
    isRecordingActive: false,
    setIsRecordingActive: vi.fn(),
    isCapturingSpeechNow: false,
    speechStatusLabel: null,
    saveStatus: null,
    dictationSections: SECTIONS,
    activeSection: "box:background",
    hasSectionChoice: true,
    hasHearingForm: false,
    hasDictation: false,
    wordCount: 0,
    ...over,
  } as unknown as Dictation;
}

function makeContext(
  over: Partial<DictationContextValue> = {}
): DictationContextValue {
  return {
    templateName: null,
    canSubmit: false,
    isSubmitting: false,
    submitHearing: vi.fn(),
    discardDraft: vi.fn(),
    missingCount: 0,
    wordCount: 0,
    isRecordingActive: false,
    hasDictation: false,
    copyText: vi.fn().mockResolvedValue(undefined),
    clearDictation: vi.fn().mockResolvedValue(undefined),
    hasCopiedText: false,
    ...over,
  };
}

function renderDock(
  dictation: Dictation,
  context: DictationContextValue = makeContext()
) {
  const view = (d: Dictation, c: DictationContextValue) => (
    <DictationContextProvider value={c}>
      <DictationDock dictation={d} />
    </DictationContextProvider>
  );
  const result = render(view(dictation, context));
  return {
    ...result,
    update: (d: Dictation, c: DictationContextValue = context) =>
      result.rerender(view(d, c)),
  };
}

const recordButton = () =>
  screen.getByRole("button", { name: /^(Record|Pause|Resume)/ });

beforeEach(() => {
  h.dictationEnabled.current = true;
  h.decisionTab.current = false;
  h.push.mockClear();
  h.onLevel.current = null;
  h.levelActive.current = false;
});
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.style.removeProperty("--dock-h");
  document.body.innerHTML = "";
});

describe("formatElapsed and dockStatus", () => {
  it("writes mm:ss and keeps counting minutes past 59", () => {
    expect(formatElapsed(0)).toBe("00:00");
    expect(formatElapsed(65)).toBe("01:05");
    expect(formatElapsed(3725)).toBe("62:05");
    expect(formatElapsed(-4)).toBe("00:00");
  });

  it("says Not recording before a start and Paused after one", () => {
    const idle = { isRecordingActive: false, speechLabel: null, section: "A" };
    expect(dockStatus({ ...idle, hasStarted: false })).toEqual({
      text: "Not recording",
      warning: false,
    });
    expect(dockStatus({ ...idle, hasStarted: true })).toEqual({
      text: "Paused",
      warning: false,
    });
  });

  it("names the section while recording, and not when the session is down", () => {
    const on = { isRecordingActive: true, hasStarted: true, section: "Facts" };
    expect(dockStatus({ ...on, speechLabel: "Recording" }).text).toBe(
      "Recording · into Facts"
    );
    expect(dockStatus({ ...on, speechLabel: "Connecting…" }).text).toBe(
      "Connecting… · into Facts"
    );
    expect(
      dockStatus({ ...on, speechLabel: "Reconnecting — not recording" })
    ).toEqual({
      text: "Reconnecting — not recording",
      warning: true,
    });
    expect(dockStatus({ ...on, speechLabel: "Not recording" }).warning).toBe(
      true
    );
    // One box to dictate into: nothing to name.
    expect(
      dockStatus({ ...on, speechLabel: "Recording", section: null }).text
    ).toBe("Recording");
  });
});

describe("the dock's hover colours (G-8)", () => {
  // jsdom has no cascade, so this holds the classes: the Button's default variant sets
  // `[.bn_&]:hover:bg-[color:var(--bn-accent-hover)]`, which turns Record blue and Pause
  // 3.09:1 in dark mode unless the dock replaces it with its own `.bn` hover.
  it.each([
    ["Record", false, "[.bn_&]:hover:bg-[color:var(--bn-rec-hover,#a81f16)]"],
    ["Pause", true, "[.bn_&]:hover:bg-foreground/90"],
  ])("%s keeps its own hover colour under .bn", (_name, active, own) => {
    renderDock(makeDictation({ isRecordingActive: active }));
    const classes = recordButton().className.split(/\s+/);
    expect(classes).toContain(own);
    expect(classes.join(" ")).not.toContain("--bn-accent-hover");
    expect(classes).not.toContain("hover:bg-primary/90");
  });
});

describe("the dock's controls and names", () => {
  it("is a region named Dictation controls, with Record first", () => {
    renderDock(makeDictation());
    const region = screen.getByRole("region", { name: "Dictation controls" });
    const first = region.querySelector("button");
    expect(first).toBe(recordButton());
  });

  it("names Record, Pause and Resume from the visible text, then says where it dictates", () => {
    const { update } = renderDock(makeDictation());
    let button = recordButton();
    // Not a toggle: the name changes (Record, Pause, Resume), so aria-pressed would say it twice (4.1.2).
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    expect(button.textContent?.startsWith("Record")).toBe(true);
    expect(button.getAttribute("aria-label")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Record dictation into Background" })
    ).toBeTruthy();

    update(makeDictation({ isRecordingActive: true }));
    button = recordButton();
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    expect(
      screen.getByRole("button", { name: "Pause dictation into Background" })
    ).toBeTruthy();

    update(makeDictation({ isRecordingActive: false }));
    expect(
      screen.getByRole("button", { name: "Resume dictation into Background" })
    ).toBeTruthy();
  });

  it("follows the section being dictated into", () => {
    renderDock(makeDictation({ activeSection: "box:reasons" }));
    expect(
      screen.getByRole("button", { name: "Record dictation into Reasons" })
    ).toBeTruthy();
  });

  it("names no section when there is only one box to dictate into", () => {
    renderDock(
      makeDictation({
        hasSectionChoice: false,
        dictationSections: [SECTIONS[0]],
      })
    );
    expect(
      screen.getByRole("button", { name: "Record dictation" })
    ).toBeTruthy();
  });

  it("toggles the recording, and keeps focus on the button (Space and Enter)", async () => {
    const user = userEvent.setup();
    const dictation = makeDictation();
    renderDock(dictation);
    const button = recordButton();
    button.focus();
    await user.keyboard(" ");
    await user.keyboard("{Enter}");
    expect(dictation.setIsRecordingActive).toHaveBeenCalledTimes(2);
    const toggle = (dictation.setIsRecordingActive as ReturnType<typeof vi.fn>)
      .mock.calls[0][0];
    expect(toggle(false)).toBe(true);
    expect(toggle(true)).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("has no Submit hearing and no prototype problem menu", () => {
    renderDock(
      makeDictation({ hasHearingForm: true }),
      makeContext({ canSubmit: true })
    );
    expect(screen.queryByRole("button", { name: /submit/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /problem state/i })).toBeNull();
  });
});

describe("the one status line", () => {
  it("is the only live region in the dock, and holds capture and save together", () => {
    const { container } = renderDock(
      makeDictation({
        isRecordingActive: true,
        isCapturingSpeechNow: true,
        speechStatusLabel: "Recording",
        saveStatus: { label: "Saved 14:32", tone: "ok" },
      })
    );
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    const status = screen.getByRole("status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toBe("Recording · into Background·Saved 14:32");
    expect(screen.getByTestId("save-status-label").textContent).toBe(
      "Saved 14:32"
    );
  });

  it.each([
    [
      { speechStatusLabel: "Connecting…" },
      "Connecting… · into Background",
      "ok",
    ],
    [
      { speechStatusLabel: "Recording", isCapturingSpeechNow: true },
      "Recording · into Background",
      "ok",
    ],
    [
      { speechStatusLabel: "Reconnecting — not recording" },
      "Reconnecting — not recording",
      "warning",
    ],
    [{ speechStatusLabel: "Not recording" }, "Not recording", "warning"],
    [{ speechStatusLabel: "Starting…" }, "Starting… · into Background", "ok"],
  ])("says %j", (over, text, tone) => {
    renderDock(makeDictation({ isRecordingActive: true, ...over }));
    const label = screen.getByTestId("speech-status-label");
    expect(label.textContent).toBe(text);
    expect(label.getAttribute("data-tone")).toBe(tone);
  });

  it("says Not recording at the start and Paused after a pause, in the same region", () => {
    const { update } = renderDock(makeDictation());
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Not recording");
    update(
      makeDictation({ isRecordingActive: true, speechStatusLabel: "Recording" })
    );
    update(makeDictation({ isRecordingActive: false }));
    expect(screen.getByRole("status")).toBe(status);
    expect(status.textContent).toBe("Paused");
  });

  it("puts a failed save in words, not colour alone", () => {
    renderDock(
      makeDictation({ saveStatus: { label: "Not saved", tone: "error" } })
    );
    expect(screen.getByTestId("save-status-label").textContent).toBe(
      "Not saved"
    );
    expect(
      screen.getByTestId("save-status-label").getAttribute("data-tone")
    ).toBe("error");
  });
});

describe("the timer", () => {
  it("is a timer named Recording time, at 00:00 to begin with", () => {
    renderDock(makeDictation());
    const timer = screen.getByRole("timer", { name: "Recording time" });
    expect(timer.textContent).toBe("00:00");
  });

  it("runs while speech is captured, holds when paused, and starts again after a clear", () => {
    vi.useFakeTimers();
    const on = {
      isRecordingActive: true,
      isCapturingSpeechNow: true,
      hasDictation: true,
    };
    const { update } = renderDock(makeDictation(on));
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByRole("timer").textContent).toBe("00:03");

    // Paused: held.
    update(makeDictation({ hasDictation: true }));
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("timer").textContent).toBe("00:03");

    // Resumed: carries on from there.
    update(makeDictation(on));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("timer").textContent).toBe("00:05");

    // Cleared while paused: back to nothing, and the button says Record again.
    update(makeDictation({ hasDictation: true }));
    update(makeDictation({ hasDictation: false }));
    expect(screen.getByRole("timer").textContent).toBe("00:00");
    expect(
      screen.getByRole("button", { name: "Record dictation into Background" })
    ).toBeTruthy();
  });

  it("does not count while the session is down", () => {
    vi.useFakeTimers();
    renderDock(
      makeDictation({
        isRecordingActive: true,
        isCapturingSpeechNow: false,
        speechStatusLabel: "Reconnecting — not recording",
      })
    );
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByRole("timer").textContent).toBe("00:00");
  });
});

describe("the level meter", () => {
  const bars = () =>
    Array.from(
      screen.getByTestId("dock-meter").querySelectorAll("i")
    ) as HTMLElement[];

  it("is 14 decorative bars, 4 px tall when nothing is captured", () => {
    renderDock(makeDictation({ isRecordingActive: true }));
    const meter = screen.getByTestId("dock-meter");
    expect(meter.getAttribute("aria-hidden")).toBe("true");
    expect(bars()).toHaveLength(METER_BARS);
    expect(bars().every((bar) => bar.style.height === "4px")).toBe(true);
    // The microphone is not opened for a session that is not capturing.
    expect(h.levelActive.current).toBe(false);
  });

  it("listens to the microphone only while speech is captured, and moves with the level", () => {
    const { update } = renderDock(
      makeDictation({ isRecordingActive: true, isCapturingSpeechNow: true })
    );
    expect(h.levelActive.current).toBe(true);
    act(() => {
      // Every third frame moves the meter.
      for (let frame = 0; frame < 3; frame += 1) h.onLevel.current?.(1);
    });
    expect(bars().at(-1)?.style.height).toBe("24px");
    expect(bars().at(0)?.style.height).toBe("4px");

    // The session fails: back to flat at once.
    update(
      makeDictation({ isRecordingActive: true, isCapturingSpeechNow: false })
    );
    expect(h.levelActive.current).toBe(false);
    expect(bars().every((bar) => bar.style.height === "4px")).toBe(true);
  });
});

describe("dictation switched off", () => {
  it("makes Record aria-disabled with the reason, and does nothing but go to the banner", async () => {
    h.dictationEnabled.current = false;
    const banner = document.createElement("div");
    banner.id = "dictation-switched-off";
    banner.tabIndex = -1;
    banner.scrollIntoView = vi.fn();
    document.body.appendChild(banner);
    const dictation = makeDictation();
    renderDock(dictation);
    const button = recordButton();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(
      button.getAttribute("aria-describedby") ?? ""
    );
    expect(reason?.textContent).toBe("Dictation has been switched off");

    await userEvent.click(button);
    expect(dictation.setIsRecordingActive).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(banner);
    // Not a focus trap: the button is still a button in the tab order.
    expect(button.tabIndex).toBe(0);
  });

  it("still lets a recording that is already under way be paused", async () => {
    h.dictationEnabled.current = false;
    const dictation = makeDictation({ isRecordingActive: true });
    renderDock(dictation);
    const button = recordButton();
    expect(button.getAttribute("aria-disabled")).toBeNull();
    await userEvent.click(button);
    expect(dictation.setIsRecordingActive).toHaveBeenCalledTimes(1);
  });

  it("is enabled, with no reason, when dictation is on", () => {
    renderDock(makeDictation());
    expect(recordButton().getAttribute("aria-disabled")).toBeNull();
    expect(recordButton().getAttribute("aria-describedby")).toBeNull();
  });
});

describe("what sits beside the status", () => {
  it("with no template: Copy text, and Clear dictation once it has been copied", async () => {
    const context = makeContext();
    const { update } = renderDock(makeDictation(), context);
    expect(
      screen.queryByRole("button", { name: "Clear dictation" })
    ).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Copy text" }));
    expect(context.copyText).toHaveBeenCalledTimes(1);

    update(makeDictation(), makeContext({ ...context, hasCopiedText: true }));
    await userEvent.click(
      screen.getByRole("button", { name: "Clear dictation" })
    );
    expect(context.clearDictation).toHaveBeenCalledTimes(1);
  });

  it("with a template: nothing, unless the Decision tab is on, then See the decision", () => {
    const withTemplate = makeDictation({ hasHearingForm: true });
    const { update } = renderDock(
      withTemplate,
      makeContext({ canSubmit: true })
    );
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
    expect(screen.queryByRole("link", { name: /See the decision/ })).toBeNull();

    h.decisionTab.current = true;
    update(withTemplate, makeContext({ canSubmit: true }));
    expect(
      screen
        .getByRole("link", { name: /See the decision/ })
        .getAttribute("href")
    ).toBe("/hearing/current/decision");
    expect(screen.queryByRole("button", { name: "Copy text" })).toBeNull();
  });

  it("goes to the decision of the hearing it is on, never the live draft's, and not from the Decision tab", () => {
    h.decisionTab.current = true;
    const dock = (onDecision: boolean) => (
      <HearingWorkspaceProvider hearingId="hearing-7" initialHearing={null}>
        <DictationContextProvider value={makeContext({ canSubmit: true })}>
          <DictationDock
            dictation={makeDictation({ hasHearingForm: true })}
            onDecision={onDecision}
          />
        </DictationContextProvider>
      </HearingWorkspaceProvider>
    );
    const { rerender } = render(dock(false));
    expect(
      screen
        .getByRole("link", { name: /See the decision/ })
        .getAttribute("href")
    ).toBe("/hearing/hearing-7/decision");

    rerender(dock(true));
    expect(screen.queryByRole("link", { name: /See the decision/ })).toBeNull();
  });

  it("does not offer See the decision without a template", () => {
    h.decisionTab.current = true;
    renderDock(makeDictation());
    expect(screen.queryByRole("link", { name: /See the decision/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy();
  });
});

describe("the space the dock reserves", () => {
  let observed: { callback: () => void; element: Element } | null;
  const realObserver = globalThis.ResizeObserver;
  beforeEach(() => {
    observed = null;
    globalThis.ResizeObserver = class {
      private callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
      }
      observe(element: Element) {
        observed = { callback: this.callback, element };
      }
      unobserve() {
        // nothing to stop
      }
      disconnect() {
        // nothing to stop
      }
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    globalThis.ResizeObserver = realObserver;
  });

  it("publishes its measured height as --dock-h, follows it, and takes it away on unmount", () => {
    let height = 72;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return {
          height: this.dataset.slot === "dictation-dock" ? height : 0,
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          width: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        };
      }
    );
    const { unmount } = renderDock(makeDictation());
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--dock-h")).toBe("72px");
    expect(observed?.element.getAttribute("data-slot")).toBe("dictation-dock");

    // A wrapped dock (a narrow screen) is taller: the footer and scroll padding follow it.
    height = 118;
    act(() => observed?.callback());
    expect(root.style.getPropertyValue("--dock-h")).toBe("118px");

    unmount();
    expect(root.style.getPropertyValue("--dock-h")).toBe("");
    vi.restoreAllMocks();
  });

  it("is centred on the main column: its centre allows for the width Ask takes", () => {
    renderDock(makeDictation());
    const dock = screen.getByRole("region", { name: "Dictation controls" });
    expect(dock.style.left).toBe("calc((100% - var(--ask-w, 0px)) / 2)");
    expect(dock.style.maxWidth).toBe("calc(100% - var(--ask-w, 0px) - 32px)");
    expect(dock.className).toContain("fixed");
    // Below dialogs (z-50) and toasts (z-90).
    expect(dock.className).toContain("z-30");
  });

  it("keeps the end of the transcript 16 px above the dock while dictating", () => {
    const scrollBy = vi.fn();
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    const tail = document.createElement("div");
    tail.setAttribute("data-transcript-tail", "");
    document.body.appendChild(tail);
    const rect = (top: number, bottom: number) =>
      ({ top, bottom, height: bottom - top }) as DOMRect;
    tail.getBoundingClientRect = () => rect(690, 700);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.slot === "dictation-dock"
          ? rect(650, 722)
          : rect(0, 0);
      }
    );
    const base = { isRecordingActive: true, isCapturingSpeechNow: true };
    const { update } = renderDock(makeDictation({ ...base, wordCount: 1 }));
    // Room is 650 - 16 = 634; the tail ends at 700: scroll by 66.
    expect(scrollBy).toHaveBeenLastCalledWith({
      top: 66,
      behavior: "instant",
    });

    scrollBy.mockClear();
    tail.getBoundingClientRect = () => rect(600, 620);
    update(makeDictation({ ...base, wordCount: 2 }));
    expect(scrollBy).not.toHaveBeenCalled();

    // Not while paused: the page is the judge's to scroll.
    tail.getBoundingClientRect = () => rect(690, 700);
    update(makeDictation({ isRecordingActive: false, wordCount: 3 }));
    expect(scrollBy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("clicking the dock", () => {
  it("fires a click on Record only once", () => {
    const dictation = makeDictation();
    renderDock(dictation);
    fireEvent.click(recordButton());
    expect(dictation.setIsRecordingActive).toHaveBeenCalledTimes(1);
  });
});
