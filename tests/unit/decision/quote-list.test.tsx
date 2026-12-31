import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { computeAccessibleName } from "dom-accessibility-api";
import { type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-545 (decision-20, DA-15, DA-18; AC 7.1.3): how a quote shows in the decision. The words are
// paragraphs of the box's textbox (edited like any text); the controls are a list under it. The client
// is replaced by calls the test answers; the toast store and the router are spies.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  getVersion: vi.fn(),
  saveBlock: vi.fn(),
  removeQuote: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  push: vi.fn(),
  search: "",
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
    hearing: { days: Array<Record<string, unknown>> } | null;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
  getVersion: h.getVersion,
  saveBlock: h.saveBlock,
  removeQuote: h.removeQuote,
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  usePathname: () => "/hearing/x/decision",
  useSearchParams: () => new URLSearchParams(h.search),
}));

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import {
  MOMENT_TTL_MS,
  PlayMomentProvider,
  type PlayMomentValue,
  usePlayMoment,
} from "@/components/workspace/transcript/play-moment";
import { DecisionError } from "@/lib/decision/errors";
import { QUOTE_PLAY_UNSAVED } from "@/lib/decision/quotes";
import type { DecisionDocument, Quote } from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  issuedDocument,
  twoDayDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = FIXTURE_HEARING_IDS.complete;

let moments: PlayMomentValue | null = null;
function Probe(): ReactNode {
  const value = usePlayMoment();
  useEffect(() => {
    moments = value;
  });
  return null;
}

const day = (id: string, dayNumber: number) => ({
  id,
  dayNumber,
  hearingDate: `2026-12-${13 + dayNumber}`,
});

function quote(over: Partial<Quote> & { id: string }): Quote {
  return {
    recording_id: "job-day-1",
    day: "2026-12-14",
    segment_id: `seg_${over.id.padEnd(6, "0")}`,
    start_time: 829,
    speaker: "Ms Okafor",
    text: `Words of ${over.id}.`,
    section_tag: "Evidence",
    unconfirmed_words: false,
    segment_present: true,
    ...over,
  };
}

/** A document holding these quotes, each printed as a paragraph of its box (what the server does). */
function withQuotes(
  base: DecisionDocument,
  quotes: Quote[],
  tag = "Evidence"
): DecisionDocument {
  const doc = structuredClone(base);
  if (doc.state === "none") doc.state = "draft";
  doc.quotes = quotes;
  const own = quotes.filter((q) => q.section_tag === tag);
  const kept = doc.blocks[tag].paragraphs.filter(
    (p) => !p.text.includes(" said: “")
  );
  doc.blocks[tag] = {
    ...doc.blocks[tag],
    paragraphs: [
      ...kept,
      ...own.map((q) => ({ text: `${q.speaker} said: “${q.text}”` })),
    ],
  };
  return doc;
}

const three = [
  quote({ id: "a", start_time: 829 }),
  quote({ id: "b", start_time: 900 }),
  quote({ id: "c", start_time: 1000 }),
];

function renderTab(doc: DecisionDocument) {
  h.getDecision.mockResolvedValue(doc);
  return render(
    <PlayMomentProvider>
      <Probe />
      <main>
        <DecisionTab subject="hearing" />
      </main>
    </PlayMomentProvider>
  );
}

async function ready(doc: DecisionDocument) {
  const view = renderTab(doc);
  if (vi.isFakeTimers()) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  } else {
    await screen.findAllByRole("list", { name: /^Quotes in/ });
  }
  return view;
}

/** Every time button is named "Play the recording at" its visible text (AC 7.1.2). */
const PLAY_NAME = /^Play the recording at /;

const removeButtons = () =>
  screen.getAllByRole("button", { name: /^Remove the quote at / });
