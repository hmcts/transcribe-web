import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COPIED,
  COPIED_ALONE,
  NOT_COPIED,
  NOT_SENT,
  REPORT_SENT,
  SAY_WHATS_WRONG,
} from "@/components/ask/answer-actions";
import { AskPanel, type ShownPassage } from "@/components/ask/ask-panel";
import {
  CONTEXT_CHANGED,
  FEEDBACK_REPORTS_DISABLED,
} from "@/lib/access/refusals";
import type { AskSource } from "@/lib/ask/answer";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
  fakeMediaQueries,
  ndjson,
} from "../ask-fixtures";

// DIAAT-537: Copy and Report a problem, under a complete answer.

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiClient: { request } }));

const feedback = vi.hoisted(() => ({
  enabled: true,
  listeners: new Set<() => void>(),
  details: {
    page: "/recording/jobs/:id",
    opened_at: "2026-12-18T09:30:00.000Z",
    web_version: "1.2.3",
    browser: { name: "Edge", major: 131 },
    os: "Windows",
    window_width: 1440,
    window_height: 900,
    appearance: "light",
    online: true,
    failed_calls: [],
  },
}));
// Whether reports can be sent is the provider's, and can change while the page is open.
vi.mock("@/providers/feedback", async () => {
  const { useSyncExternalStore } = await import("react");
  const listen = (listener: () => void) => {
    feedback.listeners.add(listener);
    return () => {
      feedback.listeners.delete(listener);
    };
  };
  return {
    useFeedback: () => ({
      enabled: useSyncExternalStore(listen, () => feedback.enabled),
      openFeedback: () => undefined,
      setAbout: () => undefined,
      pageDetails: () => feedback.details,
    }),
  };
});

function reportsSwitched(on: boolean) {
  act(() => {
    feedback.enabled = on;
    for (const listener of feedback.listeners) listener();
  });
}

vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ current: null }),
}));

const HEARING = "3f1d2c4b-0000-4000-8000-000000000001";
const WIDE = "(min-width: 1280px)";
const NBSP = String.fromCodePoint(0xa0);
const QUESTION = "When did Ms Ashby get there?";
const ANSWER = "At six [4], in the dark [2].";
const CITED = [
  apiSource(4, {
    speaker: "Ms Ashby",
    start_time: 893,
    text: "I got there at six.",
  }),
  apiSource(2, { speaker: "Mr Hale", start_time: 61, text: "It was dark." }),
];

let media: ReturnType<typeof fakeMediaQueries>;
let fetchMock: ReturnType<typeof vi.fn>;
let writeText: ReturnType<typeof vi.fn>;
const onShowPassage =
  vi.fn<(source: AskSource, play: boolean) => ShownPassage>();

function panel() {
  return render(
    <AskPanel
      hearingId={HEARING}
      caseReference="AB/12345/2026"
      transcriptReady
      severalDays={false}
      onShowPassage={onShowPassage}
      findReply={() => null}
      onStartAgain={vi.fn()}
    />
  );
}

function said(): string {
  const region = document.querySelector('[aria-live="polite"]');
  return (region?.textContent ?? "").replace(new RegExp(`${NBSP}$`), "");
}

const box = () =>
  screen.getByRole("textbox", { name: "Your question about this hearing" });
const turn = () =>
  screen
    .getByRole("heading", { name: `You asked: ${QUESTION}` })
    .closest("section") as HTMLElement;
const reportButton = () =>
  within(turn()).getByRole("button", { name: "Report a problem" });
const dialog = () =>
  screen.queryByRole("dialog", { name: "Report a problem with this answer" });

async function asked(response: Response = answerResponse([ANSWER], CITED)) {
  fetchMock.mockResolvedValueOnce(response);
  fireEvent.change(box(), { target: { value: QUESTION } });
  await act(async () => {
    fireEvent.keyDown(box(), { key: "Enter" });
  });
}

async function openReport() {
  await act(async () => {
    fireEvent.click(reportButton());
  });
}

