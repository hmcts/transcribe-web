import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-545 and DIAAT-557/558 (decision-19, SD-11): the Quote button and the "In decision" badge of a
// transcript passage, through the passage row's slots and the quotes provider. The client's calls are
// answered by the test; the toast store is read.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  addQuote: vi.fn(),
  removeQuote: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  addQuote: h.addQuote,
  removeQuote: h.removeQuote,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: h.push }) }));
// Ask offers Quote only on a recording the hearing still has.
let workspaceDays: { id: string; segments?: { id: string }[] }[] = [
  { id: "job-day-1" },
];
let workspaceLoaded: ReadonlySet<string> = new Set();
vi.mock("@/components/workspace/workspace-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/components/workspace/workspace-context")
  >()),
  useWorkspace: () => ({
    hearing: { days: workspaceDays },
    state: { loadedDayIds: workspaceLoaded },
  }),
}));

import { AskSources } from "@/components/ask/ask-sources";
import {
  DecisionStateProvider,
  useDecisionState,
} from "@/components/workspace/decision/use-decision-state";
import {
  QuotesProvider,
  QuoteViewProvider,
} from "@/components/workspace/decision/use-quotes";
import { PassageRow } from "@/components/workspace/transcript/passage-row";
import {
  InDecisionBadge,
  QuoteButton,
} from "@/components/workspace/transcript/quote-button";
import { DecisionError } from "@/lib/decision/errors";
import { QUOTE_ADD_UNSAVED, QUOTE_ISSUED } from "@/lib/decision/quotes";
import type { DecisionDocument, Quote } from "@/lib/decision/types";
import type { TranscriptSegment } from "@/lib/recording/types";
import { toastStore } from "@/lib/toast";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  issuedDocument,
} from "../../fixtures/decision-document";
import { waitForToastsToGo } from "../../toast-helpers";
import "../workspace/dom-matchers";

waitForToastsToGo();

const JOB = "job-day-1";
const SEG_A = `seg_${"a".repeat(32)}`;
const SEG_B = `seg_${"b".repeat(32)}`;

function passage(id: string, startTime: number): TranscriptSegment {
  return {
    id,
    speaker: "Ms Okafor",
    speakerColor: "#6d28d9",
    text: `Words of ${id.slice(4, 6)}.`,
    startTime,
    duration: 5,
  };
}

function quoteOf(over: Partial<Quote> = {}): Quote {
  return {
    id: "q-1",
    recording_id: JOB,
    day: "2026-12-14",
    segment_id: SEG_A,
    start_time: 829,
    speaker: "Ms Okafor",
    text: "Words of aa.",
    section_tag: "Evidence",
    unconfirmed_words: false,
    segment_present: true,
    ...over,
  };
}

function withQuotes(
  doc: DecisionDocument,
  ...quotes: Quote[]
): DecisionDocument {
  return { ...doc, state: doc.state === "none" ? "draft" : doc.state, quotes };
}

function Rows({
  dayLabel,
  jobId = JOB,
}: {
  dayLabel?: string;
  jobId?: string;
}) {
  return (
    <ul>
      {[
        [SEG_A, 829],
        [SEG_B, 61],
      ].map(([id, time]) => (
        <li key={id as string}>
          <PassageRow
            segment={passage(id as string, time as number)}
            onSeek={() => undefined}
            onCorrect={async () => undefined}
            actions={
              <QuoteButton
                jobId={jobId}
                segmentId={id as string}
                time={time as number}
                dayLabel={dayLabel}
              />
            }
            badges={<InDecisionBadge jobId={jobId} segmentId={id as string} />}
          />
        </li>
      ))}
    </ul>
  );
}

function renderRows(props: { dayLabel?: string; jobId?: string } = {}) {
  return render(
    <QuotesProvider hearingId="hearing-1">
      <Rows {...props} />
    </QuotesProvider>
  );
}

const buttonA = () =>
  screen.getByRole("button", { name: /^Quoted? passage at 13:49/ });
const toasts = () => toastStore.getSnapshot();

// The page's announcer, as the shell mounts it (`components/shell/live-regions.tsx`).
beforeEach(() => {
  if (!document.getElementById("sr-status")) {
    const region = document.createElement("div");
    region.id = "sr-status";
    region.setAttribute("role", "status");
    document.body.append(region);
  }
});

