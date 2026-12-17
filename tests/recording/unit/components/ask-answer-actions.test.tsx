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
  REPORT_SENT,
  SAY_WHATS_WRONG,
} from "@/components/ask/answer-actions";
import { AskPanel, type ShownPassage } from "@/components/ask/ask-panel";
import type { AskSource } from "@/lib/ask/answer";
import {
  answerAsItComes,
  answerResponse,
  apiSource,
  fakeMediaQueries,
} from "../ask-fixtures";

// DIAAT-537: Copy and Report a problem, under a complete answer.

const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiClient: { request } }));

const feedback = vi.hoisted(() => ({
  enabled: true,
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
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: feedback.enabled,
    openFeedback: () => undefined,
    setAbout: () => undefined,
    pageDetails: () => feedback.details,
  }),
}));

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

function panel() {
  return render(
    <AskPanel
      hearingId={HEARING}
      caseReference="AB/12345/2026"
      transcriptReady
      severalDays={false}
      onShowPassage={vi.fn<
        (source: AskSource, play: boolean) => ShownPassage
      >()}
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
        /^At six \[1\], in the dark \[2\]\.\n\nSources\n\[1\] Ms Ashby, 14:53: /
      )
    );
    expect(said()).toBe(COPIED);
    expect(within(turn()).getByText(COPIED)).toBeTruthy();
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
      "This tells the Bench Notes team what's wrong and which hearing it was, with the page's technical details. It doesn't send your question or the answer, and it doesn't change the transcript."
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

  it("asks what's wrong before sending, with focus on the first choice", async () => {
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
    expect(request).not.toHaveBeenCalled();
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
    expect(document.activeElement).toBe(reportButton());
    expect(said()).toBe(REPORT_SENT);
    expect(within(turn()).getByText(REPORT_SENT)).toBeTruthy();
  });

  it("says why a report wasn't sent, and stays open to try again", async () => {
    request.mockResolvedValueOnce({ error: "Too many", status: 429 });
    panel();
    await asked();
    await openReport();
    choose("Something else");

    await sendReport();

    expect(within(dialog() as HTMLElement).getByRole("alert").textContent).toBe(
      "You've sent a lot of reports today. Try again tomorrow."
    );

    await sendReport();
    await waitFor(() => expect(dialog()).toBeNull());
    expect(request).toHaveBeenCalledTimes(2);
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
