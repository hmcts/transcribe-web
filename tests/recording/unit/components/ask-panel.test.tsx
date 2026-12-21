import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskPanel, type ShownPassage } from "@/components/ask/ask-panel";
import type { AskSource } from "@/lib/ask/answer";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
  fakeMediaQueries,
  ndjson,
} from "../ask-fixtures";

const WIDE = "(min-width: 1280px)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const TITLE = "Ask about this hearing";
const MINIMISED = "Ask minimised. Your conversation is kept.";
const NBSP = String.fromCodePoint(0xa0);
const OPEN_QUOTE = String.fromCodePoint(0x201c);
const CLOSE_QUOTE = String.fromCodePoint(0x201d);

let jurisdiction: string | null = null;
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: jurisdiction ? { code: jurisdiction } : null,
  }),
}));

let media: ReturnType<typeof fakeMediaQueries>;
let fetchMock: ReturnType<typeof vi.fn>;
const onShowPassage =
  vi.fn<(source: AskSource, play: boolean) => ShownPassage>();
const judgeMoveCount = { current: 0 };
const onStartAgain = vi.fn();
const findReply = vi.fn<(source: AskSource) => AskSource | "loading" | null>();

function panel(props: Partial<Parameters<typeof AskPanel>[0]> = {}) {
  return render(
    <AskPanel
      hearingId="3f1d2c4b-0000-4000-8000-000000000001"
      caseReference="AB/12345/2026"
      transcriptReady
      severalDays={false}
      judgeMoveCount={judgeMoveCount}
      onShowPassage={onShowPassage}
      findReply={findReply}
      onStartAgain={onStartAgain}
      {...props}
    />
  );
}

function answers(...responses: Response[]) {
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
}

async function bodyOf(init: RequestInit): Promise<string> {
  return new Response(init.body).text();
}

function said(): string {
  const region = document.querySelector('[aria-live="polite"]');
  return (region?.textContent ?? "").replace(new RegExp(`${NBSP}$`), "");
}

const box = () =>
  screen.getByRole("textbox", { name: "Your question about this hearing" });
const bar = () => screen.getByRole("button", { name: new RegExp(`^${TITLE}`) });
const column = () => screen.queryByRole("complementary", { name: TITLE });
const sheet = () => screen.queryByRole("dialog", { name: TITLE });
const altA = (init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.body, {
    code: "KeyA",
    key: "a",
    altKey: true,
    ...init,
  });

function type(question: string) {
  fireEvent.change(box(), { target: { value: question } });
}

function section(question: string) {
  return screen.getByRole("heading", { name: question }).closest("section");
}

async function ask(question: string) {
  type(question);
  await act(async () => {
    fireEvent.keyDown(box(), { key: "Enter" });
  });
}

beforeEach(() => {
  jurisdiction = null;
  media = fakeMediaQueries({ [WIDE]: true });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
  judgeMoveCount.current = 0;
  onShowPassage.mockReset().mockImplementation((_source, play) => {
    judgeMoveCount.current += 1;
    return play ? "playing" : "showing";
  });
  onStartAgain.mockReset();
  findReply.mockReset().mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty("--ask-width");
});

