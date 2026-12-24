import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import type {
  TranscriptionJob,
  TranscriptSegment,
} from "@/lib/recording/types";
import {
  hearingOf,
  oneDayHearing,
} from "../../../recording/unit/hearing-fixtures";
import { choosePassageItem } from "./passage-menu";
import { TranscriptTabInWorkspace } from "./render-tab";

// The player, the words-to-check toolbar and the footer line of the workspace's Transcript tab
// (DIAAT-557 / S-3.3, S-3.4, S-3.8), through the tab as the workspace mounts it.

const word = (text: string, confidence: number, at: number) => ({
  text,
  startTime: at,
  endTime: at + 0.5,
  confidence,
});

/** A passage whose words have these confidences, one word each ("one", "two", ...). */
const passage = (
  id: string,
  startTime: number,
  confidences: number[],
  extra: Partial<TranscriptSegment> = {}
): TranscriptSegment => {
  const names = confidences.map((_, i) => `${id}w${i}`);
  return {
    id,
    speaker: "Judge",
    speakerColor: "#000000",
    text: names.join(" "),
    startTime,
    duration: 5,
    confidence: 0.9,
    words: confidences.map((c, i) => word(names[i], c, startTime + i)),
    ...extra,
  };
};

const jobOf = (
  segments: TranscriptSegment[],
  extra: Partial<TranscriptionJob> = {}
): TranscriptionJob => ({
  id: "job-1",
  caseReference: "PA/00001/2025",
  tribunal: "First-tier Tribunal",
  audioFileName: "hearing.mp3",
  uploadedAt: new Date().toISOString(),
  status: "COMPLETED",
  segments,
  accuracy: {
    confidenceScore: 87.4,
    wordsTranscribed: 1000,
    lowConfidenceCount: 3,
    confidenceThreshold: 65,
    hasCorrections: false,
    hasBaseline: false,
  },
  ...extra,
});

// a1 has two runs (a1w1, a1w3), a2 one (a2w0), a3 none.
const SEGMENTS = [
  passage("a1", 0, [0.9, 0.3, 0.9, 0.2]),
  passage("a2", 10, [0.4, 0.9]),
  passage("a3", 20, [0.95, 0.95]),
];

const toolbar = () =>
  document.querySelector<HTMLElement>(
    '[data-slot="words-to-check"]'
  ) as HTMLElement;