const evidenceBox = () =>
  screen.getByRole("textbox", {
    name: "Evidence (from your notes)",
  }) as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: false });
  for (const fn of [
    h.getDecision,
    h.previewDecision,
    h.getVersion,
    h.saveBlock,
    h.removeQuote,
    h.toast.success,
    h.toast.error,
    h.push,
  ]) {
    fn.mockReset();
  }
  h.search = "";
  moments = null;
  h.workspace = {
    hearingId: HEARING,
    record: { template: { id: "t-1" } },
    hearing: { days: [day("job-day-1", 1)] },
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the list of quotes under a box", () => {
  it("is a list named for the box, one item per quote in the order quoted, each with a time button and Remove", async () => {
    await ready(withQuotes(completeDocument(), three));
    const list = screen.getByRole("list", { name: "Quotes in “Evidence”" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(
      items.map(
        (item) =>
          within(item).getByRole("button", { name: PLAY_NAME }).textContent
      )
    ).toEqual(["13:49", "15:00", "16:40"]);
    expect(
      within(items[1]).getByRole("button", {
        name: "Remove the quote at 15:00",
      }).textContent
    ).toBe("Remove the quote at 15:00");
    // Visible text of Remove is the one word; the rest is hidden text.
    expect(
      within(items[1]).getByRole("button", { name: /^Remove/ }).firstChild
        ?.textContent
    ).toBe("Remove");
  });

  it("is not drawn for a box with no quotes, nor for a decision with none", async () => {
    await ready(completeDocument());
    expect(screen.queryByRole("list", { name: /^Quotes in/ })).toBeNull();
  });

  it("shows the words-to-check badge, as text, only on a quote that has words to check", async () => {
    await ready(
      withQuotes(completeDocument(), [
        quote({ id: "a" }),
        quote({ id: "b", unconfirmed_words: true, start_time: 900 }),
      ])
    );
    const items = screen.getAllByRole("listitem");
    expect(within(items[0]).queryByText("Words to check")).toBeNull();
    expect(within(items[1]).getByText("Words to check")).toBeInTheDocument();
  });

  it("names the time button for the recording on a hearing of one day", async () => {
    await ready(withQuotes(completeDocument(), three.slice(0, 1)));
    expect(
      screen.getByRole("button", { name: "Play the recording at 13:49" })
    ).toHaveTextContent("13:49");
  });

  it("puts the day in front of the time, and in the name, on a hearing of several days", async () => {
    h.workspace = {
      hearingId: HEARING,
      record: { template: { id: "t-1" } },
      hearing: { days: [day("job-day-1", 1), day("job-day-2", 2)] },
    };
    await ready(twoDayDocument());
    const [first, second] = screen.getAllByRole("button", { name: PLAY_NAME });
    expect(first).toHaveTextContent("Day 1 · 12:34");
    expect(computeAccessibleName(first)).toBe(
      "Play the recording at Day 1 · 12:34"
    );
    expect(second).toHaveTextContent("Day 2 · 1:01");
    expect(computeAccessibleName(second)).toBe(
      "Play the recording at Day 2 · 1:01"
    );
    // The same time on two days is told apart in Remove's name.
    expect(
      screen.getByRole("button", { name: "Remove the quote at day 2, 1:01" })
    ).toBeInTheDocument();
  });

  it("names every time button Play the recording at the text it shows (AC 7.1.2, label in name)", async () => {
    await ready(withQuotes(completeDocument(), three));
    for (const button of screen.getAllByRole("button", { name: PLAY_NAME })) {
      const shown = button.textContent ?? "";
      expect(shown).toMatch(/^\d+:\d\d$/);
      expect(computeAccessibleName(button)).toBe(
        `Play the recording at ${shown}`
      );
    }
    cleanup();
    h.workspace = {
      hearingId: HEARING,
      record: { template: { id: "t-1" } },
      hearing: { days: [day("job-day-1", 1), day("job-day-2", 2)] },
    };
    await ready(twoDayDocument());
    for (const button of screen.getAllByRole("button", { name: PLAY_NAME })) {
      const shown = button.textContent ?? "";
      expect(shown).toMatch(/^Day \d · \d+:\d\d$/);
      expect(computeAccessibleName(button)).toBe(
        `Play the recording at ${shown}`
      );
    }
  });

  it("names the days from the quotes while the hearing has not loaded, as it will when it has", async () => {
    h.workspace = {
      hearingId: HEARING,
      record: { template: { id: "t-1" } },
      hearing: null,
    };
    await ready(twoDayDocument());
    const buttons = screen.getAllByRole("button", { name: PLAY_NAME });
    expect(buttons).toHaveLength(3);
    // Not bare times, which are the same on both days: the date each quote was heard on.
    expect(buttons[0].textContent).toMatch(/ · 12:34$/);
    expect(buttons[0].textContent).not.toBe("12:34");
    expect(buttons[1].textContent).toMatch(/ · 1:01$/);
    for (const button of buttons) {
      expect(computeAccessibleName(button)).toBe(
        `Play the recording at ${button.textContent ?? ""}`
      );
    }
    expect(
      screen.getAllByRole("button", { name: /^Remove the quote at / })[1]
        .textContent
    ).toMatch(/, 1:01$/);
  });

  it("keeps the words in the box's one textbox and no control inside any textbox", async () => {
    await ready(withQuotes(completeDocument(), three));
    expect(evidenceBox().textContent).toContain(
      "Ms Okafor said: “Words of a.”"
    );
    expect(evidenceBox().textContent).toContain(
      "Ms Okafor said: “Words of c.”"
    );
    for (const box of screen.getAllByRole("textbox")) {
      expect(within(box).queryAllByRole("button")).toHaveLength(0);
      expect(within(box).queryAllByRole("link")).toHaveLength(0);
    }
    // The list is under the textbox, in the same group.
    const group = evidenceBox().closest('[role="group"]');
    expect(
      within(group as HTMLElement).getByRole("list", {
        name: "Quotes in “Evidence”",
      })
    ).toBeInTheDocument();
  });

  it("has no accessibility violations (axe)", async () => {
    vi.useRealTimers();
    const { container } = await ready(
      withQuotes(completeDocument(), [
        quote({ id: "a", unconfirmed_words: true }),
        quote({ id: "b" }),
      ])
    );
    const violations = await scanWithAxe(container);
    expect(describeViolations(violations)).toBe("no violations");
  });
});

describe("the time button", () => {
  it("asks the Transcript tab to play that day at that time, announces it, and goes to the tab", async () => {
    h.workspace = {
      hearingId: HEARING,
      record: { template: { id: "t-1" } },
      hearing: { days: [day("job-day-1", 1), day("job-day-2", 2)] },
    };
    await ready(twoDayDocument());
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: "Play the recording at Day 2 · 1:01",
        })
      );
    });
    expect(moments?.pending).toMatchObject({
      jobId: "job-day-2",
      time: 61.5,
      announce: "Playing Mr Hale at day 2, 1:01",
    });
    expect(h.push).toHaveBeenCalledWith(`/hearing/${HEARING}/transcript`);
  });

  it("asks by the day and time alone, for a passage merged away as for one that is still there", async () => {
    h.workspace = {
      hearingId: HEARING,
      record: { template: { id: "t-1" } },
      hearing: { days: [day("job-day-1", 1), day("job-day-2", 2)] },
    };
    await ready(twoDayDocument());
    // q-2 (segment_present true) and q-3 (false): both ask the same way, and neither sends a segment id.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: "Play the recording at Day 2 · 1:01",
        })
      );
    });
    const present = moments?.pending;
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: "Play the recording at Day 2 · 20:03",
        })
      );
    });
    const merged = moments?.pending;
    expect(merged).toMatchObject({ jobId: "job-day-2", time: 1203 });
    expect(Object.keys(merged ?? {}).sort()).toEqual([
      "announce",
      "id",
      "jobId",
      "time",
    ]);
    expect(Object.keys(present ?? {}).sort()).toEqual(
      Object.keys(merged ?? {}).sort()
    );
    expect(JSON.stringify(merged)).not.toContain("seg_gone01");
  });

  it("saves what is typed before leaving, and stays when it cannot", async () => {
    await ready(withQuotes(completeDocument(), three.slice(0, 1)));
    const box = evidenceBox();
    box.replaceChildren(
      ...["Typed words."].map((text) => {
        const div = document.createElement("div");
        div.textContent = text;
        return div;
      })
    );
    fireEvent.input(box);
    h.saveBlock.mockRejectedValue(
      new DecisionError({ status: 500, code: "x", message: "no" })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: PLAY_NAME }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(h.saveBlock).toHaveBeenCalled();
    expect(h.push).not.toHaveBeenCalled();
    expect(moments?.pending ?? null).toBeNull();
    // Said on the page under the list, as Remove says it, not left to the autosave's line alone.
    expect(
      within(
        screen.getByRole("list", { name: "Quotes in “Evidence”" })
          .parentElement as HTMLElement
      ).getByRole("status")
    ).toHaveTextContent(QUOTE_PLAY_UNSAVED);
  });
});