function choose(reason: string) {
  fireEvent.click(screen.getByRole("radio", { name: reason }));
}

async function sendReport() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
  });
}

/** A report on its way until the test says how it went. */
function sendingUntilAnswered() {
  let answer: ((response: object) => void) | undefined;
  request.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  return async (response: object) => {
    await act(async () => {
      answer?.(response);
    });
  };
}

const sendButton = () =>
  screen.getByRole("button", { name: /^(Send report|Sending\.\.\.)$/ });

function sentReport(): Record<string, unknown> {
  const [path, init] = request.mock.calls[0] as [string, RequestInit];
  expect(path).toBe("/feedback");
  expect(init.method).toBe("POST");
  return JSON.parse(String(init.body));
}

beforeEach(() => {
  feedback.enabled = true;
  media = fakeMediaQueries({ [WIDE]: true });
  // Radix's radios (inside a form) measure themselves; jsdom has no ResizeObserver.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
  );
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
  request.mockReset().mockResolvedValue({
    data: { id: "report-1", ticket: null },
    status: 201,
  });
  writeText = vi.fn().mockResolvedValue(undefined);
  onShowPassage.mockReset();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Copy (DIAAT-537)", () => {
  it("copies a complete answer with its sources, and says so", async () => {
    panel();
    await asked();

    await act(async () => {
      fireEvent.click(within(turn()).getByRole("button", { name: "Copy" }));
    });

    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(
        /^At six \[1\], in the dark \[2\]\.\n\nSources\n\[1\] Ms Ashby, 14:53 into the recording: /
      )
    );
    expect(said()).toBe(COPIED);
    expect(within(turn()).getByText(COPIED)).toBeTruthy();
  });

  it("copies what the panel says the answer is first, and marks the sources with words to check", async () => {
    panel();
    await asked(
      new Response(
        ndjson([
          { type: "tag", tag: "for_you_to_decide" },
          { type: "text", text: ANSWER },
          {
            type: "sources",
            sources: [{ ...CITED[0], check_words: true }, CITED[1]],
          },
          { type: "done" },
        ]),
        { status: 200, headers: { "Content-Type": "application/x-ndjson" } }
      )
    );

    await act(async () => {
      fireEvent.click(within(turn()).getByRole("button", { name: "Copy" }));
    });

    const copied = String(writeText.mock.calls[0][0]).split("\n");
    expect(copied.slice(0, 3)).toEqual([
      "For you to decide",
      "",
      "At six [1], in the dark [2].",
    ]);
    expect(copied[5]).toMatch(/^\[1\] Ms Ashby, .* \(Check words\)$/);
    expect(copied[6]).toMatch(/^\[2\] Mr Hale, /);
    expect(copied[6]).not.toContain("Check words");
  });

  it("says an answer without sources was copied, not its sources", async () => {
    panel();
    await asked(answerResponse(["Nothing was said about that."]));

    await act(async () => {
      fireEvent.click(within(turn()).getByRole("button", { name: "Copy" }));
    });

    expect(writeText).toHaveBeenCalledWith("Nothing was said about that.");
    expect(said()).toBe(COPIED_ALONE);
  });

  it("says when the answer couldn't be copied", async () => {
    writeText.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    panel();
    await asked();

    await act(async () => {
      fireEvent.click(within(turn()).getByRole("button", { name: "Copy" }));
    });

    expect(said()).toBe(NOT_COPIED);
  });

  it("is under a complete answer only", async () => {
    const answer = answerAsItComes();
    panel();
    await asked(answer.response);
    expect(within(turn()).queryByRole("button", { name: "Copy" })).toBeNull();
    expect(
      within(turn()).queryByRole("button", { name: "Report a problem" })
    ).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop answering" }));
    });

    expect(within(turn()).queryByRole("button", { name: "Copy" })).toBeNull();
    expect(
      within(turn()).queryByRole("button", { name: "Report a problem" })
    ).toBeNull();
  });
});