describe("the Ask panel (DIAAT-532)", () => {
  it("is a column beside the hearing on a wide window, and the page makes room for it", () => {
    panel();

    const aside = column();
    expect(aside).not.toBeNull();
    expect(
      within(aside as HTMLElement).getByRole("heading", { level: 2 })
        .textContent
    ).toBe(TITLE);
    expect(aside?.textContent).toContain(
      "Answers come only from the transcript of AB/12345/2026."
    );
    expect(aside?.textContent).toContain("Find anything in this hearing");
    expect(aside?.textContent).toContain(
      "It finds and summarises what was said. It doesn't make findings or suggest an outcome."
    );
    expect(aside?.textContent).not.toContain("transcript isn't ready");
    expect(document.documentElement.style.getPropertyValue("--ask-width")).toBe(
      "380px"
    );
    expect(
      screen.queryByRole("button", { name: /Start a new conversation/ })
    ).toBeNull();
  });

  it("says when the transcript isn't ready yet, with nothing to try", () => {
    panel({ transcriptReady: false });

    expect(column()?.textContent).toContain(
      "The transcript isn't ready yet. You can ask once it is."
    );
    expect(screen.queryByRole("group", { name: "Try" })).toBeNull();
  });

  it.each([
    [
      "the Immigration and Asylum Chamber",
      "IAC",
      [
        "Summarise the appellant's evidence",
        "Where was the date discrepancy raised?",
        "Play the break",
        "Which words need checking?",
      ],
    ],
    [
      "another jurisdiction",
      "EMP",
      [
        "Summarise the evidence",
        "When did the hearing break?",
        "Play the break",
        "Which words need checking?",
      ],
    ],
  ])("suggests questions to try in %s", (_, code, questions) => {
    jurisdiction = code;

    panel();

    const suggested = within(screen.getByRole("group", { name: "Try" }));
    expect(
      suggested.getAllByRole("button").map((button) => button.textContent)
    ).toEqual(questions);
  });

  it("asks a suggested question, with focus in the box", async () => {
    answers(answerResponse(["The evidence was [1]."], [apiSource(1)]));
    panel();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Summarise the evidence" })
      );
    });

    expect(JSON.parse(await bodyOf(fetchMock.mock.calls[0][1]))).toEqual({
      question: "Summarise the evidence",
    });
    expect(
      screen.getByRole("heading", { name: "You asked: Summarise the evidence" })
    ).toBeTruthy();
    expect(document.activeElement).toBe(box());
  });

  it("minimises to a bar in the corner, with focus on it, says the conversation is kept, and gives the page its width back", () => {
    panel();

    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));

    expect(column()).toBeNull();
    expect(document.activeElement).toBe(bar());
    expect(bar().getAttribute("aria-keyshortcuts")).toBe("Alt+A");
    expect(said()).toBe(MINIMISED);
    expect(document.documentElement.style.getPropertyValue("--ask-width")).toBe(
      ""
    );
  });

  it("comes back from the bar as it was, with focus in the question box", async () => {
    answers(answerResponse(["At six [1]."], [apiSource(1)]));
    panel();
    await ask("When did the lorry arrive?");
    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));

    fireEvent.click(bar());

    expect(column()?.textContent).toContain("When did the lorry arrive?");
    expect(document.activeElement).toBe(box());
  });

  it("starts as the bar on a narrow window, opens as a sheet over the page, and Escape minimises it to the bar", async () => {
    media.set(WIDE, false);
    panel();
    expect(column()).toBeNull();
    expect(sheet()).toBeNull();

    fireEvent.click(bar());

    await waitFor(() => expect(sheet()).not.toBeNull());
    expect(document.activeElement).toBe(box());
    expect(document.documentElement.style.getPropertyValue("--ask-width")).toBe(
      ""
    );

    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });

    await waitFor(() => expect(sheet()).toBeNull());
    expect(document.activeElement).toBe(bar());
    expect(said()).toBe(MINIMISED);
  });

  it("is opened by Alt+A, with focus in the question box, which Alt+A goes back to while it's a column", () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    (document.activeElement as HTMLElement).blur();

    altA();
    expect(column()).not.toBeNull();
    expect(document.activeElement).toBe(box());

    (document.activeElement as HTMLElement).blur();
    altA();
    expect(document.activeElement).toBe(box());
  });

  it("is opened as a sheet by Alt+A on a narrow window, and minimised by it", async () => {
    media.set(WIDE, false);
    panel();

    altA();
    await waitFor(() => expect(sheet()).not.toBeNull());
    expect(document.activeElement).toBe(box());

    altA();
    await waitFor(() => expect(sheet()).toBeNull());
    expect(document.activeElement).toBe(bar());
  });

  it.each([
    ["with Ctrl", { ctrlKey: true }],
    ["with Shift", { shiftKey: true }],
    ["with Cmd", { metaKey: true }],
    ["held down", { repeat: true }],
    ["for another key", { code: "KeyB", key: "b" }],
  ])("isn't opened by Alt+A %s", (_, init) => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));

    altA(init);

    expect(column()).toBeNull();
  });

  it("leaves Alt+A to another dialog that's open", () => {
    panel();
    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    const other = document.createElement("div");
    other.setAttribute("role", "dialog");
    document.body.append(other);

    try {
      altA();
      expect(column()).toBeNull();
    } finally {
      other.remove();
    }
  });

  it("keeps the conversation, and focus that was in it, when the window crosses the width", async () => {
    answers(answerResponse(["At six [1]."], [apiSource(1)]));
    panel();
    await ask("When did the lorry arrive?");
    box().focus();

    act(() => media.set(WIDE, false));

    expect(column()).toBeNull();
    expect(bar().textContent).toContain("1 question");
    expect(document.activeElement).toBe(bar());

    fireEvent.click(bar());
    await waitFor(() => expect(sheet()).not.toBeNull());
    expect(sheet()?.textContent).toContain("When did the lorry arrive?");

    act(() => media.set(WIDE, true));

    await waitFor(() => expect(sheet()).toBeNull());
    expect(column()?.textContent).toContain("When did the lorry arrive?");
    expect(document.activeElement).toBe(box());

    act(() => media.set(WIDE, false));

    expect(sheet()).toBeNull();
    expect(document.activeElement).toBe(bar());
  });

  it("leaves focus be when the column goes from a window that narrows with focus elsewhere", () => {
    panel();
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    elsewhere.focus();

    try {
      act(() => media.set(WIDE, false));
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });

  it("keeps focus that was on the bar in Ask when the window widens to the column", () => {
    media.set(WIDE, false);
    panel();
    bar().focus();

    act(() => media.set(WIDE, true));

    expect(column()).not.toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("leaves focus be when the window widens with focus elsewhere", () => {
    media.set(WIDE, false);
    panel();
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);

    try {
      bar().focus();
      elsewhere.focus();
      act(() => media.set(WIDE, true));
      expect(document.activeElement).toBe(elsewhere);

      act(() => media.set(WIDE, false));
      bar().focus();
      act(() => media.set(WIDE, true));
      expect(document.activeElement).toBe(box());
      elsewhere.focus();
      act(() => media.set(WIDE, false));
      act(() => media.set(WIDE, true));
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });

  it("stops above the cookie banner while it's shown", () => {
    let resized = () => undefined;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => undefined) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      }
    );
    let height = 120.4;
    const banner = document.createElement("div");
    banner.className = "cookie-banner";
    banner.getBoundingClientRect = () => ({ height }) as DOMRect;
    document.body.append(banner);

    try {
      panel();
      expect(column()?.style.bottom).toBe("121px");
      fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
      expect(bar().style.bottom).toBe("calc(121px + 1rem)");

      height = 0;
      act(() => resized());

      expect(bar().style.bottom).toBe("calc(0px + 1rem)");
    } finally {
      banner.remove();
    }
  });

  it("says on the bar how many questions were asked, or that a new answer came while it was minimised", async () => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("When did the lorry arrive?");
    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    expect(bar().textContent).toBe(`${TITLE}1 question`);

    await act(async () => {
      answer.say({ type: "text", text: "At six [1]." });
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
    });
    await waitFor(() => expect(bar().textContent).toBe(`${TITLE}New answer`));

    fireEvent.click(bar());
    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    expect(bar().textContent).toBe(`${TITLE}1 question`);
  });

  it("starts a new conversation, with focus in the box, and says so", async () => {
    answers(answerResponse(["At six [1]."], [apiSource(1)]));
    panel();
    await ask("When did the lorry arrive?");

    fireEvent.click(
      screen.getByRole("button", { name: "Start a new conversation" })
    );

    expect(column()?.textContent).not.toContain("When did the lorry arrive?");
    expect(column()?.textContent).toContain("Find anything in this hearing");
    expect(document.activeElement).toBe(box());
    expect(said()).toBe("New conversation");
    expect(onStartAgain).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("button", { name: "Start a new conversation" })
    ).toBeNull();
  });
});