describe("play requests", () => {
  it("are taken once, by id, while fresh", () => {
    render(
      <PlayMomentProvider>
        <Probe />
      </PlayMomentProvider>
    );
    act(() => moments?.request({ jobId: "j", time: 5, announce: "a" }));
    const asked = moments?.pending;
    expect(asked).not.toBeNull();
    let taken: unknown;
    act(() => {
      taken = moments?.take(asked?.id ?? -1);
    });
    expect(taken).toMatchObject({ jobId: "j", time: 5 });
    expect(moments?.pending).toBeNull();
    act(() => {
      taken = moments?.take(asked?.id ?? -1);
    });
    expect(taken).toBeNull();
  });

  it("are dropped when nothing took them in time", () => {
    render(
      <PlayMomentProvider>
        <Probe />
      </PlayMomentProvider>
    );
    act(() => moments?.request({ jobId: "j", time: 5, announce: "a" }));
    const id = moments?.pending?.id ?? -1;
    vi.advanceTimersByTime(MOMENT_TTL_MS + 1000);
    let taken: unknown = "unset";
    act(() => {
      taken = moments?.take(id);
    });
    expect(taken).toBeNull();
  });

  it("are kept for as long as the Transcript tab is open, however slow its hearing is to load", () => {
    render(
      <PlayMomentProvider>
        <Probe />
      </PlayMomentProvider>
    );
    act(() => moments?.request({ jobId: "j", time: 5, announce: "a" }));
    const id = moments?.pending?.id ?? -1;
    let release: () => void = () => undefined;
    act(() => {
      release = moments?.hold(id) ?? release;
    });
    act(() => {
      vi.advanceTimersByTime(MOMENT_TTL_MS * 4);
    });
    expect(moments?.pending?.id).toBe(id);
    // The tab goes without taking it: the clock starts again, and then it is dropped.
    act(() => release());
    act(() => {
      vi.advanceTimersByTime(MOMENT_TTL_MS + 1000);
    });
    expect(moments?.pending).toBeNull();
  });

  it("the latest request wins", () => {
    render(
      <PlayMomentProvider>
        <Probe />
      </PlayMomentProvider>
    );
    act(() => moments?.request({ jobId: "j", time: 5, announce: "a" }));
    const first = moments?.pending?.id ?? -1;
    act(() => moments?.request({ jobId: "j", time: 6, announce: "b" }));
    let taken: unknown;
    act(() => {
      taken = moments?.take(first);
    });
    expect(taken).toBeNull();
    expect(moments?.pending).toMatchObject({ time: 6 });
  });
});