describe("the words to check toolbar", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says how many words are to check, the number of underlined runs", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    expect(within(toolbar()).getByText(/3 words/)).toBeDefined();
    expect(document.querySelectorAll("[data-low-confidence]").length).toBe(3);
  });

  it("says 1 word, not 1 words", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf([passage("a", 0, [0.9, 0.2])]))}
      />
    );
    expect(within(toolbar()).getByText(/1 word$/)).toBeDefined();
  });

  it("Next moves focus to each word in turn and wraps round to the first", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    const next = screen.getByRole("button", { name: "Next word to check" });
    const words = Array.from(
      document.querySelectorAll<HTMLElement>("[data-low-confidence]")
    );

    await user.click(next);
    expect(document.activeElement).toBe(words[0]);
    await user.click(next);
    expect(document.activeElement).toBe(words[1]);
    await user.click(next);
    expect(document.activeElement).toBe(words[2]);
    await user.click(next);
    expect(document.activeElement).toBe(words[0]);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("Previous starts at the last word and wraps round to it from the first", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    const previous = screen.getByRole("button", {
      name: "Previous word to check",
    });
    const words = Array.from(
      document.querySelectorAll<HTMLElement>("[data-low-confidence]")
    );

    await user.click(previous);
    expect(document.activeElement).toBe(words[2]);
    await user.click(previous);
    expect(document.activeElement).toBe(words[1]);
    await user.click(previous);
    await user.click(previous);
    expect(document.activeElement).toBe(words[2]);
  });

  it("carries on from the word that has focus", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    const words = Array.from(
      document.querySelectorAll<HTMLElement>("[data-low-confidence]")
    );
    act(() => words[1].focus());
    await user.click(
      screen.getByRole("button", { name: "Next word to check" })
    );
    expect(document.activeElement).toBe(words[2]);
  });

  it("tells a screen reader which word it is at", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    await user.click(
      screen.getByRole("button", { name: "Next word to check" })
    );
    const live = toolbar().querySelector("[aria-live]");
    expect(live?.textContent).toBe("Word 1 of 3 to check.");
  });

  it("does not scroll smoothly when the reader asks for less motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    await user.click(
      screen.getByRole("button", { name: "Next word to check" })
    );
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
      block: "center",
      behavior: "auto",
    });
  });

  it("at none says All words checked and offers no buttons to move", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf([passage("a", 0, [0.9, 0.9])]))}
      />
    );
    expect(within(toolbar()).getByText("All words checked")).toBeDefined();
    expect(
      screen.queryByRole("button", { name: "Next word to check" })
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Previous word to check" })
    ).toBeNull();
  });

  it("counts down as words are accepted, and ends on All words checked", async () => {
    const user = userEvent.setup();
    const done = jobOf([
      { ...SEGMENTS[0], accepted: true },
      { ...SEGMENTS[1], accepted: true },
      SEGMENTS[2],
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ job: done }),
      })
    );
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    expect(within(toolbar()).getByText(/3 words/)).toBeDefined();
    await choosePassageItem(
      user,
      document.getElementById("a1") as HTMLElement,
      "Accept as correct"
    );
    await waitFor(() =>
      expect(within(toolbar()).getByText("All words checked")).toBeDefined()
    );
    expect(document.querySelectorAll("[data-low-confidence]").length).toBe(0);
  });

  it("does not claim all are checked while a day has not been opened", () => {
    const clean = jobOf([passage("a", 0, [0.9, 0.9])], { id: "day-1" });
    const unopened = jobOf([], { id: "day-2", segments: undefined });
    render(
      <TranscriptTabInWorkspace initialHearing={hearingOf([clean, unopened])} />
    );
    expect(within(toolbar()).queryByText("All words checked")).toBeNull();
    expect(
      within(toolbar()).getByText(/No words to check in the days opened/)
    ).toBeDefined();
  });

  it("does not claim all are checked while another day is still transcribing or has failed", () => {
    for (const status of ["PROCESSING", "FAILED"] as const) {
      const { unmount } = render(
        <TranscriptTabInWorkspace
          initialHearing={hearingOf([
            jobOf([passage("a", 0, [0.9, 0.9])], { id: "day-1" }),
            jobOf([], { id: "day-2", status, segments: undefined }),
          ])}
        />
      );
      expect(within(toolbar()).queryByText("All words checked")).toBeNull();
      expect(
        within(toolbar()).getByText(/No words to check in the days opened/)
      ).toBeDefined();
      unmount();
    }
  });

  it("says All words checked when every day shown has been read and has none left", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([
          jobOf([passage("a", 0, [0.9, 0.9])], { id: "day-1" }),
          jobOf([passage("b", 0, [0.9, 0.9])], { id: "day-2" }),
        ])}
      />
    );
    expect(within(toolbar()).getByText("All words checked")).toBeDefined();
  });

  it("steps only through the words of days that are shown, as many as it counts", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([
          jobOf([passage("d1", 0, [0.3, 0.9, 0.2])], { id: "day-1" }),
          jobOf([passage("d2", 0, [0.2, 0.9, 0.3])], { id: "day-2" }),
        ])}
      />
    );
    const choice = screen.getByRole("combobox", { name: "Show" });
    await user.selectOptions(choice, (choice as HTMLSelectElement).options[2]);
    expect(within(toolbar()).getByText(/2 words/)).toBeDefined();

    const next = screen.getByRole("button", { name: "Next word to check" });
    const shown = Array.from(
      document.querySelectorAll<HTMLElement>("[data-low-confidence]")
    ).filter((w) => !w.closest("[hidden]"));
    expect(shown.length).toBe(2);
    // Past the last word: wraps to the first of the day shown, never into the collapsed day.
    await user.click(next);
    await user.click(next);
    expect(document.activeElement).toBe(shown[1]);
    await user.click(next);
    expect(document.activeElement).toBe(shown[0]);
    expect(toolbar().querySelector("[aria-live]")?.textContent).toBe(
      "Word 1 of 2 to check."
    );
    expect(shown[0].closest("[data-day-id]")?.getAttribute("data-day-id")).toBe(
      "day-1"
    );
  });

  it("carries on from where it was when the word it was at has been accepted", async () => {
    const user = userEvent.setup();
    const done = jobOf([
      SEGMENTS[0],
      { ...SEGMENTS[1], accepted: true },
      SEGMENTS[2],
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ job: done }),
      })
    );
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    const next = screen.getByRole("button", { name: "Next word to check" });
    await user.click(next);
    await user.click(next);
    await user.click(next);
    // At the third word (a2w0): accept its passage, which takes the word off the page.
    const third = document.activeElement as HTMLElement;
    expect(third.hasAttribute("data-low-confidence")).toBe(true);
    await choosePassageItem(
      user,
      document.getElementById("a2") as HTMLElement,
      "Accept as correct"
    );
    await waitFor(() =>
      expect(document.querySelectorAll("[data-low-confidence]").length).toBe(2)
    );
    expect(third.isConnected).toBe(false);
    // Nothing follows it now, so Next wraps to the first; Previous goes to the one before it.
    const remaining = Array.from(
      document.querySelectorAll<HTMLElement>("[data-low-confidence]")
    );
    await user.click(
      screen.getByRole("button", { name: "Previous word to check" })
    );
    expect(document.activeElement).toBe(remaining[1]);
  });

  it("is not drawn when no day is shown", async () => {
    const user = userEvent.setup();
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([
          jobOf(SEGMENTS, { id: "day-1" }),
          jobOf(SEGMENTS, { id: "day-2" }),
        ])}
      />
    );
    expect(toolbar()).not.toBeNull();
    const choice = screen.getByRole("combobox", { name: /show/i });
    await user.selectOptions(choice, "none");
    expect(document.querySelector('[data-slot="words-to-check"]')).toBeNull();
  });
});