describe("asking (DIAAT-533)", () => {
  it("sends nothing for an empty question, and says to type one", async () => {
    panel();

    await ask("   ");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(said()).toBe("Type a question first");
  });

  it("sends no question over 500 characters, and says why by the box", async () => {
    panel();

    await ask("a".repeat(501));

    expect(fetchMock).not.toHaveBeenCalled();
    const problem = "Enter a question of 500 characters or fewer";
    expect(said()).toBe(problem);
    expect(box().getAttribute("aria-invalid")).toBe("true");
    const describedBy = (box().getAttribute("aria-describedby") ?? "").split(
      " "
    );
    expect(
      describedBy.map((id) => document.getElementById(id)?.textContent)
    ).toContain(problem);

    type("a".repeat(500));
    expect(box().getAttribute("aria-invalid")).toBeNull();
  });

  it("counts a question's characters as the API does, an emoji as one", async () => {
    answers(answerResponse(["Yes."]));
    panel();

    await ask(String.fromCodePoint(0x1f600).repeat(500));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends on Enter, but not on Shift+Enter, or an Enter that ends a composition", async () => {
    answers(answerResponse(["Yes."]));
    panel();
    type("When?");

    fireEvent.keyDown(box(), { key: "Enter", shiftKey: true });
    fireEvent.keyDown(box(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(box(), { key: "Enter", keyCode: 229 });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((box() as HTMLTextAreaElement).value).toBe("");
  });

  it("shows the question as a heading, read as what was asked, and says it's searching", async () => {
    answers(answerAsItComes().response);
    panel();

    await ask("When did the lorry arrive?");

    expect(
      screen.getByRole("heading", {
        name: "You asked: When did the lorry arrive?",
      })
    ).toBeTruthy();
    expect(column()?.textContent).toContain("Searching the transcript");
    expect(said()).toBe("Searching");
  });

  it("stops an answer with Stop, says so, shows no sources, and puts focus back in the box", async () => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("When did the lorry arrive?");
    await act(async () => answer.say({ type: "text", text: "The lorry came" }));
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Stop answering" }));

    expect(column()?.textContent).toContain("The lorry came");
    expect(column()?.textContent).toContain("You stopped this answer.");
    expect(said()).toBe("Stopped");
    expect(document.activeElement).toBe(box());
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    await act(async () => {
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
    });
    expect(column()?.textContent).not.toContain("1 source");
  });

  it("shows a complete answer with its citations as buttons, numbered as first cited and named for their source", async () => {
    answers(
      answerResponse(
        [
          "The lorry arrived at six [7], ",
          "and the driver was questioned [3][7].",
        ],
        [
          apiSource(7, { speaker: "Ms Ashby", start_time: 893 }),
          apiSource(3, { speaker: "Mr Hale", start_time: 61 }),
        ]
      )
    );
    panel();

    await ask("When did the lorry arrive?");

    const cited = screen.getAllByRole("button", { name: /^Source \d/ });
    expect(cited.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Source 1: Ms Ashby at 14:53",
      "Source 2: Mr Hale at 1:01",
      "Source 1: Ms Ashby at 14:53",
    ]);
    expect(cited.map((button) => button.textContent)).toEqual(["1", "2", "1"]);
    expect(said()).toBe(
      "The lorry arrived at six, and the driver was questioned. 2 sources below."
    );
  });

  it("shows an answer's list as a list", async () => {
    answers(
      answerResponse(
        ["Two things:\n- the date [1]\n- the time [2]"],
        [apiSource(1), apiSource(2)]
      )
    );
    panel();

    await ask("What was raised?");

    const answer = screen.getByText("Two things:").closest("p")
      ?.parentElement as HTMLElement;
    const items = within(answer).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "the date 1",
      "the time 2",
    ]);
  });

  it("shows citations as plain numbers while the answer is written", async () => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("When?");

    await act(async () =>
      answer.say({ type: "text", text: "At six [4], by the port [9" })
    );

    expect(column()?.textContent).toContain("At six 1, by the port");
    expect(screen.queryAllByRole("button", { name: /^Source/ })).toEqual([]);
  });

  it("brings each new question to the top of the conversation, at once with reduced motion", async () => {
    answers(answerResponse(["At six [1]."], [apiSource(1)]));
    panel();
    const scrolled = vi.mocked(Element.prototype.scrollIntoView);

    await ask("When did the lorry arrive?");
    await screen.findAllByText(/At six/);
    expect(scrolled.mock.contexts).toEqual([
      section("You asked: When did the lorry arrive?"),
    ]);
    expect(scrolled.mock.calls).toEqual([
      [{ block: "start", behavior: "smooth" }],
    ]);

    media.set(REDUCED_MOTION, true);
    answers(answerResponse(["Mr Hale [1]."], [apiSource(1)]));
    await ask("Who spoke for the respondent?");
    await screen.findAllByText(/Mr Hale/);
    expect(scrolled.mock.contexts.at(-1)).toBe(
      section("You asked: Who spoke for the respondent?")
    );
    expect(scrolled.mock.calls.at(-1)).toEqual([
      { block: "start", behavior: "auto" },
    ]);
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it("shows nothing of the answer until it's complete, with reduced motion", async () => {
    media.set(REDUCED_MOTION, true);
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("When?");

    await act(async () => answer.say({ type: "text", text: "At six [1]." }));

    expect(column()?.textContent).not.toContain("At six");
    expect(column()?.textContent).toContain("Searching the transcript");
    await act(async () => {
      answer.say({ type: "sources", sources: [apiSource(1)] });
      answer.say({ type: "done" });
    });
    expect(column()?.textContent).toContain("At six");
  });

  it.each([
    "stopped",
    "failed",
  ])("leaves out a citation still being written from an answer %s part way", async (how) => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("When?");
    await act(async () =>
      answer.say({ type: "text", text: "At six [4], by the port [9" })
    );

    await act(async () => {
      if (how === "stopped") {
        fireEvent.click(screen.getByRole("button", { name: "Stop answering" }));
      } else {
        answer.say({ type: "error", message: "Gone." });
      }
    });

    expect(column()?.textContent).toContain(
      how === "stopped" ? "You stopped this answer." : "Gone."
    );
    expect(column()?.textContent).toContain("At six 1, by the port");
    expect(column()?.textContent).not.toContain("[9");
  });

  it("says why an answer failed", async () => {
    answers(
      new Response(
        `${JSON.stringify({ type: "error", message: "A content filter stopped this answer, so it can't be given here." })}\n`
      )
    );
    panel();

    await ask("When?");

    expect(column()?.textContent).toContain(
      "A content filter stopped this answer, so it can't be given here."
    );
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });
});

