import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAUSE_DICTATION_FIRST } from "@/components/workspace/ask/ask-panel";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import {
  type PendingMoment,
  usePlayMoment,
} from "@/components/workspace/transcript/play-moment";
import { announce } from "@/lib/announce";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
} from "../../recording/unit/ask-fixtures";
import { flags, media, page, setNarrow, stubMedia } from "./ask-flags";
import { Page } from "./ask-slot-harness";

// The panel in the workspace: main's Ask (tests/recording/unit/components/ask-*.test.tsx cover the
// conversation itself), what is kept per hearing, and where its passages are shown.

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
const decision = vi.hoisted(() => ({
  save: vi.fn<() => Promise<boolean>>(),
  error: vi.fn(),
}));
vi.mock("@/components/workspace/decision/use-decision-state", () => ({
  useDecisionState: () => ({ flushWaiting: decision.save }),
}));
vi.mock("@/lib/toast", () => ({ toast: { error: decision.error } }));

const announced = () => vi.mocked(announce).mock.calls.map((c) => c[0]);
let fetchMock: ReturnType<typeof vi.fn>;
let ask: ReturnType<typeof useAsk>;
let asked: PendingMoment | null;
function Probe() {
  ask = useAsk();
  asked = usePlayMoment()?.pending ?? null;
  return null;
}
const show = (tab: WorkspaceTab = "transcript", hearingId = "h1") => (
  <Page tab={tab} hearingId={hearingId}>
    <Probe />
  </Page>
);
const box = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Your question about this hearing",
  });
const panel = () => document.getElementById("ask-panel");
async function put(question: string) {
  fireEvent.change(box(), { target: { value: question } });
  await act(async () => {
    fireEvent.keyDown(box(), { key: "Enter" });
  });
}