describe("Report a problem (DIAAT-537)", () => {
  it("isn't offered while reports can't be sent", async () => {
    feedback.enabled = false;
    panel();
    await asked();

    expect(within(turn()).getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(
      within(turn()).queryByRole("button", { name: "Report a problem" })
    ).toBeNull();
  });

  it("opens a dialog that says what a report sends, and asks what's wrong", async () => {
    panel();
    await asked();

    await openReport();

    const opened = dialog() as HTMLElement;
    expect(opened).toBeTruthy();
    expect(opened.textContent).toContain(
      "This tells the BenchNotes team what's wrong, which hearing it was and who sent it, with the page's technical details. It doesn't send your question or the answer, and it doesn't change the transcript."
    );
    const reasons = within(opened).getByRole("radiogroup", {
      name: "What's wrong?",
    });
    expect(within(reasons).getAllByRole("radio")).toHaveLength(4);
    for (const reason of [
      "It says something the source doesn't",
      "It missed something that was said",
      "The source is the wrong passage",
      "Something else",
    ]) {
      expect(within(opened).getByRole("radio", { name: reason })).toBeTruthy();
    }
    expect(within(opened).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(
      within(opened).getByRole("button", { name: "Send report" })
    ).toBeTruthy();
  });

  it("opens with focus on the first choice", async () => {
    panel();
    await asked();

    await openReport();

    expect(document.activeElement).toBe(
      screen.getByRole("radio", {
        name: "It says something the source doesn't",
      })
    );
  });

  it("asks what's wrong before sending, with focus on the first choice, and says so with the choices", async () => {
    panel();
    await asked();
    await openReport();

    await sendReport();

    expect(
      within(dialog() as HTMLElement).getByText(SAY_WHATS_WRONG)
    ).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("radio", {
        name: "It says something the source doesn't",
      })
    );
    const reasons = screen.getByRole("radiogroup", { name: "What's wrong?" });
    expect(reasons.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(reasons.getAttribute("aria-describedby") ?? "")
        ?.textContent
    ).toBe(`Error: ${SAY_WHATS_WRONG}`);
    expect(request).not.toHaveBeenCalled();

    choose("Something else");
    expect(reasons.getAttribute("aria-invalid")).toBeNull();
    expect(reasons.getAttribute("aria-describedby")).toBeNull();
  });

  it("sends only what's wrong, the hearing and the page's details, then thanks the judge with focus back on Report a problem", async () => {
    panel();
    await asked();
    await openReport();

    choose("The source is the wrong passage");
    await sendReport();

    expect(sentReport()).toEqual({
      kind: "problem",
      description: "Ask about this hearing: The source is the wrong passage.",
      may_contact: false,
      technical: feedback.details,
      hearing: { hearing_id: HEARING },
    });
    const body = String((request.mock.calls[0][1] as RequestInit).body);
    expect(body).not.toContain("Ashby");
    expect(body).not.toContain("six");
    await waitFor(() => expect(dialog()).toBeNull());
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
    expect(document.activeElement).toBe(reportButton());
    expect(within(turn()).getByText(REPORT_SENT)).toBeTruthy();
  });

  it("sends the page's details as they were when it opened", async () => {
    const opened = feedback.details;
    panel();
    await asked();
    await openReport();
    feedback.details = { ...opened, window_width: 800, window_height: 600 };

    try {
      choose("Something else");
      await sendReport();

      expect(sentReport().technical).toEqual(opened);
      await waitFor(() => expect(said()).toBe(REPORT_SENT));
    } finally {
      feedback.details = opened;
    }
  });

  it("holds a switch of jurisdiction or role while a report is sent", async () => {
    const answered = sendingUntilAnswered();
    panel();
    await asked();
    await openReport();
    choose("Something else");

    await sendReport();
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    await answered({ data: { id: "report-1", ticket: null }, status: 201 });

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
  });

  it("says why a report wasn't sent, and stays open to try again", async () => {
    request.mockResolvedValueOnce({ error: "Too many", status: 429 });
    panel();
    await asked();
    await openReport();
    choose("Something else");

    await sendReport();

    expect(within(dialog() as HTMLElement).getByRole("alert").textContent).toBe(
      "You've sent a lot of feedback and reports recently. Try again later."
    );

    await sendReport();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(request).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
  });

  it("says to reload and ask again when the role or jurisdiction changed in another tab", async () => {
    request.mockResolvedValueOnce({
      error: "Changed",
      status: 409,
      code: CONTEXT_CHANGED,
    });
    panel();
    await asked();
    await openReport();
    choose("Something else");

    await sendReport();

    expect(within(dialog() as HTMLElement).getByRole("alert").textContent).toBe(
      "The jurisdiction or role you're working as has changed in another tab. Reload the page, then ask again and report the answer."
    );
  });

  it("keeps focus on Send report while sending, says it's sending, and sends once however often it's pressed", async () => {
    const answered = sendingUntilAnswered();
    panel();
    await asked();
    await openReport();
    choose("Something else");
    sendButton().focus();

    await sendReport();
    expect(sendButton().textContent).toBe("Sending...");
    expect(sendButton().getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(sendButton());
    expect(
      within(dialog() as HTMLElement).getByRole("status").textContent
    ).toBe("Sending your report");
    await act(async () => {
      fireEvent.click(sendButton());
    });
    await answered({ data: { id: "report-1", ticket: null }, status: 201 });

    expect(request).toHaveBeenCalledOnce();
    await waitFor(() => expect(dialog()).toBeNull());
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
    expect(document.activeElement).toBe(reportButton());
  });

  it("can be closed while sending, and then says the report was sent", async () => {
    const answered = sendingUntilAnswered();
    panel();
    await asked();
    await openReport();
    choose("Something else");
    await sendReport();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    await waitFor(() => expect(dialog()).toBeNull());
    await answered({ data: { id: "report-1", ticket: null }, status: 201 });

    expect(said()).toBe(REPORT_SENT);
    expect(within(turn()).getByText(REPORT_SENT)).toBeTruthy();
    expect(dialog()).toBeNull();
  });

  it("closed on Escape while sending, says by Copy why the report wasn't sent", async () => {
    const answered = sendingUntilAnswered();
    panel();
    await asked();
    await openReport();
    choose("Something else");
    await sendReport();

    fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });
    await waitFor(() => expect(dialog()).toBeNull());
    await answered({ error: "Too many", status: 429 });

    expect(said()).toBe(NOT_SENT.too_many);
    expect(within(turn()).getByText(NOT_SENT.too_many)).toBeTruthy();
  });

  it("opened again while sending, shows that report on its way", async () => {
    const answered = sendingUntilAnswered();
    panel();
    await asked();
    await openReport();
    choose("The source is the wrong passage");
    await sendReport();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    await waitFor(() => expect(dialog()).toBeNull());

    await openReport();
    expect(
      screen
        .getByRole("radio", { name: "The source is the wrong passage" })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(sendButton().getAttribute("aria-disabled")).toBe("true");
    await answered({ data: { id: "report-1", ticket: null }, status: 201 });

    await waitFor(() => expect(dialog()).toBeNull());
    expect(request).toHaveBeenCalledOnce();
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
  });

  it("minimised while sending, shows that report on its way once Ask is open again, and sends it once", async () => {
    const answered = sendingUntilAnswered();
    panel();
    await asked();
    await openReport();
    choose("Something else");
    await sendReport();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    await waitFor(() => expect(dialog()).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    fireEvent.click(
      screen.getByRole("button", { name: /^Ask about this hearing/ })
    );
    await openReport();
    expect(sendButton().textContent).toBe("Sending...");
    await act(async () => {
      fireEvent.click(sendButton());
    });
    await answered({ data: { id: "report-1", ticket: null }, status: 201 });

    expect(request).toHaveBeenCalledOnce();
    await waitFor(() => expect(dialog()).toBeNull());
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
    expect(within(turn()).getByText(REPORT_SENT)).toBeTruthy();
  });

  it("no longer says an earlier report was sent once another is started", async () => {
    panel();
    await asked();
    await openReport();
    choose("Something else");
    await sendReport();
    await waitFor(() => expect(said()).toBe(REPORT_SENT));
    request.mockRejectedValueOnce(new Error("offline"));

    await openReport();
    choose("The source is the wrong passage");
    await sendReport();
    expect(within(dialog() as HTMLElement).getByRole("alert").textContent).toBe(
      NOT_SENT.failed
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    await waitFor(() => expect(dialog()).toBeNull());

    expect(within(turn()).queryByText(REPORT_SENT)).toBeNull();
  });

  it("scrolls when it's taller than the window, as at high zoom", async () => {
    panel();
    await asked();
    await openReport();

    expect(dialog()?.className).toContain("max-h-[90dvh]");
    expect(dialog()?.className).toContain("overflow-y-auto");
  });

  it("isn't left for a passage when an answer to play comes while it's open", async () => {
    panel();
    await asked();
    const answer = answerAsItComes();
    fetchMock.mockResolvedValueOnce(answer.response);
    fireEvent.change(box(), { target: { value: "Play the break" } });
    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" });
    });
    await openReport();

    await act(async () => {
      answer.say({ type: "text", text: "At six [4]." });
      answer.say({
        type: "sources",
        sources: [apiSource(4, { speaker: "Ms Ashby", start_time: 893 })],
      });
      answer.say({ type: "done" });
      for (let turn = 0; turn < 3; turn++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });

    expect(onShowPassage).not.toHaveBeenCalled();
    expect(dialog()).toBeTruthy();
  });

  it("stays open when reports are switched off part way, says why it can't be sent, then gives focus to Copy", async () => {
    request.mockResolvedValueOnce({
      error: "Switched off",
      status: 403,
      code: FEEDBACK_REPORTS_DISABLED,
    });
    panel();
    await asked();
    await openReport();
    choose("Something else");

    reportsSwitched(false);
    expect(dialog()).toBeTruthy();
    await sendReport();
    expect(within(dialog() as HTMLElement).getByRole("alert").textContent).toBe(
      NOT_SENT.switched_off
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });

    await waitFor(() => expect(dialog()).toBeNull());
    expect(
      within(turn()).queryByRole("button", { name: "Report a problem" })
    ).toBeNull();
    expect(document.activeElement).toBe(
      within(turn()).getByRole("button", { name: "Copy" })
    );
  });

  it("says a report couldn't be sent when the call fails", async () => {
    request.mockRejectedValueOnce(new Error("offline"));
    panel();
    await asked();
    await openReport();
    choose("Something else");

    await sendReport();

    expect(within(dialog() as HTMLElement).getByRole("alert").textContent).toBe(
      "Your report couldn't be sent. Try again."
    );
  });

  it("closes on Cancel without sending, with focus back on Report a problem, and starts afresh when opened again", async () => {
    panel();
    await asked();
    await openReport();
    choose("Something else");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });

    await waitFor(() => expect(dialog()).toBeNull());
    expect(document.activeElement).toBe(reportButton());
    expect(request).not.toHaveBeenCalled();

    await openReport();
    expect(
      screen
        .getByRole("radio", { name: "Something else" })
        .getAttribute("aria-checked")
    ).toBe("false");
  });

  it("closes on Escape, leaving Ask open as a sheet on a narrow window", async () => {
    media.set(WIDE, false);
    panel();
    fireEvent.click(
      screen.getByRole("button", { name: /^Ask about this hearing/ })
    );
    await asked();
    await openReport();

    fireEvent.keyDown(dialog() as HTMLElement, { key: "Escape" });

    await waitFor(() => expect(dialog()).toBeNull());
    expect(
      screen.getByRole("dialog", { name: "Ask about this hearing" })
    ).toBeTruthy();
  });
});