describe("an answer's sources (DIAAT-534)", () => {
  const CITED = [
    apiSource(4, {
      speaker: "Ms Ashby",
      start_time: 893,
      text: "I got there at six.",
      check_words: true,
      day: "Day 2",
      day_id: "day-2",
      segment_id: "seg-41",
    }),
    apiSource(2, { speaker: "Mr Hale", start_time: 61, text: "It was dark." }),
  ];

  it("lists them under a complete answer, each with its speaker, time and words, and says which have words to check", async () => {
    answers(answerResponse(["At six [4], in the dark [2]."], CITED));
    panel();

    await ask("When?");

    expect(screen.getByRole("heading", { name: "2 sources" })).toBeTruthy();
    const cards = within(
      screen.getByRole("heading", { name: "2 sources" })
        .parentElement as HTMLElement
    ).getAllByRole("listitem");
    expect(cards.map((card) => card.textContent)).toEqual([
      `Source 1Ms Ashby14:53Check words${OPEN_QUOTE}I got there at six.${CLOSE_QUOTE}PlayGo to passage`,
      expect.stringContaining("Mr Hale1:01"),
    ]);
    expect(column()?.textContent).toContain(
      "Some sources have words we weren't sure about. Listen before you rely on them."
    );
  });

  it("calls one source a source", async () => {
    answers(answerResponse(["At six [2]."], [CITED[1]]));
    panel();

    await ask("When?");

    expect(screen.getByRole("heading", { name: "1 source" })).toBeTruthy();
    expect(column()?.textContent).not.toContain("words we weren't sure about");
  });

  it("plays from a passage, or goes to it, on the page, says so, and marks its card", async () => {
    answers(answerResponse(["At six [4], in the dark [2]."], CITED));
    panel();
    await ask("When?");

    fireEvent.click(
      screen.getByRole("button", { name: "Play from 14:53 (source 1)" })
    );

    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining<Partial<AskSource>>({
        dayId: "day-2",
        segmentId: "seg-41",
        startTime: 893,
      }),
      true
    );
    expect(said()).toBe("Playing Ms Ashby at 14:53");
    const cards = screen.getAllByRole("listitem");
    expect(cards.map((card) => card.getAttribute("aria-current"))).toEqual([
      "true",
      null,
    ]);

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 1:01 (source 2)" })
    );

    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining({ n: 2 }),
      false
    );
    expect(said()).toBe("Showing Mr Hale at 1:01");
    expect(cards.map((card) => card.getAttribute("aria-current"))).toEqual([
      null,
      "true",
    ]);
  });

  it("says a passage can't be shown when its day isn't in the hearing now, and marks no card", async () => {
    answers(answerResponse(["At six [4], in the dark [2]."], CITED));
    panel();
    await ask("When?");
    onShowPassage.mockReturnValueOnce(null);

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 14:53 (source 1)" })
    );

    expect(said()).toBe(
      "That passage isn't in this hearing now, so it can't be shown."
    );
    expect(
      screen
        .getAllByRole("listitem")
        .map((card) => card.getAttribute("aria-current"))
    ).toEqual([null, null]);
  });

  it("says it's showing, not playing, a passage whose audio can't play", async () => {
    answers(answerResponse(["At six [4]."], CITED));
    panel();
    await ask("When?");
    onShowPassage.mockReturnValueOnce("showing");

    fireEvent.click(
      screen.getByRole("button", { name: "Play from 14:53 (source 1)" })
    );

    expect(said()).toBe("Showing Ms Ashby at 14:53");
  });

  it("keeps a number in brackets that names no source as the answer wrote it", async () => {
    answers(answerResponse(["Signed in [2023], at six [4]."], CITED));
    panel();
    await ask("When?");

    expect(column()?.textContent).toContain("Signed in [2023], at six");
    expect(screen.getAllByRole("button", { name: /^Source \d/ })).toHaveLength(
      1
    );
    expect(said()).toBe("Signed in [2023], at six. 2 sources below.");
  });

  it("goes to a citation's passage, as Go to passage does", async () => {
    answers(answerResponse(["At six [4]."], CITED));
    panel();
    await ask("When?");

    fireEvent.click(
      screen.getByRole("button", { name: "Source 1: Ms Ashby at 14:53" })
    );

    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining({ n: 4 }),
      false
    );
    expect(said()).toBe("Showing Ms Ashby at 14:53");
  });

  it("names the day of a time in a hearing of several days", async () => {
    answers(answerResponse(["At six [4]."], CITED));
    panel({ severalDays: true });
    await ask("When?");

    expect(
      screen.getByRole("button", {
        name: "Play from 14:53 on Day 2 (source 1)",
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Source 1: Ms Ashby at 14:53 on Day 2",
      })
    ).toBeTruthy();
  });

  it("minimises the sheet to show the passage on a narrow window", async () => {
    media.set(WIDE, false);
    answers(answerResponse(["At six [4]."], CITED));
    panel();
    fireEvent.click(bar());
    await waitFor(() => expect(sheet()).not.toBeNull());
    await ask("When?");

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 14:53 (source 1)" })
    );

    await waitFor(() => expect(sheet()).toBeNull());
    expect(onShowPassage).toHaveBeenCalledTimes(1);
    expect(said()).toBe("Showing Ms Ashby at 14:53");
  });
});