beforeEach(() => {
  stubMedia();
  vi.mocked(announce).mockClear();
  decision.save.mockReset().mockResolvedValue(true);
  decision.error.mockReset();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the panel", () => {
  it("is one aside named by its heading, and passes axe", async () => {
    const { container } = render(show());
    expect(
      screen.getAllByRole("complementary", { name: "Ask about this hearing" })
    ).toHaveLength(1);
    expect(panel()?.className).toContain("ask-in");
    expect(box().id).toBe("ask-in");
    const results = await axe.run(container, {
      rules: {
        "color-contrast": { enabled: false },
        region: { enabled: false },
      },
    });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("is not there for a hearing with no recording: there is nothing to ask about", () => {
    page.days = [];
    render(show());
    expect(panel()).toBeNull();
    expect(document.getElementById("ask-pill")).toBeNull();
  });

  it("asks about the recording's hearing, whose id is not the address's", async () => {
    fetchMock.mockResolvedValue(
      answerResponse(["She left in March [1]."], [apiSource(1)])
    );
    render(show());
    await put("When did she leave?");
    expect(await screen.findByText(/She left in March/)).toBeTruthy();
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      "/api/hearings/recording-1/ask"
    );
  });

  it("starts again with an empty conversation, and focus in the box", async () => {
    fetchMock.mockResolvedValue(answerResponse(["She left in March."]));
    render(show());
    await put("When did she leave?");
    await screen.findByText(/She left in March/);
    await userEvent.click(
      screen.getByRole("button", { name: /new conversation/i })
    );
    expect(screen.queryByText(/She left in March/)).toBeNull();
    expect(announced()).toContain("New conversation");
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("refuses the microphone while the judge's notes are being dictated", async () => {
    page.dictating = true;
    vi.stubGlobal("navigator", {
      ...navigator,
      mediaDevices: { getUserMedia: vi.fn() },
    });
    render(show());
    const mic = screen.queryByRole("button", { name: "Dictate your question" });
    if (!mic) throw new Error("no microphone button");
    await userEvent.click(mic);
    expect(screen.getByText(PAUSE_DICTATION_FIRST)).toBeTruthy();
    expect(announced()).toContain(PAUSE_DICTATION_FIRST);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the bar", () => {
  it("counts the questions, then says New answer when one comes while minimised", async () => {
    const answer = answerAsItComes();
    fetchMock.mockResolvedValue(answer.response);
    render(show());
    await put("Q");
    await userEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    expect(panel()).toBeNull();
    expect(announced()).toContain("Ask minimised. Your conversation is kept.");
    const bar = () => screen.getByRole("button", { name: /Open$/ });
    expect(bar().getAttribute("aria-label")).toBe(
      "Ask about this hearing, 1 question. Open"
    );
    await waitFor(() => expect(document.activeElement).toBe(bar()));

    await act(async () => {
      answer.say({ type: "text", text: "It did." });
      answer.say({ type: "sources", sources: [] });
      answer.say({ type: "done" });
      answer.end();
    });
    await waitFor(() =>
      expect(bar().getAttribute("aria-label")).toBe(
        "Ask about this hearing, new answer. Open"
      )
    );
    await userEvent.click(bar());
    expect(screen.getByText("It did.")).toBeTruthy();
    expect(document.getElementById("ask-pill")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("an answer that comes while minimised does not move the judge", async () => {
    const answer = answerAsItComes();
    fetchMock.mockResolvedValue(answer.response);
    render(show("notes"));
    await put("Play the break");
    act(() => ask.close(true));
    await act(async () => {
      answer.say({ type: "text", text: "Here [1]." });
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
      answer.end();
    });
    await waitFor(() => expect(ask.unseen).toBe(true));
    expect(asked).toBeNull();
    expect(page.push).not.toHaveBeenCalled();
  });
});

describe("one conversation per hearing", () => {
  it("is kept with its draft across a move to another hearing and back", async () => {
    fetchMock.mockResolvedValue(answerResponse(["She left in March."]));
    const view = render(show());
    await put("When did she leave?");
    await screen.findByText(/She left in March/);
    fireEvent.change(box(), { target: { value: "half typed" } });

    view.rerender(show("transcript", "h2"));
    expect(screen.queryByText(/She left in March/)).toBeNull();
    expect(box().value).toBe("");

    view.rerender(show("transcript", "h1"));
    expect(screen.getByText(/She left in March/)).toBeTruthy();
    expect(box().value).toBe("half typed");
  });

  it("an answer for the hearing left goes to it, silently, and waits as unseen", async () => {
    const answer = answerAsItComes();
    fetchMock.mockResolvedValue(answer.response);
    const view = render(show());
    await put("When did she leave?");
    view.rerender(show("transcript", "h2"));
    vi.mocked(announce).mockClear();
    await act(async () => {
      answer.say({ type: "text", text: "In March." });
      answer.say({ type: "sources", sources: [] });
      answer.say({ type: "done" });
      answer.end();
    });
    expect(ask.conversation.turns).toEqual([]);
    expect(ask.unseen).toBe(false);
    view.rerender(show("transcript", "h1"));
    await waitFor(() => expect(ask.unseen).toBe(true));
    expect(screen.getByText("In March.")).toBeTruthy();
    expect(announced()).toEqual([]);
  });

  it("writes to no storage", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    fetchMock.mockResolvedValue(answerResponse(["She left in March."]));
    render(show());
    await put("When did she leave?");
    await screen.findByText(/She left in March/);
    expect(set).not.toHaveBeenCalled();
    set.mockRestore();
  });
});

describe("going to a passage", () => {
  const answerWithOne = () =>
    fetchMock.mockResolvedValue(
      answerResponse(
        ["In March [1]."],
        [apiSource(1, { segment_id: "s2", start_time: 8, speaker: "Witness" })]
      )
    );
  const passage = () => (asked && "passage" in asked ? asked : null);

  it("on the Transcript tab: asks the tab for it and stays", async () => {
    answerWithOne();
    render(show());
    await put("Play the witness's answer");
    await waitFor(() => expect(passage()?.passage.segmentId).toBe("s2"));
    expect(passage()?.play).toBe(true);
    expect(page.push).not.toHaveBeenCalled();
  });

  it("from another tab: opens the Transcript tab for it", async () => {
    answerWithOne();
    render(show("notes"));
    await put("Play the witness's answer");
    await waitFor(() =>
      expect(page.push).toHaveBeenCalledWith("/hearing/h1/transcript")
    );
    expect(passage()?.passage.segmentId).toBe("s2");
    expect(decision.save).not.toHaveBeenCalled();
  });

  it("from the Decision tab: saves what is typed there first", async () => {
    answerWithOne();
    render(show("decision"));
    await put("Play the witness's answer");
    await waitFor(() => expect(page.push).toHaveBeenCalledTimes(1));
    expect(decision.save).toHaveBeenCalledTimes(1);
  });

  it("from the Decision tab, not saved: stays, and says why", async () => {
    decision.save.mockResolvedValue(false);
    answerWithOne();
    render(show("decision"));
    await put("Play the witness's answer");
    await waitFor(() => expect(decision.error).toHaveBeenCalledTimes(1));
    expect(page.push).not.toHaveBeenCalled();
    expect(passage()).toBeNull();
  });

  it("not when the judge has opened another tab since asking", async () => {
    const answer = answerAsItComes();
    fetchMock.mockResolvedValue(answer.response);
    const view = render(show("transcript"));
    await put("Play the witness's answer");
    view.rerender(show("notes"));
    await act(async () => {
      answer.say({ type: "text", text: "In March [1]." });
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
      answer.end();
    });
    await waitFor(() => expect(ask.conversation.answering).toBe(false));
    expect(passage()).toBeNull();
    expect(page.push).not.toHaveBeenCalled();
  });

  it("not when the judge has been to another hearing and back since asking", async () => {
    const answer = answerAsItComes();
    fetchMock.mockResolvedValue(answer.response);
    const view = render(show("transcript"));
    await put("Play the witness's answer");
    view.rerender(show("transcript", "h2"));
    view.rerender(show("transcript"));
    await act(async () => {
      answer.say({ type: "text", text: "In March [1]." });
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
      answer.end();
    });
    await waitFor(() => expect(ask.conversation.answering).toBe(false));
    // The answer is there, but the page stays where the judge left it.
    expect(ask.conversation.turns[0].state).toBe("done");
    expect(passage()).toBeNull();
  });

  it("in a sheet: the sheet closes, so the passage is not under it", async () => {
    answerWithOne();
    media.narrow = true;
    render(show());
    await userEvent.click(screen.getByRole("button", { name: /Open$/ }));
    vi.mocked(announce).mockClear();
    await put("Play the witness's answer");
    await waitFor(() => expect(passage()).not.toBeNull());
    expect(panel()).toBeNull();
    // Closed quietly: what is said is where it went.
    expect(announced().join(" ")).not.toContain("Ask minimised");
  });
});

describe("the flag and the window", () => {
  it("has no panel with the flag off", () => {
    flags.assistant = false;
    render(show());
    expect(panel()).toBeNull();
  });

  it("remembers wide and narrow separately", async () => {
    render(show());
    act(() => ask.close(true));
    setNarrow(true);
    act(() => ask.open());
    expect(panel()?.getAttribute("data-mode")).toBe("sheet");
    setNarrow(false);
    expect(panel()).toBeNull();
  });

  it("throws outside a provider", () => {
    const quiet = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(/AskProvider/);
    quiet.mockRestore();
  });
});
