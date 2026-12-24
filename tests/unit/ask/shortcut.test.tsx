import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import { useAskShortcut } from "@/components/workspace/ask/use-ask-shortcut";
import { altDigit } from "@/components/workspace/dictation/notes-tab";
import { announce } from "@/lib/announce";
import { flags, media, setNarrow, stubMedia } from "./ask-flags";
import { Page } from "./ask-slot-harness";

vi.mock("@/lib/announce", () => ({ announce: vi.fn() }));
vi.mock("@/providers/runtime-flags", async () =>
  (await import("./ask-flags")).askFlagsMock()
);
vi.mock("@/components/workspace/workspace-context", async () =>
  (await import("./ask-flags")).askWorkspaceMock()
);
vi.mock("@/providers/transcripts", async () =>
  (await import("./ask-flags")).askTranscriptsMock()
);
vi.mock("@/providers/jurisdiction", async () =>
  (await import("./ask-flags")).askJurisdictionMock()
);
vi.mock("next/navigation", async () =>
  (await import("./ask-flags")).askNavigationMock()
);

const announced = () => vi.mocked(announce).mock.calls.map((c) => c[0]);

/** Press Alt+A (or anything else) on `target`; returns the event so a test can read defaultPrevented. */
function press(
  init: KeyboardEventInit,
  target: EventTarget = document.body
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}
const altA = (extra: KeyboardEventInit = {}) =>
  press({ code: "KeyA", key: "a", altKey: true, ...extra });

const box = () => document.getElementById("ask-in");
const pill = () => document.getElementById("ask-pill");
const panel = () => document.getElementById("ask-panel");