describe("what an answer is, and going where a question asks (DIAAT-535)", () => {
  const ARRIVAL = apiSource(4, {
    speaker: "Ms Ashby",
    start_time: 893,
    text: "I got there at six.",
    check_words: true,
  });
  const DARK = apiSource(2, { speaker: "Mr Hale", start_time: 61 });
  const NOT_FOUND = `I couldn't find anything about "ferry" in this hearing's transcript. Try other words, or search the transcript itself.`;

  function tagged(tag: string, text: string, sources: object[] = []) {
    return new Response(
      ndjson([
        { type: "tag", tag },
        { type: "text", text },
        { type: "sources", sources },
        { type: "done" },
      ])
    );
  }

  it("tags an answer for the judge to decide, with no note above its sources about words to check, though each source still says so", async () => {
    answers(
      tagged(
        "for_you_to_decide",
        "Whether her account is credible is for you to decide, so I won't give a view. It bears on it: she arrived at six [4].",
        [ARRIVAL]
      )
    );
    panel();

    await ask("Is Ms Ashby credible?");

    const turn = section("You asked: Is Ms Ashby credible?") as HTMLElement;
    expect(
      within(turn).getByText("For you to decide").querySelector("svg")
    ).not.toBeNull();
    expect(within(turn).getByText("Check words")).toBeTruthy();
    expect(turn.textContent).not.toContain("words we weren't sure about");
  });

  it.each([
    [
      "outside_this_hearing",
      "Outside this hearing",
      "I can only answer from this hearing's transcript, so I can't give legal guidance.",
    ],
    ["not_found", "Not found", NOT_FOUND],
  ])("tags an answer %s, with no sources", async (tag, label, text) => {
    answers(tagged(tag, text));
    panel();

    await ask("Is there a ferry?");

    const turn = section("You asked: Is there a ferry?") as HTMLElement;
    expect(within(turn).getByText(label).querySelector("svg")).toBeNull();
    expect(turn.textContent).toContain(text);
    expect(within(turn).queryByRole("heading", { level: 4 })).toBeNull();
  });

  it("shows an answer that cited nothing as not found", async () => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("When did the ferry leave?");

    await act(async () =>
      answer.say({ type: "text", text: "The ferry left at dawn, I think." })
    );
    expect(column()?.textContent).toContain("The ferry left at dawn");
    await act(async () => {
      answer.say({ type: "tag", tag: "not_found" });
      answer.say({ type: "replace", text: NOT_FOUND });
      answer.say({ type: "sources", sources: [] });
      answer.say({ type: "done" });
    });

    expect(column()?.textContent).not.toContain("The ferry left at dawn");
    expect(column()?.textContent).toContain(NOT_FOUND);
    expect(screen.getByText("Not found")).toBeTruthy();
    expect(said()).toBe(NOT_FOUND);
  });

  it.each([
    ["Play the break", true, "Playing"],
    ["Listen to Ms Ashby's evidence", true, "Playing"],
    ["Show me the break", false, "Showing"],
    ["Take me to the break", false, "Showing"],
  ])('goes straight to the first source after "%s"', async (question, play, doing) => {
    answers(
      answerResponse(
        ["She arrived at six [4], in the dark [2]."],
        [ARRIVAL, DARK]
      )
    );
    panel();

    await ask(question);

    expect(onShowPassage).toHaveBeenCalledTimes(1);
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining({ n: 4 }),
      play
    );
    expect(said()).toBe(
      `She arrived at six, in the dark. 2 sources below. ${doing} Ms Ashby at 14:53`
    );
    expect(
      screen
        .getAllByRole("listitem")
        .map((card) => card.getAttribute("aria-current"))
    ).toEqual(["true", null]);
  });

  it("goes nowhere after a question that doesn't ask to, or an answer with no source", async () => {
    answers(
      answerResponse(["At six [4]."], [ARRIVAL]),
      tagged("not_found", NOT_FOUND)
    );
    panel();

    await ask("When did she arrive?");
    await ask("Play the ferry");

    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(onShowPassage).not.toHaveBeenCalled();
  });

  it("goes nowhere once Ask is minimised while the answer comes, and says on the bar there's a new answer", async () => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("Play the break");

    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    await act(async () => {
      answer.say({ type: "text", text: "At six [4]." });
      answer.say({ type: "sources", sources: [ARRIVAL] });
      answer.say({ type: "done" });
    });

    expect(onShowPassage).not.toHaveBeenCalled();
    expect(bar().textContent).toBe(`${TITLE}New answer`);
  });

  it("goes nowhere once the judge has begun another question while the answer comes", async () => {
    const answer = answerAsItComes();
    answers(answer.response);
    panel();
    await ask("Play the break");

    type("Who was there?");
    await act(async () => {
      answer.say({ type: "text", text: "At six [4]." });
      answer.say({ type: "sources", sources: [ARRIVAL] });
      answer.say({ type: "done" });
    });

    expect(onShowPassage).not.toHaveBeenCalled();
    expect(said()).toBe("At six. 1 source below.");
  });

  it("goes nowhere once the judge has gone to a passage while the answer comes, but does after a later question", async () => {
    const answer = answerAsItComes();
    answers(
      answerResponse(["In the dark [2]."], [DARK]),
      answer.response,
      answerResponse(["At six [4]."], [ARRIVAL])
    );
    panel();
    await ask("Was it dark?");
    await ask("Play the break");

    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 1:01 (source 1)" })
    );
    await act(async () => {
      answer.say({ type: "text", text: "At six [4]." });
      answer.say({ type: "sources", sources: [ARRIVAL] });
      answer.say({ type: "done" });
    });
    expect(onShowPassage).toHaveBeenCalledTimes(1);

    await ask("Play her arrival");

    expect(onShowPassage).toHaveBeenCalledTimes(2);
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining({ n: 4 }),
      true
    );
  });

  it("minimises the sheet to play the first source on a narrow window", async () => {
    media.set(WIDE, false);
    answers(answerResponse(["At six [4]."], [ARRIVAL]));
    panel();
    fireEvent.click(bar());
    await waitFor(() => expect(sheet()).not.toBeNull());

    await ask("Play her arrival");

    await waitFor(() => expect(sheet()).toBeNull());
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining({ n: 4 }),
      true
    );
    expect(said()).toBe("At six. 1 source below. Playing Ms Ashby at 14:53");
  });
});