beforeEach(() => {
  h.getDecision.mockReset();
  h.addQuote.mockReset();
  h.removeQuote.mockReset();
  h.push.mockReset();
  h.getDecision.mockResolvedValue(completeDocument());
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the Quote button", () => {
  it("is named from its visible word, and has no pressed state", async () => {
    renderRows();
    const button = await screen.findByRole("button", {
      name: "Quote passage at 13:49 in the decision",
    });
    expect(button.textContent).toMatch(/^Quote/);
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(
      screen.getByRole("button", {
        name: "Quote passage at 1:01 in the decision",
      })
    ).toBeDefined();
    expect(screen.queryByText("In decision")).toBeNull();
  });

  it("reads Quoted (the name carries the state, no aria-pressed), with the badge, when the passage is in the decision", async () => {
    h.getDecision.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    renderRows();
    const button = await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
    expect(button.textContent).toMatch(/^Quoted/);
    expect(button).not.toHaveAttribute("aria-pressed");
    // Only the quoted passage has the badge; its text says it, not its colour.
    expect(screen.getAllByText("In decision")).toHaveLength(1);
    expect(
      screen.getByRole("button", {
        name: "Quote passage at 1:01 in the decision",
      })
    ).not.toHaveAttribute("aria-pressed");
  });

  it("puts the day in the name on a hearing of several days", async () => {
    renderRows({ dayLabel: "Day 2" });
    expect(
      await screen.findByRole("button", {
        name: "Quote passage at day 2, 13:49 in the decision",
      })
    ).toBeDefined();
  });

  it("matches a quote by the job as well as the segment", async () => {
    h.getDecision.mockResolvedValue(
      withQuotes(completeDocument(), quoteOf({ recording_id: "job-day-2" }))
    );
    renderRows();
    await screen.findByRole("button", {
      name: "Quote passage at 13:49 in the decision",
    });
    expect(screen.queryByText("In decision")).toBeNull();
  });
});

describe("quoting a passage", () => {
  it("sends ids only, then shows Quoted and the badge, and says where it went with a View action", async () => {
    const user = userEvent.setup();
    h.addQuote.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    renderRows();
    const button = await screen.findByRole("button", {
      name: "Quote passage at 13:49 in the decision",
    });
    await user.click(button);

    expect(h.addQuote).toHaveBeenCalledWith("hearing-1", {
      job_id: JOB,
      segment_id: SEG_A,
    });
    await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
    expect(screen.getAllByText("In decision")).toHaveLength(1);
    // The same element keeps focus after the change (P:2679).
    expect(buttonA()).toBe(button);
    expect(button).toHaveFocus();

    expect(toasts()).toHaveLength(1);
    const [toast] = toasts();
    expect(toast.kind).toBe("success");
    expect(toast.message).toBe(
      "Quoted in the decision under “Evidence”, with a link to 13:49."
    );
    expect(toast.action?.label).toBe("View");
    act(() => {
      toast.action?.onClick?.({} as never);
    });
    expect(h.push).toHaveBeenCalledWith("/hearing/hearing-1/decision");
  });

  it("names the section the server chose, from the quote it stored", async () => {
    const user = userEvent.setup();
    const doc = completeDocument();
    doc.blocks.Reasons = {
      ...doc.blocks.Reasons,
      label: "Reasons for decision",
    };
    h.getDecision.mockResolvedValue(doc);
    h.addQuote.mockResolvedValue(
      withQuotes(doc, quoteOf({ section_tag: "Reasons" }))
    );
    renderRows();
    await user.click(
      await screen.findByRole("button", { name: /^Quote passage at 13:49/ })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toContain("under “Reasons for decision”");
  });

  it("asks for a check of the words when the quote has unconfirmed words", async () => {
    const user = userEvent.setup();
    h.addQuote.mockResolvedValue(
      withQuotes(completeDocument(), quoteOf({ unconfirmed_words: true }))
    );
    renderRows();
    await user.click(
      await screen.findByRole("button", { name: /^Quote passage at 13:49/ })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toBe(
      "Quoted in the decision under “Evidence”, with a link to 13:49. Check the words in this passage before you rely on it."
    );
  });

  it("ignores a second press while the call is out", async () => {
    const user = userEvent.setup();
    let finish: (doc: DecisionDocument) => void = () => undefined;
    h.addQuote.mockReturnValue(
      new Promise<DecisionDocument>((resolve) => {
        finish = resolve;
      })
    );
    renderRows();
    const button = await screen.findByRole("button", {
      name: /^Quote passage at 13:49/,
    });
    await user.click(button);
    await user.click(button);
    expect(h.addQuote).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(withQuotes(completeDocument(), quoteOf()));
    });
  });
});