beforeEach(() => {
  stubMedia();
  vi.mocked(announce).mockClear();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("Alt+A, the matrix", () => {
  it("does nothing with hearing_assistant off: no panel, no bar, key left alone", () => {
    flags.assistant = false;
    render(<Page />);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
    const event = altA();
    expect(event.defaultPrevented).toBe(false);
    expect(panel()).toBeNull();
    expect(announced()).toEqual([]);
  });

  it("does nothing with hearing_workspace off", () => {
    flags.workspace = false;
    render(<Page />);
    expect(panel()).toBeNull();
    expect(altA().defaultPrevented).toBe(false);
  });

  it("does nothing off a hearing's route (no hearing id)", () => {
    render(<Page hearingId={null} />);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
    expect(altA().defaultPrevented).toBe(false);
  });

  it("opens a minimised panel and puts the cursor in the box (narrow: starts as the bar)", async () => {
    media.narrow = true;
    render(<Page />);
    expect(panel()).toBeNull();
    expect(pill()).not.toBeNull();
    const event = altA();
    expect(event.defaultPrevented).toBe(true);
    expect(panel()?.getAttribute("data-mode")).toBe("sheet");
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(pill()).toBeNull();
  });

  it("opens a minimised wide panel too", async () => {
    render(<Page />);
    act(() => screen.getByRole("button", { name: "Minimise Ask" }).click());
    expect(panel()).toBeNull();
    const event = altA();
    expect(event.defaultPrevented).toBe(true);
    expect(panel()?.getAttribute("data-mode")).toBe("docked");
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("focuses the box of a docked panel and says so, leaving the panel open", async () => {
    render(<Page />);
    expect(panel()?.getAttribute("data-mode")).toBe("docked");
    screen.getByRole("button", { name: "site header" }).focus();
    const event = altA();
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect(panel()).not.toBeNull();
    expect(announced()).toContain("Ask about this hearing");
  });

  it("closes a sheet, returns focus to the bar and says the conversation is kept", async () => {
    media.narrow = true;
    render(<Page />);
    altA();
    await waitFor(() => expect(document.activeElement).toBe(box()));
    const event = altA();
    expect(event.defaultPrevented).toBe(true);
    expect(panel()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(pill()));
    expect(announced()).toContain("Ask minimised. Your conversation is kept.");
  });

  it("works by code, so Option+A on a Mac (which types a-ring) is caught", () => {
    render(<Page />);
    const event = press({ code: "KeyA", key: "å", altKey: true });
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    ["Ctrl (also AltGr on Windows)", { ctrlKey: true }],
    ["Meta", { metaKey: true }],
    ["Shift", { shiftKey: true }],
  ])("does nothing with %s added, and leaves the key alone", (_n, extra) => {
    media.narrow = true;
    render(<Page />);
    const event = altA(extra);
    expect(event.defaultPrevented).toBe(false);
    expect(panel()).toBeNull();
    expect(announced()).toEqual([]);
  });

  it("ignores A without Alt, and Alt with another key", () => {
    media.narrow = true;
    render(<Page />);
    expect(press({ code: "KeyA", key: "a" }).defaultPrevented).toBe(false);
    expect(
      press({ code: "KeyB", key: "b", altKey: true }).defaultPrevented
    ).toBe(false);
    expect(panel()).toBeNull();
  });

  it.each([
    ["a dialog", "dialog"],
    ["an alert dialog", "alertdialog"],
  ])("is ignored with %s open, the feedback form among them", (_n, role) => {
    media.narrow = true;
    render(<Page />);
    const dialog = document.createElement("div");
    dialog.setAttribute("role", role);
    document.body.appendChild(dialog);
    const event = altA();
    expect(event.defaultPrevented).toBe(false);
    expect(panel()).toBeNull();
    dialog.remove();
    expect(altA().defaultPrevented).toBe(true);
  });

  it("stops listening when the page leaves the hearing", () => {
    media.narrow = true;
    const { unmount } = render(<Page />);
    unmount();
    expect(altA().defaultPrevented).toBe(false);
  });

  it("stops listening when the flag turns off", () => {
    media.narrow = true;
    const { rerender } = render(<Page />);
    flags.assistant = false;
    rerender(<Page />);
    expect(altA().defaultPrevented).toBe(false);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
  });

  it("is a no-op when disabled (the hook's own switch)", () => {
    function Bare({ enabled }: { enabled: boolean }) {
      useAskShortcut(enabled);
      return null;
    }
    render(
      <Page>
        <Bare enabled={false} />
      </Page>
    );
    // Only the slot's own listener is on (docked: it acts). The bare hook added none of its own.
    expect(altA().defaultPrevented).toBe(true);
    expect(
      announced().filter((a) => a === "Ask about this hearing")
    ).toHaveLength(1);
  });

  it("advertises the shortcut on the bar (AC-X5: a modifier, no single-key shortcut)", () => {
    media.narrow = true;
    render(<Page />);
    expect(pill()?.getAttribute("aria-keyshortcuts")).toBe("Alt+A");
  });

  it("keeps the conversation and the question box text through the shortcut", async () => {
    let ask: ReturnType<typeof useAsk> | undefined;
    function Probe() {
      ask = useAsk();
      return null;
    }
    render(
      <Page>
        <Probe />
      </Page>
    );
    act(() => ask?.setDraft("what was said"));
    act(() => screen.getByRole("button", { name: "Minimise Ask" }).click());
    altA();
    await waitFor(() => expect(document.activeElement).toBe(box()));
    expect((box() as HTMLTextAreaElement).value).toBe("what was said");
  });

  it("follows the breakpoint: crossing it changes docked to the bar and back", () => {
    render(<Page />);
    setNarrow(true);
    // Narrow starts as the bar, wide's panel is not shown.
    expect(panel()).toBeNull();
    setNarrow(false);
    expect(panel()?.getAttribute("data-mode")).toBe("docked");
    expect(media.listeners.size).toBeGreaterThan(0);
  });
});

describe("Alt+A and the Notes tab's Alt+digit, both ways", () => {
  it("Alt+A is not an Alt+digit, so Notes never takes it", () => {
    expect(
      altDigit(
        new KeyboardEvent("keydown", {
          code: "KeyA",
          key: "a",
          altKey: true,
        })
      )
    ).toBeNull();
    expect(
      altDigit(
        new KeyboardEvent("keydown", {
          code: "Digit1",
          key: "1",
          altKey: true,
        })
      )
    ).toBe(1);
  });

  it("Alt+digit in the Ask box is not Ask's: it does not act and is not prevented by Ask", async () => {
    render(<Page />);
    const event = press(
      { code: "Digit1", key: "1", altKey: true },
      box() ?? document.body
    );
    expect(event.defaultPrevented).toBe(false);
    expect(announced()).toEqual([]);
    expect(panel()).not.toBeNull();
  });

  it("an Alt+digit listener that ignores #ask-panel (Notes) still hears Alt+digit elsewhere while Ask is docked", () => {
    render(<Page />);
    const seen: string[] = [];
    const onKey = (event: KeyboardEvent) => {
      if (altDigit(event) === null) return;
      if (event.target instanceof Element && event.target.closest("#ask-panel"))
        return;
      seen.push("notes");
    };
    document.addEventListener("keydown", onKey);
    press({ code: "Digit2", key: "2", altKey: true });
    press({ code: "Digit2", key: "2", altKey: true }, box() ?? document.body);
    press({ code: "KeyA", key: "a", altKey: true });
    document.removeEventListener("keydown", onKey);
    expect(seen).toEqual(["notes"]);
  });
});