describe("following up an answer (DIAAT-535, 4.5.2)", () => {
  const CITED = [
    apiSource(4, {
      speaker: "Ms Ashby",
      start_time: 893,
      text: "I got there at six.",
      segment_id: "seg-41",
    }),
    apiSource(2, { speaker: "Mr Hale", start_time: 61, text: "It was dark." }),
  ];
  const REPLY: AskSource = {
    n: 1,
    dayId: "day-1",
    day: "",
    segmentId: "seg-42",
    startTime: 900,
    speaker: "Mr Hale",
    text: "And then?",
    checkWords: false,
  };

  async function answered() {
    answers(answerResponse(["At six [4], in the dark [2]."], CITED));
    panel();
    await ask("When?");
  }

  it('plays the last answer\'s first source for "play that", saying so as a line with it as its one source, without asking the API', async () => {
    await answered();

    await ask("Play that");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining<Partial<AskSource>>({
        n: 1,
        segmentId: "seg-41",
        speaker: "Ms Ashby",
      }),
      true
    );
    const followed = section("You asked: Play that") as HTMLElement;
    expect(followed.textContent).toContain("Playing Ms Ashby at 14:53");
    expect(
      within(followed).getByRole("button", {
        name: "Source 1: Ms Ashby at 14:53",
      })
    ).toBeTruthy();
    expect(
      within(followed).getByRole("heading", { name: "1 source" })
    ).toBeTruthy();
    expect(said()).toBe("Playing Ms Ashby at 14:53.");
    expect((box() as HTMLTextAreaElement).value).toBe("");
  });

  it('plays it for "again", and shows it for "show me it" with "Here is"', async () => {
    await answered();

    await ask("again");
    expect(onShowPassage).toHaveBeenLastCalledWith(expect.anything(), true);

    await ask("Show me it");
    expect(onShowPassage).toHaveBeenLastCalledWith(expect.anything(), false);
    expect(section("You asked: Show me it")?.textContent).toContain(
      "Here is Ms Ashby at 14:53"
    );
    expect(said()).toBe("Here is Ms Ashby at 14:53.");
  });

  it('goes again to the passage last gone to, as it went, for "again"', async () => {
    await answered();
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 1:01 (source 2)" })
    );

    await ask("Again, please");
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining<Partial<AskSource>>({ speaker: "Mr Hale" }),
      false
    );
    expect(section("You asked: Again, please")?.textContent).toContain(
      "Here is Mr Hale at 1:01"
    );

    await ask("Could you play that?");
    await ask("again");
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining<Partial<AskSource>>({ speaker: "Mr Hale" }),
      true
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("says the last answer didn't finish rather than going to an older one", async () => {
    await answered();
    const answer = answerAsItComes();
    answers(answer.response);
    await ask("And then?");
    await act(async () => answer.say({ type: "text", text: "Then" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop answering" }));

    await ask("play that");

    expect(said()).toBe(
      "The last answer didn't finish, so there's no source to go to."
    );
    expect(onShowPassage).not.toHaveBeenCalled();
    expect((box() as HTMLTextAreaElement).value).toBe("play that");
  });

  it('says when the day of the passage shown is still loading, for "play his answer"', async () => {
    await answered();
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 14:53 (source 1)" })
    );
    findReply.mockReturnValue("loading");

    await ask("play his answer");

    expect(said()).toBe(
      "That day's transcript is still loading. Try again in a moment."
    );
    expect(box().getAttribute("aria-invalid")).toBe("true");
    expect(onShowPassage).toHaveBeenCalledOnce();
  });

  it("on a narrow window, brings a follow-up into view when the sheet opens again after showing its passage, and leaves it there", async () => {
    media.set(WIDE, false);
    answers(answerResponse(["At six [4], in the dark [2]."], CITED));
    // React's strict mode runs what's done on opening twice, as it does in development.
    render(
      <AskPanel
        hearingId="3f1d2c4b-0000-4000-8000-000000000001"
        caseReference="AB/12345/2026"
        transcriptReady
        severalDays={false}
        judgeMoveCount={judgeMoveCount}
        onShowPassage={onShowPassage}
        findReply={findReply}
        onStartAgain={onStartAgain}
      />,
      { reactStrictMode: true }
    );
    fireEvent.click(bar());
    await waitFor(() => expect(sheet()).not.toBeNull());
    await ask("When?");
    await ask("Play that");
    await waitFor(() => expect(sheet()).toBeNull());
    const scrolls: unknown[] = [];
    vi.mocked(Element.prototype.scrollIntoView).mockImplementation(function (
      this: Element
    ) {
      scrolls.push(this);
    });
    const scrollTop = vi
      .spyOn(HTMLElement.prototype, "scrollTop", "set")
      .mockImplementation(() => {
        scrolls.push("back where it was left");
      });

    try {
      fireEvent.click(bar());
      await waitFor(() => expect(sheet()).not.toBeNull());

      expect(scrolls.length).toBeGreaterThan(0);
      expect(scrolls.at(-1)).toBe(section("You asked: Play that"));
      expect(scrolls).not.toContain("back where it was left");
    } finally {
      scrollTop.mockRestore();
    }
  });

  it('says "Here is" when the passage can be shown but not played', async () => {
    await answered();
    onShowPassage.mockReturnValue("showing");

    await ask("play that");

    expect(section("You asked: play that")?.textContent).toContain(
      "Here is Ms Ashby at 14:53"
    );
  });

  it("says a passage that isn't in the hearing now can't be shown", async () => {
    await answered();
    onShowPassage.mockReturnValue(null);

    await ask("play that");

    const followed = section("You asked: play that") as HTMLElement;
    expect(followed.textContent).toContain(
      "That passage isn't in this hearing now, so it can't be shown."
    );
    expect(
      within(followed).queryByRole("heading", { name: /source/ })
    ).toBeNull();
  });

  it("says why it can't follow up before there's an answer, keeping the question in the box", async () => {
    panel();

    await ask("play that");

    expect(said()).toBe(
      "There's no answer to go to yet. Ask a question first."
    );
    expect(box().getAttribute("aria-invalid")).toBe("true");
    expect((box() as HTMLTextAreaElement).value).toBe("play that");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: /^You asked/ })).toBeNull();
  });

  it("says when the last answer has no source to go to", async () => {
    answers(answerResponse(["Nobody said."]));
    panel();
    await ask("Who?");

    await ask("show me it");

    expect(said()).toBe("The last answer has no source to go to.");
    expect(onShowPassage).not.toHaveBeenCalled();
  });

  it('plays the answer to the passage just shown for "play his answer"', async () => {
    await answered();
    fireEvent.click(
      screen.getByRole("button", { name: "Play from 14:53 (source 1)" })
    );
    findReply.mockReturnValue(REPLY);

    await ask("Play his answer");

    expect(findReply).toHaveBeenCalledWith(
      expect.objectContaining<Partial<AskSource>>({ segmentId: "seg-41" })
    );
    expect(onShowPassage).toHaveBeenLastCalledWith(
      expect.objectContaining<Partial<AskSource>>({ segmentId: "seg-42" }),
      true
    );
    expect(section("You asked: Play his answer")?.textContent).toContain(
      "Playing Mr Hale at 15:00"
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('follows the answer it played with the answer to that, for "play his answer" again', async () => {
    await answered();
    fireEvent.click(
      screen.getByRole("button", { name: "Play from 14:53 (source 1)" })
    );
    findReply.mockReturnValueOnce(REPLY).mockReturnValueOnce({
      ...REPLY,
      segmentId: "seg-43",
      speaker: "Ms Ashby",
      startTime: 910,
    });
    await ask("Play his answer");

    await ask("Play her answer");

    expect(findReply).toHaveBeenLastCalledWith(
      expect.objectContaining<Partial<AskSource>>({ segmentId: "seg-42" })
    );
    expect(section("You asked: Play her answer")?.textContent).toContain(
      "Playing Ms Ashby at 15:10"
    );
  });

  it("asks for a passage first when none has been shown, and says when the page has no answer to it", async () => {
    await answered();

    await ask("play his answer");
    expect(said()).toBe(
      "Go to a passage first, then ask for the answer to it."
    );

    fireEvent.change(box(), { target: { value: "" } });
    fireEvent.click(
      screen.getByRole("button", { name: "Go to passage at 14:53 (source 1)" })
    );
    await ask("play his answer");
    expect(said()).toBe("The answer to that passage can't be found.");
  });

  it("asks anything else that starts as a follow-up does", async () => {
    await answered();
    answers(answerResponse(["At six [4]."], [CITED[0]]));

    await ask("Play that clip from the morning");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