describe("taking a quote out", () => {
  it("pressing Quoted removes it by its id, leaves focus on the button and says so", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    h.removeQuote.mockResolvedValue(withQuotes(completeDocument()));
    renderRows();
    const button = await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
    await user.click(button);

    expect(h.removeQuote).toHaveBeenCalledWith("hearing-1", "q-1");
    expect(h.addQuote).not.toHaveBeenCalled();
    await screen.findByRole("button", {
      name: "Quote passage at 13:49 in the decision",
    });
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(button).toHaveFocus();
    expect(screen.queryByText("In decision")).toBeNull();
    expect(toasts().map((t) => t.message)).toEqual([
      "Quote at 13:49 taken out of the decision.",
    ]);
  });
});

describe("a source in Ask (DIAAT-545 AC 7.1.1)", () => {
  const source = {
    n: 1,
    dayId: JOB,
    day: "2026-12-14",
    segmentId: SEG_A,
    startTime: 829,
    speaker: "Ms Okafor",
    text: "Words of aa.",
    checkWords: false,
  };
  const sources = () => (
    <AskSources
      sources={[source]}
      severalDays={false}
      noteWordsToCheck={false}
      shownPlace={null}
      onShowPassage={vi.fn()}
    />
  );

  it("has the transcript's Quote button, which puts the passage in the decision", async () => {
    const user = userEvent.setup();
    h.addQuote.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    render(<QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>);
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    expect(h.addQuote).toHaveBeenCalledWith("hearing-1", {
      job_id: JOB,
      segment_id: SEG_A,
    });
    await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
  });

  it("saves what is typed in the Decision tab first, and adds nothing when it can't", async () => {
    const user = userEvent.setup();
    const flush = vi.fn().mockResolvedValue(false);
    function DecisionTabOpen() {
      const register = useDecisionState()?.registerFlush;
      useEffect(() => {
        register?.(flush);
        return () => register?.(null);
      }, [register]);
      return null;
    }
    render(
      <DecisionStateProvider enabled hearingId="hearing-1" templateId="t-1">
        <DecisionTabOpen />
        <QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>
      </DecisionStateProvider>
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    await waitFor(() => expect(flush).toHaveBeenCalled());
    expect(h.addQuote).not.toHaveBeenCalled();
    // Shown by the button, and announced through the page's announcer (`#sr-status`).
    expect(await screen.findByText(QUOTE_ADD_UNSAVED)).toBeInTheDocument();
    await waitFor(() =>
      expect(document.getElementById("sr-status")?.textContent).toBe(
        QUOTE_ADD_UNSAVED
      )
    );
  });

  it("shares one provider with the transcript, so a press in one is pending in the other", async () => {
    const user = userEvent.setup();
    let answer: (doc: DecisionDocument) => void = () => undefined;
    h.addQuote.mockReturnValue(
      new Promise<DecisionDocument>((resolve) => {
        answer = resolve;
      })
    );
    render(
      <QuotesProvider hearingId="hearing-1">
        {sources()}
        <QuotesProvider hearingId="hearing-1">
          <QuoteButton jobId={JOB} segmentId={SEG_A} time={829} />
        </QuotesProvider>
      </QuotesProvider>
    );
    const [inAsk, inTranscript] = await screen.findAllByRole("button", {
      name: "Quote passage at 13:49 in the decision",
    });
    await user.click(inAsk);
    await user.click(inTranscript);
    expect(h.addQuote).toHaveBeenCalledTimes(1);
    await act(async () => answer(withQuotes(completeDocument(), quoteOf())));
    expect(
      await screen.findAllByRole("button", {
        name: "Quoted passage at 13:49 in the decision",
      })
    ).toHaveLength(2);
  });

  it("turning the provider on never remounts what it holds (a recording goes on)", () => {
    const mounted = vi.fn();
    function Recording() {
      useEffect(() => {
        mounted();
      }, []);
      return null;
    }
    const { rerender } = render(
      <QuotesProvider hearingId="hearing-1" enabled={false}>
        <Recording />
      </QuotesProvider>
    );
    rerender(
      <QuotesProvider hearingId="hearing-1" enabled>
        <Recording />
      </QuotesProvider>
    );
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  it("a Decision tab that opens while a quote is out waits for it", async () => {
    const user = userEvent.setup();
    let answer: (doc: DecisionDocument) => void = () => undefined;
    h.addQuote.mockReturnValue(
      new Promise<DecisionDocument>((resolve) => {
        answer = resolve;
      })
    );
    const steps: string[] = [];
    const hold = vi.fn(async (operation: () => Promise<unknown>) => {
      steps.push("held");
      await operation();
      steps.push("released");
    });
    let open: () => void = () => undefined;
    function LateDecisionTab() {
      const state = useDecisionState();
      open = () => state?.registerHold(hold as never);
      return null;
    }
    render(
      <DecisionStateProvider enabled hearingId="hearing-1" templateId="t-1">
        <LateDecisionTab />
        <QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>
      </DecisionStateProvider>
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    act(() => open());
    expect(steps).toEqual(["held"]);
    await act(async () => answer(withQuotes(completeDocument(), quoteOf())));
    await waitFor(() => expect(steps).toEqual(["held", "released"]));
  });

  it("passes a quote that got no answer on to a Decision tab opened while it was out, so it reads before saving", async () => {
    const user = userEvent.setup();
    let fail: (error: unknown) => void = () => undefined;
    h.addQuote.mockReturnValue(
      new Promise<DecisionDocument>((_resolve, reject) => {
        fail = reject;
      })
    );
    let outcome: string | null = null;
    const hold = vi.fn(async (operation: () => Promise<unknown>) => {
      try {
        await operation();
        outcome = "answered";
      } catch (error) {
        outcome =
          error instanceof DecisionError
            ? `no answer ${error.status}`
            : "failed";
      }
    });
    let open: () => void = () => undefined;
    function LateDecisionTab() {
      const state = useDecisionState();
      open = () => state?.registerHold(hold as never);
      return null;
    }
    render(
      <DecisionStateProvider enabled hearingId="hearing-1" templateId="t-1">
        <LateDecisionTab />
        <QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>
      </DecisionStateProvider>
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    act(() => open());
    await act(async () =>
      fail(
        new DecisionError({ status: 0, code: "timeout", message: "no answer" })
      )
    );
    // The tab's hold is told: it reads the decision before its saves go on.
    await waitFor(() => expect(outcome).toBe("no answer 0"));
  });

  it("is not offered on a loaded day with no passages (an empty transcript)", async () => {
    workspaceLoaded = new Set([JOB]);
    render(<QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>);
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await screen.findByRole("button", { name: /^Play from/ });
    expect(screen.queryByRole("button", { name: /^Quote/ })).toBeNull();
    workspaceLoaded = new Set();
  });

  it("holds the Decision tab's saves while the quote is out", async () => {
    const user = userEvent.setup();
    const steps: string[] = [];
    const hold = vi.fn(async (operation: () => Promise<unknown>) => {
      steps.push("hold");
      const out = await operation();
      steps.push("release");
      return out;
    });
    h.addQuote.mockImplementation(async () => {
      steps.push("add");
      return withQuotes(completeDocument(), quoteOf());
    });
    function DecisionTabOpen() {
      const state = useDecisionState();
      useEffect(() => {
        state?.registerHold(hold as never);
        return () => state?.registerHold(null);
      }, [state?.registerHold]);
      return null;
    }
    render(
      <DecisionStateProvider enabled hearingId="hearing-1" templateId="t-1">
        <DecisionTabOpen />
        <QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>
      </DecisionStateProvider>
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    await waitFor(() => expect(steps).toEqual(["hold", "add", "release"]));
  });

  it("keeps the action chosen at the press: a passage quoted meanwhile is not taken out", async () => {
    const user = userEvent.setup();
    let saved: (done: boolean) => void = () => undefined;
    const flush = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          saved = resolve;
        })
    );
    let applyShared: (doc: DecisionDocument) => void = () => undefined;
    function DecisionTabOpen() {
      const state = useDecisionState();
      applyShared = state?.load.apply ?? applyShared;
      useEffect(() => {
        state?.registerFlush(flush);
        return () => state?.registerFlush(null);
      }, [state?.registerFlush]);
      return null;
    }
    render(
      <DecisionStateProvider enabled hearingId="hearing-1" templateId="t-1">
        <DecisionTabOpen />
        <QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>
      </DecisionStateProvider>
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    // The save lands, and with it a decision where the passage is quoted already.
    act(() => applyShared(withQuotes(completeDocument(), quoteOf())));
    await act(async () => saved(true));
    expect(h.removeQuote).not.toHaveBeenCalled();
    expect(h.addQuote).not.toHaveBeenCalled();
  });

  it("is not there for a recording the hearing no longer has", async () => {
    render(
      <QuotesProvider hearingId="hearing-1">
        <AskSources
          sources={[{ ...source, dayId: "deleted-day" }]}
          severalDays={false}
          noteWordsToCheck={false}
          shownPlace={null}
          onShowPassage={vi.fn()}
        />
      </QuotesProvider>
    );
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /^Play from/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Quote/ })).toBeNull();
  });

  it("is not offered for a passage the loaded transcript no longer has (merged away)", async () => {
    workspaceDays = [{ id: JOB, segments: [{ id: SEG_B }] }];
    render(<QuotesProvider hearingId="hearing-1">{sources()}</QuotesProvider>);
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await screen.findByRole("button", { name: /^Play from/ });
    expect(screen.queryByRole("button", { name: /^Quote/ })).toBeNull();
    workspaceDays = [{ id: JOB }];
  });

  it("View in the toast goes to the decision and lets Ask get out of the way", async () => {
    const user = userEvent.setup();
    const onView = vi.fn();
    h.addQuote.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    render(
      <QuotesProvider hearingId="hearing-1">
        <QuoteViewProvider value={onView}>{sources()}</QuoteViewProvider>
      </QuotesProvider>
    );
    await user.click(
      await screen.findByRole("button", {
        name: "Quote passage at 13:49 in the decision",
      })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    act(() => toasts()[0].action?.onClick?.({} as never));
    expect(h.push).toHaveBeenCalled();
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it("is not there where a quote can't be made (no quotes provider)", () => {
    render(sources());
    expect(screen.getByRole("button", { name: /^Play from/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Quote/ })).toBeNull();
  });
});

describe("an issued decision", () => {
  it("keeps the button, aria-disabled, with the reason as its description, and does nothing", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue({
      ...issuedDocument(),
      quotes: [quoteOf()],
    });
    renderRows();
    const quoted = await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
    const other = screen.getByRole("button", {
      name: "Quote passage at 1:01 in the decision",
    });
    for (const button of [quoted, other]) {
      expect(button).toHaveAttribute("aria-disabled", "true");
      expect(button).toBeEnabled();
      const ids = button.getAttribute("aria-describedby")?.split(" ") ?? [];
      const reason = ids
        .map((id) => document.getElementById(id)?.textContent)
        .join(" ");
      expect(reason).toContain(QUOTE_ISSUED);
    }
    await user.click(quoted);
    await user.click(other);
    expect(h.addQuote).not.toHaveBeenCalled();
    expect(h.removeQuote).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
    // Still quoted: the quote is in the issued decision (the name says so).
    expect(quoted.textContent).toMatch(/^Quoted/);
    expect(quoted).not.toHaveAttribute("aria-pressed");
  });

  it("learns that it was issued from a refusal, takes the document it carries and says why", async () => {
    const user = userEvent.setup();
    h.addQuote.mockRejectedValue(
      new DecisionError({
        status: 409,
        code: "decision_issued",
        message: "x",
        document: issuedDocument(),
      })
    );
    renderRows();
    const button = await screen.findByRole("button", {
      name: /^Quote passage at 13:49/,
    });
    await user.click(button);
    await waitFor(() =>
      expect(button).toHaveAttribute("aria-disabled", "true")
    );
    expect(document.body.textContent).toContain(QUOTE_ISSUED);
    expect(toasts()).toHaveLength(0);
  });
});

describe("a quote that could not be made", () => {
  it("says so next to the button, keeps the page as it was, and says nothing in a toast", async () => {
    const user = userEvent.setup();
    h.addQuote.mockRejectedValue(
      new DecisionError({ status: 500, code: "unknown", message: "boom" })
    );
    renderRows();
    const button = await screen.findByRole("button", {
      name: /^Quote passage at 13:49/,
    });
    await user.click(button);
    const row = button.closest("[data-slot='passage-row']") as HTMLElement;
    await within(row).findAllByText("The quote couldn't be added. Try again.");
    expect(button).not.toHaveAttribute("aria-pressed");
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    expect(toasts()).toHaveLength(0);
    expect(screen.queryByText("In decision")).toBeNull();

    // Trying again clears it.
    h.addQuote.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    await user.click(button);
    await waitFor(() =>
      expect(
        within(row).queryByText("The quote couldn't be added. Try again.")
      ).toBeNull()
    );
  });

  it("says a section is missing for no_quote_target", async () => {
    const user = userEvent.setup();
    h.addQuote.mockRejectedValue(
      new DecisionError({ status: 409, code: "no_quote_target", message: "x" })
    );
    renderRows();
    await user.click(
      await screen.findByRole("button", { name: /^Quote passage at 13:49/ })
    );
    await screen.findAllByText(
      "This decision has no dictated section to quote into."
    );
  });

  it("says a quote could not be taken out in its own words", async () => {
    const user = userEvent.setup();
    h.getDecision.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    h.removeQuote.mockRejectedValue(
      new DecisionError({ status: 500, code: "unknown", message: "boom" })
    );
    renderRows();
    await user.click(
      await screen.findByRole("button", { name: /^Quoted passage at 13:49/ })
    );
    await screen.findAllByText("The quote couldn't be taken out. Try again.");
    expect(buttonA()).not.toHaveAttribute("aria-pressed");
  });
});

describe("where it is not offered", () => {
  const noButtons = () =>
    screen.queryAllByRole("button", { name: /^Quoted? / });

  it("without a provider", () => {
    render(<Rows />);
    expect(noButtons()).toHaveLength(0);
    expect(screen.queryByText("In decision")).toBeNull();
  });

  it("when the template has no dictated box", async () => {
    const doc = completeDocument();
    doc.blocks = Object.fromEntries(
      Object.entries(doc.blocks).filter(([, b]) => b.kind !== "dictated")
    );
    h.getDecision.mockResolvedValue(doc);
    renderRows();
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await act(async () => undefined);
    expect(noButtons()).toHaveLength(0);
  });

  it("while the decision is loading, and when it cannot be read", async () => {
    h.getDecision.mockRejectedValue(
      new DecisionError({ status: 500, code: "unknown", message: "x" })
    );
    renderRows();
    expect(noButtons()).toHaveLength(0);
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await act(async () => undefined);
    expect(noButtons()).toHaveLength(0);
  });

  it("when the decision is not available (404 decision_tab_off)", async () => {
    h.getDecision.mockRejectedValue(
      new DecisionError({ status: 404, code: "decision_tab_off", message: "x" })
    );
    renderRows();
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await act(async () => undefined);
    expect(noButtons()).toHaveLength(0);
  });

  it("for a passage whose id the server cannot read", async () => {
    render(
      <QuotesProvider hearingId="hearing-1">
        <PassageRow
          segment={passage("s1", 5)}
          actions={<QuoteButton jobId={JOB} segmentId="s1" time={5} />}
        />
      </QuotesProvider>
    );
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await act(async () => undefined);
    expect(noButtons()).toHaveLength(0);
  });

  it("leaves the passage row as it was: the menu and the time are still there", async () => {
    renderRows();
    await screen.findByRole("button", { name: /^Quote passage at 13:49/ });
    expect(
      screen.getAllByRole("button", { name: /^More for passage at / })
    ).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: "Play from 13:49" }).tagName
    ).toBe("BUTTON");
  });
});

describe("accessibility", () => {
  it("has no axe violations with quoted, unquoted, failed and issued passages", async () => {
    h.getDecision.mockResolvedValue(withQuotes(completeDocument(), quoteOf()));
    const { container, unmount } = renderRows();
    await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
    let violations = await scanWithAxe(container);
    expect(violations, describeViolations(violations)).toEqual([]);
    unmount();

    h.getDecision.mockResolvedValue({
      ...issuedDocument(),
      quotes: [quoteOf()],
    });
    const issued = renderRows();
    await screen.findByRole("button", {
      name: "Quoted passage at 13:49 in the decision",
    });
    violations = await scanWithAxe(issued.container);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});