describe("the key under the toolbar", () => {
  it("explains the dotted and the solid underline, with the live gating", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    expect(
      screen.getByText(
        /Words with a dotted underline had lower recognition confidence\. Check them, then confirm or edit\. Corrected words have a solid underline\./
      )
    ).toBeDefined();
  });

  it("is left out when nothing is underlined", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf([passage("a", 0, [0.9])]))}
      />
    );
    expect(screen.queryByText(/lower recognition confidence/)).toBeNull();
  });
});

describe("the footer line", () => {
  it("always says the transcript is not the official record, with the average confidence", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS))}
      />
    );
    const footer = document.querySelector(
      '[data-slot="transcript-footer"]'
    ) as HTMLElement;
    expect(footer.textContent).toBe(
      "Generated automatically, 87% average word confidence. It is not the official record of proceedings. About this recording"
    );
  });

  it("is still shown, without a percentage, when the day has no accuracy", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={oneDayHearing(jobOf(SEGMENTS, { accuracy: undefined }))}
      />
    );
    const footer = document.querySelector(
      '[data-slot="transcript-footer"]'
    ) as HTMLElement;
    expect(footer.textContent).toBe(
      "Generated automatically. It is not the official record of proceedings. About this recording"
    );
  });

  it("names the day its percentage is for when the hearing has several", () => {
    render(
      <TranscriptTabInWorkspace
        initialHearing={hearingOf([
          jobOf(SEGMENTS, { id: "day-1" }),
          jobOf(SEGMENTS, { id: "day-2" }),
        ])}
      />
    );
    const footer = document.querySelector(
      '[data-slot="transcript-footer"]'
    ) as HTMLElement;
    expect(footer.textContent).toMatch(
      /87% average word confidence for Day 1\./
    );
  });
});

describe("About this recording", () => {
  // The workspace opens the drawer (workspace-8); the tab only shows the controls.
  function Drawer() {
    return <p data-testid="drawer">{useWorkspace()?.drawer ?? "none"}</p>;
  }
  function WithDrawer() {
    const hearing = oneDayHearing(jobOf(SEGMENTS));
    return (
      <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
        <TranscriptHandleProvider>
          <TranscriptTab />
        </TranscriptHandleProvider>
        <Drawer />
      </HearingWorkspaceProvider>
    );
  }

  it("has a toolbar button and a footer link that both open the drawer", async () => {
    const user = userEvent.setup();
    render(<WithDrawer />);
    const buttons = await screen.findAllByRole("button", {
      name: "About this recording",
    });
    expect(buttons).toHaveLength(2);
    for (const button of buttons) {
      await user.click(button);
      expect(screen.getByTestId("drawer").textContent).toBe("about");
    }
  });
});