describe("Remove", () => {
  function answerRemoving(doc: DecisionDocument, ...gone: string[]) {
    h.removeQuote.mockImplementation(async (_hearing: string, id: string) => {
      gone.push(id);
      return withQuotes(
        doc,
        doc.quotes.filter((q) => !gone.includes(q.id))
      );
    });
  }

  async function press(name: string) {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it("takes the quote out through the API, says so, and the quote's words leave the textbox", async () => {
    const doc = withQuotes(completeDocument(), three);
    answerRemoving(doc);
    await ready(doc);
    await press("Remove the quote at 15:00");
    expect(h.removeQuote).toHaveBeenCalledWith(HEARING, "b");
    expect(h.toast.success).toHaveBeenCalledWith(
      "Quote at 15:00 removed. You can quote it again from the transcript."
    );
    expect(removeButtons()).toHaveLength(2);
    expect(evidenceBox().textContent).not.toContain("Words of b.");
    expect(evidenceBox().textContent).toContain("Words of a.");
  });

  it("moves focus to the next Remove when the first is removed", async () => {
    const doc = withQuotes(completeDocument(), three);
    answerRemoving(doc);
    await ready(doc);
    await press("Remove the quote at 13:49");
    expect(document.activeElement).toBe(removeButtons()[0]);
    expect(computeAccessibleName(document.activeElement as Element)).toBe(
      "Remove the quote at 15:00"
    );
  });

  it("moves focus to the next Remove when a middle one is removed", async () => {
    const doc = withQuotes(completeDocument(), three);
    answerRemoving(doc);
    await ready(doc);
    await press("Remove the quote at 15:00");
    expect(computeAccessibleName(document.activeElement as Element)).toBe(
      "Remove the quote at 16:40"
    );
  });

  it("moves focus to the previous Remove when the last is removed", async () => {
    const doc = withQuotes(completeDocument(), three);
    answerRemoving(doc);
    await ready(doc);
    await press("Remove the quote at 16:40");
    expect(computeAccessibleName(document.activeElement as Element)).toBe(
      "Remove the quote at 15:00"
    );
  });

  it("moves focus to the box's textbox when the only quote is removed", async () => {
    const doc = withQuotes(completeDocument(), three.slice(0, 1));
    answerRemoving(doc);
    await ready(doc);
    await press("Remove the quote at 13:49");
    expect(screen.queryByRole("list", { name: /^Quotes in/ })).toBeNull();
    expect(document.activeElement).toBe(evidenceBox());
  });

  it("moves focus to the page heading when there is no textbox left to take it", async () => {
    const doc = withQuotes(completeDocument(), three.slice(0, 1));
    // Removing the only quote leaves the box with nothing to print: it is a muted chip, not a textbox.
    h.removeQuote.mockImplementation(async () => {
      const next = withQuotes(doc, []);
      next.blocks.Evidence = {
        ...next.blocks.Evidence,
        paragraphs: [],
        state: "empty_optional",
        editable: false,
      };
      return next;
    });
    await ready(doc);
    await press("Remove the quote at 13:49");
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Decision", level: 2 })
    );
  });

  it("goes after the next Remove of another box when the box has no more quotes", async () => {
    const other = quote({ id: "z", section_tag: "Reasons", start_time: 50 });
    const doc = withQuotes(
      withQuotes(completeDocument(), three.slice(0, 1)),
      [...three.slice(0, 1), other],
      "Reasons"
    );
    doc.quotes = [three[0], other];
    h.removeQuote.mockImplementation(async (_h: string, id: string) => {
      const next = structuredClone(doc);
      next.quotes = doc.quotes.filter((q) => q.id !== id);
      return next;
    });
    await ready(doc);
    await press("Remove the quote at 13:49");
    expect(computeAccessibleName(document.activeElement as Element)).toBe(
      "Remove the quote at 0:50"
    );
  });

  it("saves what was typed in the box first, then removes", async () => {
    const doc = withQuotes(completeDocument(), three);
    const order: string[] = [];
    h.saveBlock.mockImplementation(async () => {
      order.push("save");
      return { ...doc, version: (doc.version ?? 0) + 1 };
    });
    h.removeQuote.mockImplementation(async () => {
      order.push("remove");
      return withQuotes(doc, three.slice(1));
    });
    await ready(doc);
    const box = evidenceBox();
    box.replaceChildren(
      ...["Typed words."].map((text) => {
        const div = document.createElement("div");
        div.textContent = text;
        return div;
      })
    );
    fireEvent.input(box);
    await press("Remove the quote at 13:49");
    expect(order).toEqual(["save", "remove"]);
  });

  it("does not remove while the judge's words cannot be saved, and says so on the page", async () => {
    const doc = withQuotes(completeDocument(), three);
    h.saveBlock.mockRejectedValue(
      new DecisionError({ status: 500, code: "x", message: "no" })
    );
    await ready(doc);
    const box = evidenceBox();
    box.replaceChildren(
      ...["Typed words."].map((text) => {
        const div = document.createElement("div");
        div.textContent = text;
        return div;
      })
    );
    fireEvent.input(box);
    await press("Remove the quote at 13:49");
    expect(h.removeQuote).not.toHaveBeenCalled();
    expect(
      screen.getByText(/so the quote was not removed/i)
    ).toBeInTheDocument();
    expect(removeButtons()).toHaveLength(3);
  });

  it("says a failure on the page, keeps the quote and keeps focus on the button", async () => {
    const doc = withQuotes(completeDocument(), three);
    h.removeQuote.mockRejectedValue(
      new DecisionError({ status: 500, code: "boom", message: "boom" })
    );
    await ready(doc);
    const button = screen.getByRole("button", {
      name: "Remove the quote at 15:00",
    });
    button.focus();
    await press("Remove the quote at 15:00");
    expect(
      screen.getByText("The quote couldn't be taken out. Try again.")
    ).toBeInTheDocument();
    expect(removeButtons()).toHaveLength(3);
    expect(document.activeElement).toBe(button);
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("takes the decision as it is now when the server says it has been issued", async () => {
    const doc = withQuotes(completeDocument(), three);
    h.removeQuote.mockRejectedValue(
      new DecisionError({
        status: 409,
        code: "decision_issued",
        message: "issued",
        document: withQuotes(issuedDocument(), three),
      })
    );
    await ready(doc);
    await press("Remove the quote at 15:00");
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: PLAY_NAME })).toHaveLength(3);
  });

  it("is absent on an issued decision, whose time buttons still work", async () => {
    await ready(withQuotes(issuedDocument(), three));
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: PLAY_NAME })).toHaveLength(3);
    expect(
      screen.getByRole("list", { name: "Quotes in “Evidence”" })
    ).toBeInTheDocument();
  });

  it("is absent while an older version is read, whose time buttons still work", async () => {
    h.search = "version=2";
    h.getVersion.mockResolvedValue({
      ...withQuotes(completeDocument(), three),
      view: { version: 2, current: false },
    });
    await ready(withQuotes(completeDocument(), three));
    expect(screen.getAllByRole("button", { name: PLAY_NAME })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});

describe("editing a quote's paragraph", () => {
  it("saves the box's paragraphs, the quote's among them, through the autosave", async () => {
    const doc = withQuotes(completeDocument(), three.slice(0, 1));
    h.saveBlock.mockImplementation(async () => ({ ...doc, version: 99 }));
    await ready(doc);
    const box = evidenceBox();
    const paragraphs = [
      "The appellant gave oral evidence and was cross-examined.",
      "Ms Okafor said: “Words of a, as I heard it.”",
    ];
    box.replaceChildren(
      ...paragraphs.map((text) => {
        const div = document.createElement("div");
        div.textContent = text;
        return div;
      })
    );
    fireEvent.input(box);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(h.saveBlock).toHaveBeenCalledWith(
      HEARING,
      "Evidence",
      paragraphs,
      doc.version
    );
  });
});
