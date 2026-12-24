import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { switchFailedMessage } from "@/components/access/context-switcher";
import {
  KEPT,
  LAST_30_SECONDS,
  NOT_SENT_WHILE_CLOSED,
  RECORDING_STARTED,
  SENT_WHILE_CLOSED,
  switchedOffWhileClosed,
  THANKS_TITLE,
  TITLE,
} from "@/components/feedback/feedback-dialog";
import {
  formatDuration,
  formatSize,
  NO_MICROPHONE,
  RECORDING_PROBLEMS,
} from "@/components/feedback/screen-recording-panel";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import {
  clearFailedCalls,
  recordFailedCall,
} from "@/lib/feedback/failed-calls";
import {
  type ActiveRecording,
  type RecordingCallbacks,
  RecordingProblemError,
  type ScreenRecording,
} from "@/lib/feedback/screen-recorder";
import {
  JurisdictionSwitchError,
  prepareForJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { DEFAULT_SUPPORT_EMAIL as SUPPORT_EMAIL } from "@/lib/support-contact";
import { toast } from "@/lib/toast";
import {
  type FeedbackAbout,
  FeedbackProvider,
  useFeedback,
  useFeedbackAbout,
} from "@/providers/feedback";

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
let mockReportsOn = true;
vi.mock("@/providers/runtime-flags", () => ({
  useFeedbackReports: () => mockReportsOn,
}));
vi.mock("@/providers/access", async () => {
  const helpers = await import("../access-helpers");
  return helpers.mockAccessModule(helpers.ME.judge);
});
const recorder = vi.hoisted(() => ({
  canRecordScreen: vi.fn(),
  startScreenRecording: vi.fn(),
}));
vi.mock("@/lib/feedback/screen-recorder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/feedback/screen-recorder")>()),
  canRecordScreen: recorder.canRecordScreen,
  startScreenRecording: recorder.startScreenRecording,
}));

// Radix's radios and checkboxes (inside a form) measure themselves; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

const request = vi.mocked(apiClient.request);
const createObjectURL = vi.fn((_blob: Blob) => "blob:the-recording");
const revokeObjectURL = vi.fn((_url: string) => undefined);
const HEARING_ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
const DAY_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const LABEL = "PA/05217/2025, Day 2, 3 December 2026";
const HEARING: FeedbackAbout = {
  hearingId: HEARING_ID,
  dayId: DAY_ID,
  label: LABEL,
};
const OTHER_HEARING: FeedbackAbout = {
  hearingId: "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e",
  dayId: null,
  label: "PA/05218/2025, 4 December 2026",
};
const TEXT =
  "The audio stopped at 10:42; select the reason from -- <u>again</u>";
const ACCEPTED = {
  id: "0f9e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f",
  issue_type: "Bug",
  priority: "Highest",
  ticket: null,
  team_alerted: false,
};
const VIDEO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);
const PROBLEM = "Something's wrong";
const IDEA = "I have an idea";
const PRAISE = "Something's good";

function Opener() {
  const { enabled, openFeedback } = useFeedback();
  return enabled ? (
    <button
      type="button"
      onClick={(event) => openFeedback(event.currentTarget)}
    >
      Open the form
    </button>
  ) : (
    <p>Feedback is off</p>
  );
}

function HearingPage({ about }: { about: FeedbackAbout }) {
  useFeedbackAbout(about);
  return null;
}

interface PageShown {
  onHearingPage?: boolean;
  hearing?: FeedbackAbout | null;
}

function form({
  onHearingPage = false,
  hearing = onHearingPage ? HEARING : null,
}: PageShown = {}) {
  return (
    <FeedbackProvider webVersion="a4002ba">
      {hearing && <HearingPage about={hearing} />}
      <Opener />
    </FeedbackProvider>
  );
}

function renderForm(options: PageShown = {}) {
  return render(form(options));
}

function open() {
  fireEvent.click(screen.getByRole("button", { name: "Open the form" }));
  return screen.getByRole("dialog");
}

function choose(kind: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${kind}`) }));
  return screen.getByRole("dialog", { name: kind });
}

function textbox(label = "What happened?") {
  return screen.getByRole("textbox", { name: label }) as HTMLTextAreaElement;
}

function write(text: string, label = "What happened?") {
  fireEvent.change(textbox(label), { target: { value: text } });
}

function tick(name: string) {
  fireEvent.click(screen.getByRole("checkbox", { name }));
}

async function send() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
  });
}

function pendingAnswer() {
  let answer: (value: ApiResponse<unknown>) => void = () => undefined;
  request.mockReturnValue(
    new Promise<ApiResponse<unknown>>((resolve) => {
      answer = resolve;
    })
  );
  return (value: ApiResponse<unknown>) => answer(value);
}

/** The report sent, and the recording's bytes after it, if any. */
async function sent(call = 0) {
  const body = request.mock.calls[call][1]?.body;
  if (typeof body === "string") {
    return { report: JSON.parse(body), video: null };
  }
  const bytes = new Uint8Array(await (body as Blob).arrayBuffer());
  const end = bytes.indexOf(0x0a);
  return {
    report: JSON.parse(new TextDecoder().decode(bytes.slice(0, end))),
    video: Array.from(bytes.slice(end + 1)),
  };
}

function recordingWillStart({ withVoice = true, voiceRefused = false } = {}) {
  const active: ActiveRecording = {
    withVoice,
    voiceRefused,
    stop: vi.fn(),
    discard: vi.fn(),
  };
  let given: RecordingCallbacks | null = null;
  recorder.startScreenRecording.mockImplementation(
    async (_withVoice: boolean, callbacks: RecordingCallbacks) => {
      given = callbacks;
      return active;
    }
  );
  return {
    active,
    callbacks(): RecordingCallbacks {
      if (!given) throw new Error("No recording was started");
      return given;
    },
  };
}

function made(overrides: Partial<ScreenRecording> = {}): ScreenRecording {
  return {
    blob: new Blob([VIDEO], { type: "video/webm" }),
    mimeType: "video/webm",
    durationSeconds: 48.2,
    withVoice: true,
    voiceRefused: false,
    ...overrides,
  };
}

async function startRecording() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Record my screen" }));
  });
}

function bar() {
  return screen.getByRole("region", { name: "Recording your screen" });
}

/** Records from the form shown, and ends the recording as Stop would. */
async function recordAndStop(
  recording: ReturnType<typeof recordingWillStart>,
  result: ScreenRecording = made()
) {
  await startRecording();
  fireEvent.click(
    within(bar()).getByRole("button", { name: "Stop recording" })
  );
  act(() => recording.callbacks().onEnd(result));
}

beforeEach(() => {
  mockReportsOn = true;
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
  vi.mocked(toast.info).mockReset();
  request.mockReset();
  request.mockResolvedValue({ data: ACCEPTED, status: 201 });
  recorder.canRecordScreen.mockReset().mockReturnValue(true);
  recorder.startScreenRecording.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  clearFailedCalls();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  window.history.replaceState(null, "", "/");
  document.documentElement.classList.remove("dark");
});

/** The text of everything put on the page, or taken off it, while the form opens: what showed even for a moment. */
function whatOpeningShows(): string {
  const watched = new MutationObserver(() => undefined);
  watched.observe(document.body, { childList: true, subtree: true });
  open();
  const changed = watched
    .takeRecords()
    .flatMap((record) => [...record.addedNodes, ...record.removedNodes]);
  watched.disconnect();
  return changed.map((node) => node.textContent ?? "").join("\n");
}

describe("formatDuration and formatSize", () => {
  it.each([
    [0, "0:00"],
    [48.2, "0:48"],
    [270, "4:30"],
    [300, "5:00"],
  ])("%s seconds read %s", (seconds, shown) => {
    expect(formatDuration(seconds)).toBe(shown);
  });

  it.each([
    [8, "1 KB"],
    [99_999, "100 KB"],
    [100_000, "0.1 MB"],
    [6_200_000, "6.2 MB"],
  ])("%s bytes read %s", (bytes, shown) => {
    expect(formatSize(bytes)).toBe(shown);
  });
});

describe("Give feedback (DIAAT-461)", () => {
  it("is not there, and no call is watched, while the flag is off", () => {
    mockReportsOn = false;
    const before = window.fetch;
    renderForm();

    expect(screen.getByText("Feedback is off")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.fetch).toBe(before);
  });

  it("watches failed calls while it is on, and stops when it goes", () => {
    const before = window.fetch;
    const { unmount } = renderForm();

    expect(window.fetch).not.toBe(before);
    unmount();
    expect(window.fetch).toBe(before);
  });

  it("offers the three kinds of feedback, in the design's words and order, and a way to contact support", () => {
    renderForm();
    const dialog = within(open());

    expect(screen.getByRole("dialog", { name: TITLE })).toBeTruthy();
    expect(
      dialog.getByText("It goes straight to the BenchNotes team.")
    ).toBeTruthy();
    expect(
      dialog.getAllByRole("listitem").map((item) => item.textContent)
    ).toEqual([
      `${PROBLEM}An error, something confusing, or something that doesn't work`,
      `${IDEA}Something that would make your work easier`,
      `${PRAISE}Tell us what works, so we keep it`,
    ]);
    expect(
      dialog.getByRole("link", { name: "Contact support" }).getAttribute("href")
    ).toBe(`mailto:${SUPPORT_EMAIL}`);
  });

  it("offers the one support contact as a link in a new tab when it is a web link (D21)", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPPORT_CONTACT",
      "https://halo.example.gov.uk/new"
    );
    renderForm();
    const dialog = within(open());

    const link = dialog.getByRole("link", { name: /Contact support/ });
    expect(link.getAttribute("href")).toBe("https://halo.example.gov.uk/new");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(link.textContent).toContain("(opens in a new tab)");
    expect(switchedOffWhileClosed()).not.toContain("@");
  });

  it("asks a problem what happened and whether the sender can carry on, and offers a recording", () => {
    renderForm();
    open();
    const dialog = within(choose(PROBLEM));

    expect(textbox()).toBeTruthy();
    expect(
      dialog.getByText("What were you trying to do, and what happened instead?")
    ).toBeTruthy();
    expect(
      dialog.getByRole("group", { name: "Can you carry on with your work?" })
    ).toBeTruthy();
    expect(
      dialog.getAllByRole("radio").map((radio) => radio.getAttribute("value"))
    ).toEqual(["stuck", "slowed_down", "minor"]);
    for (const answer of [
      "No, I'm stuck",
      "Yes, but it's slowing me down",
      "Yes, it's minor",
    ]) {
      expect(dialog.getByRole("radio", { name: answer })).toBeTruthy();
    }
    expect(
      dialog.getByRole("button", { name: "Record my screen" })
    ).toBeTruthy();
  });

  it("asks for an idea with a recording offered, and what worked well without one", () => {
    renderForm();
    open();
    const idea = within(choose(IDEA));
    expect(textbox("What's your idea?")).toBeTruthy();
    expect(idea.getByText("What would it help you do?")).toBeTruthy();
    expect(idea.queryByRole("radio")).toBeNull();
    expect(idea.getByRole("button", { name: "Record my screen" })).toBeTruthy();

    fireEvent.click(idea.getByRole("button", { name: "Back" }));
    const praise = within(choose(PRAISE));
    expect(textbox("What worked well?")).toBeTruthy();
    expect(
      praise.getByText("Tell us what you liked, so we keep it.")
    ).toBeTruthy();
    expect(praise.queryByRole("radio")).toBeNull();
    expect(
      praise.queryByRole("button", { name: "Record my screen" })
    ).toBeNull();
  });

  it("goes back to the choices, keeping what was written, with the title in focus at each step", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(PROBLEM)
    );
    write(TEXT);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog", { name: TITLE })).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe(TITLE)
    );
    choose(IDEA);
    expect(textbox("What's your idea?").value).toBe(TEXT);
  });

  it.each([
    [
      PROBLEM,
      "Describe what happened, or record your screen",
      "What happened?",
    ],
    [IDEA, "Describe your idea, or record your screen", "What's your idea?"],
    [PRAISE, "Tell us what worked well", "What worked well?"],
  ])("sends nothing for %s without a description, and says so at the top and at the field", async (kind, message, label) => {
    renderForm();
    open();
    choose(kind);
    await send();

    expect(request).not.toHaveBeenCalled();
    const summary = screen.getByRole("alert");
    expect(within(summary).getByText("There is a problem")).toBeTruthy();
    const link = within(summary).getByRole("link", { name: message });
    await waitFor(() => expect(document.activeElement).toBe(summary));
    const field = textbox(label);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("aria-describedby")).toContain(
      "feedback-description-error"
    );
    expect(
      document.getElementById("feedback-description-error")?.textContent
    ).toBe(message);

    fireEvent.click(link);
    expect(document.activeElement).toBe(field);
  });

  it("takes only invisible characters as nothing written", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    write("  ​⁠ ");
    await send();

    expect(request).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("counts the characters from three quarters of the limit, and sends nothing over 1,000", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    write("a".repeat(749));
    expect(screen.queryByText(/characters? remaining/)).toBeNull();

    write("a".repeat(750));
    expect(screen.getByText("You have 250 characters remaining")).toBeTruthy();

    write("a".repeat(1001));
    expect(screen.getByText("You have 1 character too many")).toBeTruthy();
    await send();
    expect(request).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole("alert")).getByRole("link", {
        name: "What happened must be 1,000 characters or fewer",
      })
    ).toBeTruthy();
  });

  it("announces the count once typing stops", () => {
    vi.useFakeTimers();
    renderForm();
    open();
    choose(PROBLEM);
    write("a".repeat(900));
    const announced = () =>
      document.querySelector('[aria-live="polite"]')?.textContent;

    expect(announced()).toBe("");
    act(() => vi.advanceTimersByTime(1000));
    expect(announced()).toBe("You have 100 characters remaining");
  });

  it("shows the page's details that will be sent, in its own words", () => {
    window.history.replaceState(null, "", "/recording");
    renderForm();
    recordFailedCall({
      method: "GET",
      url: "/api/hearings?page=2",
      status: 503,
    });
    open();
    const dialog = within(choose(PROBLEM));

    expect(
      dialog.getByText("We'll also send details of this page")
    ).toBeTruthy();
    const rows = Object.fromEntries(
      Array.from(document.querySelectorAll("dt")).map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ])
    );
    expect(rows).toMatchObject({
      Page: "Recordings",
      Address: "/recording",
      Jurisdiction: "Employment Tribunal",
      "Signed in as": "Some One",
      "BenchNotes version": "a4002ba",
    });
    expect(rows["Errors on this page"]).toBe("GET /api/hearings: 503");
    expect(rows.Browser).toContain(
      `window ${window.innerWidth}×${window.innerHeight}, light appearance`
    );
    expect(rows.Hearing).toBeUndefined();
    expect(
      dialog
        .getByRole("checkbox", {
          name: "Send these details (they help us find the problem)",
        })
        .getAttribute("aria-checked")
    ).toBe("true");
  });

  it("sends a problem: its answer, the trimmed text, contact, and the page's details, then thanks the sender", async () => {
    document.documentElement.classList.add("dark");
    renderForm();
    open();
    choose(PROBLEM);
    write(`  ${TEXT}  `);
    fireEvent.click(screen.getByRole("radio", { name: "No, I'm stuck" }));
    await send();

    expect(request).toHaveBeenCalledTimes(1);
    const { report, video } = await sent();
    expect(video).toBeNull();
    expect(report).toMatchObject({
      kind: "problem",
      description: TEXT,
      impact: "stuck",
      may_contact: true,
      technical: {
        page: "/",
        web_version: "a4002ba",
        window_width: window.innerWidth,
        window_height: window.innerHeight,
        appearance: "dark",
        failed_calls: [],
      },
    });
    expect(report.hearing).toBeUndefined();
    expect(report.recording).toBeUndefined();

    const thanks = within(screen.getByRole("dialog", { name: THANKS_TITLE }));
    expect(thanks.getByText("Reference 0f9e8d7c")).toBeTruthy();
    expect(thanks.getByText(TEXT)).toBeTruthy();
    expect(
      thanks.getAllByRole("listitem").map((item) => item.textContent)
    ).toEqual([
      "Your description",
      "Page details: Home",
      "You're happy for us to contact you",
    ]);
  });

  it("shows the ticket when there is one, and never the type, the priority or an alert the report was given", async () => {
    request.mockResolvedValue({
      data: { ...ACCEPTED, ticket: "DIAAT-512", team_alerted: true },
      status: 201,
    });
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    fireEvent.click(screen.getByRole("radio", { name: "No, I'm stuck" }));
    await send();

    const thanks = screen.getByRole("dialog", { name: THANKS_TITLE });
    expect(within(thanks).getByText("DIAAT-512")).toBeTruthy();
    expect(thanks.textContent).not.toMatch(/\bBug\b|priority|Highest|alerted/i);
  });

  it("sends an idea with no answer to whether the sender can carry on, and shows the start of a long one", async () => {
    request.mockResolvedValue({
      data: { ...ACCEPTED, issue_type: "Story", priority: null },
      status: 201,
    });
    const long = `${"word ".repeat(30)}end`;
    renderForm();
    open();
    choose(PROBLEM);
    fireEvent.click(screen.getByRole("radio", { name: "Yes, it's minor" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    choose(IDEA);
    write(long, "What's your idea?");
    await send();

    const { report } = await sent();
    expect(report.kind).toBe("idea");
    expect(report.impact).toBeUndefined();
    const thanks = within(screen.getByRole("dialog", { name: THANKS_TITLE }));
    expect(thanks.getByText(`${"word ".repeat(18).trimEnd()}...`)).toBeTruthy();
  });

  it("leaves the page's details out, and says so, when unticked", async () => {
    renderForm({ onHearingPage: true });
    open();
    choose(PRAISE);
    write(TEXT, "What worked well?");
    tick("Send these details (they help us find the problem)");
    expect(
      screen.getByText("Details of this page will not be sent")
    ).toBeTruthy();
    await send();

    const { report } = await sent();
    expect(report.kind).toBe("praise");
    expect(report.technical).toBeUndefined();
    expect(report.hearing).toBeUndefined();
    expect(
      within(screen.getByRole("dialog", { name: THANKS_TITLE })).getByText(
        "No page details"
      )
    ).toBeTruthy();
  });

  it("says the sender may not be contacted when unticked", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    tick("You can contact me about this");
    await send();

    expect((await sent()).report.may_contact).toBe(false);
    expect(
      within(screen.getByRole("dialog", { name: THANKS_TITLE })).getByText(
        "We won't contact you about this"
      )
    ).toBeTruthy();
  });

  it("names the hearing a page shows, and sends its ids, never its case reference", async () => {
    renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);

    expect(screen.getByText(LABEL)).toBeTruthy();
    write(TEXT);
    await send();

    const { report } = await sent();
    expect(report.hearing).toEqual({ hearing_id: HEARING_ID, day_id: DAY_ID });
    expect(JSON.stringify(report)).not.toContain("PA/05217/2025");
  });

  it.each([
    [
      "the limit",
      { error: "x", status: 429 },
      false,
      "You have sent a lot of feedback today",
    ],
    [
      "a recording too large",
      { error: "x", status: 413 },
      false,
      "Your recording is too large to send",
    ],
    [
      "the flag switched off",
      { error: "x", status: 403, code: "feedback_reports_disabled" },
      false,
      "Feedback cannot be sent from BenchNotes at the moment",
    ],
    [
      "a hearing the sender cannot read",
      { error: "x", status: 404 },
      true,
      "could not be sent with this hearing's details",
    ],
    [
      "another jurisdiction or role in another tab",
      { error: "x", status: 409, code: "context_changed" },
      true,
      "has changed in another tab",
    ],
    [
      "a server error",
      { error: "x", status: 500 },
      false,
      "Your feedback could not be sent. Try again.",
    ],
  ])("says why it could not send, for %s, and keeps what was written", async (_label, answer, onHearingPage, message) => {
    request.mockResolvedValue(answer);
    renderForm({ onHearingPage });
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();

    expect(screen.getByRole("alert").textContent).toContain(message);
    expect(textbox().value).toBe(TEXT);
  });

  it.each([
    ["a hearing the sender cannot read", { error: "x", status: 404 }, true],
    [
      "another jurisdiction or role in another tab",
      { error: "x", status: 409, code: "context_changed" },
      true,
    ],
    ["a server error", { error: "x", status: 500 }, false],
  ])("opens the page details where unticking them is the way to send, for %s", async (_label, answer, opened) => {
    request.mockResolvedValue(answer);
    renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();

    const section = screen.getByText(/details of this page/).closest("details");
    expect(section?.open).toBe(opened);
  });

  it("sends once however often Send is pressed, and says it is sending", async () => {
    const answer = pendingAnswer();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    await send();

    expect(request).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Sending/ })).toBeTruthy();
    expect(screen.getByText("Sending your feedback")).toBeTruthy();
    await act(async () => answer({ data: ACCEPTED, status: 201 }));
    expect(screen.getByRole("dialog", { name: THANKS_TITLE })).toBeTruthy();
  });

  it("gives focus back to what opened it when it closes", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Open the form" })
      )
    );
  });

  it.each([
    [
      "hidden",
      (opener: HTMLElement) => {
        opener.checkVisibility = () => false;
      },
    ],
    [
      "removed",
      (opener: HTMLElement) => {
        Object.defineProperty(opener, "isConnected", { value: false });
      },
    ],
    [
      "disabled",
      (opener: HTMLElement) => {
        opener.setAttribute("disabled", "");
      },
    ],
    [
      "hidden behind another dialog",
      (opener: HTMLElement) => {
        opener.setAttribute("aria-hidden", "true");
      },
    ],
  ])("gives focus to the first way in still shown when what opened it has been %s", async (_how, lose) => {
    render(
      <FeedbackProvider webVersion="a4002ba">
        <Opener />
        <button type="button" data-feedback-entry>
          The header's icon
        </button>
        <button type="button" data-feedback-entry>
          The account menu
        </button>
      </FeedbackProvider>
    );
    const icon = screen.getByRole("button", { name: "The header's icon" });
    const accountMenu = screen.getByRole("button", {
      name: "The account menu",
    });
    const opener = screen.getByRole("button", { name: "Open the form" });
    icon.checkVisibility = () => false;
    open();
    lose(opener);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(document.activeElement).toBe(accountMenu));
  });

  it("gives focus to the first way in when nothing had focus as it opened", async () => {
    function Unfocused() {
      const { openFeedback } = useFeedback();
      return (
        <button type="button" onClick={() => openFeedback()}>
          Open with nothing in focus
        </button>
      );
    }
    render(
      <FeedbackProvider webVersion="a4002ba">
        <Unfocused />
        <button type="button" data-feedback-entry>
          The header's icon
        </button>
      </FeedbackProvider>
    );
    const icon = screen.getByRole("button", { name: "The header's icon" });
    fireEvent.click(
      screen.getByRole("button", { name: "Open with nothing in focus" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() => expect(document.activeElement).toBe(icon));
  });

  it("keeps what was written when closed unsent, says so, and carries on when opened again", () => {
    renderForm();
    open();
    choose(IDEA);
    write(TEXT, "What's your idea?");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toast.info).toHaveBeenCalledWith(KEPT);
    open();
    expect(textbox("What's your idea?").value).toBe(TEXT);
  });

  it("says nothing when closed with nothing written", () => {
    renderForm();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    open();
    choose(PROBLEM);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(toast.info).not.toHaveBeenCalled();
  });

  it("starts afresh after one is sent, from Send more feedback or on opening again", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    fireEvent.click(screen.getByRole("button", { name: "Send more feedback" }));

    expect(screen.getByRole("dialog", { name: TITLE })).toBeTruthy();
    choose(PROBLEM);
    expect(textbox().value).toBe("");
    write(TEXT);
    await send();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toast.info).not.toHaveBeenCalled();

    open();
    expect(screen.getByRole("dialog", { name: TITLE })).toBeTruthy();
  });

  it("takes the page's details afresh for a report started with Send more feedback", async () => {
    const { rerender } = renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    window.history.replaceState(null, "", "/recording");
    rerender(form());
    recordFailedCall({
      method: "GET",
      url: "/api/hearings?page=2",
      status: 503,
    });
    fireEvent.click(screen.getByRole("button", { name: "Send more feedback" }));
    choose(PROBLEM);

    expect(screen.queryByText(LABEL)).toBeNull();
    write(TEXT);
    await send();
    const { report } = await sent(1);
    expect(report.hearing).toBeUndefined();
    expect(report.technical).toMatchObject({
      page: "/recording",
      failed_calls: [{ method: "GET", route: "/api/hearings", status: 503 }],
    });
  });

  it("takes the page's details afresh when opened again on another page with nothing written or recorded", async () => {
    const { rerender } = renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    rerender(form({ hearing: OTHER_HEARING }));
    open();

    expect(screen.getByRole("dialog", { name: PROBLEM })).toBeTruthy();
    expect(screen.queryByText(LABEL)).toBeNull();
    expect(screen.getByText(OTHER_HEARING.label)).toBeTruthy();
    write(TEXT);
    await send();
    expect((await sent()).report.hearing).toEqual({
      hearing_id: OTHER_HEARING.hearingId,
    });
  });

  it("clears a refused send's message when it takes another page's details afresh", async () => {
    request.mockResolvedValue({ error: "x", status: 404 });
    const { rerender } = renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    expect(screen.getByRole("alert").textContent).toContain(
      "could not be sent with this hearing's details"
    );
    write("");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    rerender(form({ hearing: OTHER_HEARING }));
    open();

    expect(screen.getByText(OTHER_HEARING.label)).toBeTruthy();
    expect(
      screen.queryByText(/could not be sent with this hearing's details/)
    ).toBeNull();
  });

  it("keeps the page's details when opened again on another page with something written", async () => {
    const { rerender } = renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);
    write(TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    rerender(form({ hearing: OTHER_HEARING }));
    open();

    expect(screen.getByText(LABEL)).toBeTruthy();
    expect(screen.queryByText(OTHER_HEARING.label)).toBeNull();
    await send();
    expect((await sent()).report.hearing).toEqual({
      hearing_id: HEARING_ID,
      day_id: DAY_ID,
    });
  });

  it("thanks the sender in a toast when it was sent after the form was closed", async () => {
    const answer = pendingAnswer();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(toast.info).not.toHaveBeenCalled();
    await act(async () => answer({ data: ACCEPTED, status: 201 }));
    expect(toast.success).toHaveBeenCalledWith(SENT_WHILE_CLOSED);
  });

  it("says in a toast when it could not be sent after the form was closed, and why on opening it again", async () => {
    const answer = pendingAnswer();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await act(async () => answer({ error: "x", status: 500 }));

    expect(toast.error).toHaveBeenCalledWith(NOT_SENT_WHILE_CLOSED);
    open();
    expect(screen.getByRole("alert").textContent).toContain(
      "Your feedback could not be sent"
    );
  });

  it("stays open with what was written when the flag goes off, keeps it when closed, and does not open by itself when it comes back", () => {
    const { rerender } = renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    mockReportsOn = false;
    rerender(form());

    expect(textbox().value).toBe(TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toast.info).toHaveBeenCalledWith(KEPT);
    mockReportsOn = true;
    rerender(form());
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    expect(textbox().value).toBe(TEXT);
  });

  it("says in a toast that feedback is switched off, when that is why one sent after closing the form was refused", async () => {
    const answer = pendingAnswer();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await act(async () =>
      answer({ error: "x", status: 403, code: "feedback_reports_disabled" })
    );

    expect(toast.error).toHaveBeenCalledWith(switchedOffWhileClosed());
    const shown = whatOpeningShows();
    expect(textbox().value).toBe(TEXT);
    expect(shown).not.toContain("Feedback cannot be sent from BenchNotes");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it('opens again without the "switched off" message, when that was why one sent from the open form was refused', async () => {
    const answer = pendingAnswer();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await send();
    await act(async () =>
      answer({ error: "x", status: 403, code: "feedback_reports_disabled" })
    );
    expect(screen.getByRole("alert").textContent).toContain(
      "Feedback cannot be sent from BenchNotes"
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    const shown = whatOpeningShows();
    expect(textbox().value).toBe(TEXT);
    expect(shown).not.toContain("Feedback cannot be sent from BenchNotes");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("opens again without its old error summary", async () => {
    renderForm();
    open();
    choose(PROBLEM);
    await send();
    expect(screen.getByText("There is a problem")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(whatOpeningShows()).not.toContain("There is a problem");
    expect(screen.queryByText("There is a problem")).toBeNull();
  });

  it("keeps each kind's words readable on hover: the card turns grey and its hint dark, never grey on blue", () => {
    renderForm();
    open();
    const card = screen.getByRole("button", { name: /^Something's wrong/ });

    expect(card.className).toContain("hover:bg-muted");
    expect(card.className).not.toContain("hover:bg-accent");
    expect(
      within(card).getByText(/^An error, something confusing/).className
    ).toContain("group-hover:text-foreground");
  });
});

describe("Give feedback: a screen recording (DIAAT-461)", () => {
  it("says what recording does, with the voice ticked", () => {
    renderForm();
    open();
    const panel = within(
      within(choose(PROBLEM)).getByRole("region", { name: "Screen recording" })
    );

    expect(panel.getByText("Show us with a screen recording")).toBeTruthy();
    expect(
      panel.getByText(/This window moves out of the way while you record/)
    ).toBeTruthy();
    expect(panel.getByText(/Up to 5 minutes/)).toBeTruthy();
    expect(
      panel
        .getByRole("checkbox", {
          name: "Record my voice too, so I can talk you through it",
        })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(
      panel.getByText(
        "Recordings can show case details. Only record what we need to see."
      )
    ).toBeTruthy();
  });

  it("moves the form out of the way while recording, with Stop in focus and the time and voice shown", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await startRecording();

    expect(recorder.startScreenRecording).toHaveBeenCalledWith(
      true,
      expect.anything(),
      expect.any(AbortSignal)
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    const shown = within(bar());
    expect(shown.getByText("0:00")).toBeTruthy();
    expect(shown.getByText("Voice on")).toBeTruthy();
    const stop = shown.getByRole("button", { name: "Stop recording" });
    await waitFor(() => expect(document.activeElement).toBe(stop));
    expect(screen.getByText(RECORDING_STARTED)).toBeTruthy();
    expect(toast.info).not.toHaveBeenCalled();

    act(() => recording.callbacks().onTick?.(31));
    expect(shown.getByText("0:31")).toBeTruthy();
    act(() => recording.callbacks().onWarning?.());
    expect(screen.getByText(LAST_30_SECONDS)).toBeTruthy();
  });

  it("records without the voice when unticked", async () => {
    recordingWillStart({ withVoice: false });
    renderForm();
    open();
    choose(PROBLEM);
    tick("Record my voice too, so I can talk you through it");
    await startRecording();

    expect(recorder.startScreenRecording).toHaveBeenCalledWith(
      false,
      expect.anything(),
      expect.any(AbortSignal)
    );
    expect(within(bar()).getByText("No voice")).toBeTruthy();
  });

  it("brings the form back on Stop, as it was, with the recording to watch and focus on it", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await recordAndStop(recording);

    expect(recording.active.stop).toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: PROBLEM });
    expect(
      screen.queryByRole("region", { name: "Recording your screen" })
    ).toBeNull();
    expect(textbox().value).toBe(TEXT);
    expect(dialog.querySelector("video")?.getAttribute("src")).toBe(
      "blob:the-recording"
    );
    const attached =
      within(dialog).getByText("Recording attached").parentElement;
    expect(attached?.textContent).toBe(
      "Recording attached· 0:48 · with your voice · 1 KB"
    );
    await waitFor(() => expect(document.activeElement).toBe(attached));
  });

  it("keeps the details of the page the form was opened on, when the recording ends on another page", async () => {
    const recording = recordingWillStart();
    const { rerender } = renderForm({ onHearingPage: true });
    open();
    choose(PROBLEM);
    await startRecording();
    window.history.replaceState(null, "", "/recording");
    rerender(form({ hearing: OTHER_HEARING }));
    fireEvent.click(
      within(bar()).getByRole("button", { name: "Stop recording" })
    );
    act(() => recording.callbacks().onEnd(made()));

    expect(screen.getByText(LABEL)).toBeTruthy();
    await send();
    const { report } = await sent();
    expect(report.hearing).toEqual({ hearing_id: HEARING_ID, day_id: DAY_ID });
    expect(report.technical.page).toBe("/");
  });

  it("sends the recording after the report, in the same request, and a recording alone is enough", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    await recordAndStop(recording);
    await send();

    const { report, video } = await sent();
    expect(report).toMatchObject({
      kind: "problem",
      description: "",
      recording: {
        mime_type: "video/webm",
        duration_seconds: 48.2,
        with_voice: true,
      },
    });
    expect(video).toEqual(Array.from(VIDEO));
    expect(
      within(screen.getByRole("dialog", { name: THANKS_TITLE })).getByText(
        "Your recording (0:48 with voice)"
      )
    ).toBeTruthy();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:the-recording");
  });

  it("thanks the sender for the description and the recording when both were sent", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(IDEA);
    write(TEXT, "What's your idea?");
    await recordAndStop(recording, made({ withVoice: false }));
    await send();

    expect(
      within(screen.getByRole("dialog", { name: THANKS_TITLE })).getByText(
        "Your description and recording (0:48 no voice)"
      )
    ).toBeTruthy();
  });

  it("never sends a recording with praise", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    await recordAndStop(recording);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    choose(PRAISE);
    write(TEXT, "What worked well?");
    await send();

    const { report, video } = await sent();
    expect(video).toBeNull();
    expect(report.recording).toBeUndefined();
  });

  it("throws the recording away from the bar, and brings the form back without one", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await startRecording();
    fireEvent.click(
      within(bar()).getByRole("button", { name: "Discard the recording" })
    );

    expect(recording.active.discard).toHaveBeenCalled();
    const dialog = within(screen.getByRole("dialog", { name: PROBLEM }));
    expect(dialog.queryByText("Recording attached")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        dialog.getByRole("button", { name: "Record my screen" })
      )
    );
  });

  it("removes a recording made, and records again in place of one", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    await recordAndStop(recording);
    fireEvent.click(
      screen.getByRole("button", { name: "Remove the recording" })
    );

    expect(revokeObjectURL).toHaveBeenCalledWith("blob:the-recording");
    expect(screen.queryByText("Recording attached")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Record my screen" })
      )
    );

    await recordAndStop(recording);
    revokeObjectURL.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record again" }));
    });
    expect(recorder.startScreenRecording).toHaveBeenCalledTimes(3);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:the-recording");
    expect(bar()).toBeTruthy();
  });

  it("stops the recording when Feedback is opened while recording, and opens the form only once the recording is in", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await startRecording();
    fireEvent.click(screen.getByRole("button", { name: "Open the form" }));

    expect(recording.active.stop).toHaveBeenCalled();
    // Open before the recording is in, the form could be sent without it.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(bar()).toBeTruthy();

    act(() => recording.callbacks().onEnd(made()));
    expect(screen.getByRole("dialog", { name: PROBLEM })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Remove the recording" })
    ).toBeTruthy();
    await send();
    const { report } = await sent();
    expect(report.recording).toMatchObject({ duration_seconds: 48.2 });
  });

  it.each([
    ["refused", new RecordingProblemError("refused")],
    ["failed", new Error("The recorder broke")],
  ] as const)("says why it could not record when it %s, and stays open", async (problem, error) => {
    recorder.startScreenRecording.mockRejectedValue(error);
    renderForm();
    open();
    choose(PROBLEM);
    await startRecording();

    expect(screen.getByRole("dialog", { name: PROBLEM })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(
      RECORDING_PROBLEMS[problem]
    );
  });

  it("says when the browser cannot record the screen, and does not try", async () => {
    recorder.canRecordScreen.mockReturnValue(false);
    renderForm();
    open();
    choose(PROBLEM);
    await startRecording();

    expect(recorder.startScreenRecording).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(
      RECORDING_PROBLEMS.unsupported
    );
  });

  it("says when the microphone could not be used, while recording and after", async () => {
    const recording = recordingWillStart({
      withVoice: false,
      voiceRefused: true,
    });
    renderForm();
    open();
    choose(PROBLEM);
    await startRecording();

    expect(within(bar()).getByText("No voice")).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getByText(`${RECORDING_STARTED} ${NO_MICROPHONE}`)
      ).toBeTruthy()
    );
    fireEvent.click(
      within(bar()).getByRole("button", { name: "Stop recording" })
    );
    act(() =>
      recording
        .callbacks()
        .onEnd(made({ withVoice: false, voiceRefused: true }))
    );
    expect(screen.getByText(/no voice ·/)).toBeTruthy();
    expect(screen.getByText(NO_MICROPHONE)).toBeTruthy();
  });

  it("brings the form back saying so when the recording fails", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    await startRecording();
    act(() => recording.callbacks().onFailure?.());

    expect(screen.getByRole("alert").textContent).toBe(
      RECORDING_PROBLEMS.failed
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Record my screen" })
      )
    );
  });

  it("keeps nothing of a recording that starts once the form has been closed", async () => {
    const active: ActiveRecording = {
      withVoice: true,
      voiceRefused: false,
      stop: vi.fn(),
      discard: vi.fn(),
    };
    let share: (recording: ActiveRecording) => void = () => undefined;
    recorder.startScreenRecording.mockReturnValue(
      new Promise<ActiveRecording>((resolve) => {
        share = resolve;
      })
    );
    renderForm();
    open();
    choose(PROBLEM);
    await startRecording();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => share(active));

    expect(active.discard).toHaveBeenCalled();
    expect(
      screen.queryByRole("region", { name: "Recording your screen" })
    ).toBeNull();
  });

  it("calls off a start still waiting on the browser when the form is closed, and says nothing went wrong", async () => {
    let given: AbortSignal | undefined;
    recorder.startScreenRecording.mockImplementation(
      (
        _withVoice: boolean,
        _callbacks: RecordingCallbacks,
        signal: AbortSignal
      ) =>
        new Promise<ActiveRecording>((_resolve, reject) => {
          given = signal;
          signal.addEventListener("abort", () => reject(signal.reason));
        })
    );
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await startRecording();
    expect(given?.aborted).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    });
    expect(given?.aborted).toBe(true);
    open();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Record my screen" })
        .getAttribute("aria-disabled")
    ).toBeNull();
  });

  it("calls off a start still waiting on the browser when the form goes", async () => {
    let given: AbortSignal | undefined;
    recorder.startScreenRecording.mockImplementation(
      (
        _withVoice: boolean,
        _callbacks: RecordingCallbacks,
        signal: AbortSignal
      ) => {
        given = signal;
        return new Promise<ActiveRecording>(() => undefined);
      }
    );
    const { unmount } = renderForm();
    open();
    choose(PROBLEM);
    await startRecording();

    unmount();
    expect(given?.aborted).toBe(true);
  });

  it("holds Back and Send while the browser is still asking to record", async () => {
    const active: ActiveRecording = {
      withVoice: true,
      voiceRefused: false,
      stop: vi.fn(),
      discard: vi.fn(),
    };
    let share: (recording: ActiveRecording) => void = () => undefined;
    recorder.startScreenRecording.mockReturnValue(
      new Promise<ActiveRecording>((resolve) => {
        share = resolve;
      })
    );
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await startRecording();

    const back = screen.getByRole("button", { name: "Back" });
    expect(back.matches(":disabled")).toBe(true);
    fireEvent.click(back);
    expect(screen.getByRole("dialog", { name: PROBLEM })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Send feedback" })
        .getAttribute("aria-disabled")
    ).toBe("true");
    await send();
    expect(request).not.toHaveBeenCalled();

    await act(async () => share(active));
    expect(bar()).toBeTruthy();
    expect(active.discard).not.toHaveBeenCalled();
  });

  it("locks the form while it is sent, so what is sent is what it shows, and unlocks it if sending fails", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    write(TEXT);
    await recordAndStop(recording);
    const answer = pendingAnswer();
    await send();
    const locked = () => [
      screen.getByRole("button", { name: "Back" }),
      screen.getByRole("button", { name: "Record again" }),
      screen.getByRole("button", { name: "Remove the recording" }),
      screen.getByRole("radio", { name: "No, I'm stuck" }),
      screen.getByRole("checkbox", { name: /^Send these details/ }),
      screen.getByRole("checkbox", { name: "You can contact me about this" }),
      textbox(),
    ];

    expect(locked().every((control) => control.matches(":disabled"))).toBe(
      true
    );
    expect(
      screen.getByRole("button", { name: "Cancel" }).matches(":disabled")
    ).toBe(false);
    await act(async () => answer({ error: "x", status: 500 }));
    expect(locked().some((control) => control.matches(":disabled"))).toBe(
      false
    );
    expect(screen.getByText("Recording attached")).toBeTruthy();
  });

  it("holds a switch of jurisdiction or role while the screen is recorded, and while a report is sent", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    await startRecording();

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "recording",
    });
    expect(
      switchFailedMessage(
        new JurisdictionSwitchError("recording"),
        "Employment Tribunal"
      )
    ).toBe("Stop or discard your screen recording, then switch.");
    fireEvent.click(
      within(bar()).getByRole("button", { name: "Stop recording" })
    );
    act(() => recording.callbacks().onEnd(made()));
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();

    const answer = pendingAnswer();
    await send();
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    await act(async () => answer({ data: ACCEPTED, status: 201 }));
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("keeps recording, and brings the form back with the recording, when the flag goes off meanwhile", async () => {
    const recording = recordingWillStart();
    const { rerender } = renderForm();
    open();
    choose(PROBLEM);
    mockReportsOn = false;
    rerender(form());
    await startRecording();

    expect(bar()).toBeTruthy();
    expect(recording.active.discard).not.toHaveBeenCalled();
    fireEvent.click(
      within(bar()).getByRole("button", { name: "Stop recording" })
    );
    act(() => recording.callbacks().onEnd(made()));
    expect(screen.getByRole("dialog", { name: PROBLEM })).toBeTruthy();
    expect(screen.getByText("Recording attached")).toBeTruthy();
  });

  it("says when Record again is refused, with the recording kept, and forgets it when the recording is removed", async () => {
    const recording = recordingWillStart();
    renderForm();
    open();
    choose(PROBLEM);
    await recordAndStop(recording);
    recorder.startScreenRecording.mockRejectedValue(
      new RecordingProblemError("refused")
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Record again" }));
    });

    expect(screen.getByRole("alert").textContent).toBe(
      RECORDING_PROBLEMS.refused
    );
    expect(screen.getByText("Recording attached")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove the recording" })
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the page's details for a report sent from elsewhere (DIAAT-537)", () => {
  type Details = ReturnType<ReturnType<typeof useFeedback>["pageDetails"]>;

  function TakeDetails({ onTaken }: { onTaken: (details: Details) => void }) {
    const { pageDetails } = useFeedback();
    return (
      <button type="button" onClick={() => onTaken(pageDetails())}>
        Take the details
      </button>
    );
  }

  it("are the page's details now, with the web's version", () => {
    const onTaken = vi.fn();
    render(
      <FeedbackProvider webVersion="a4002ba">
        <TakeDetails onTaken={onTaken} />
      </FeedbackProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Take the details" }));

    expect(onTaken).toHaveBeenCalledWith(
      expect.objectContaining({
        page: "/",
        web_version: "a4002ba",
        online: true,
        failed_calls: [],
      })
    );
  });

  it("have no version outside the provider", () => {
    const onTaken = vi.fn();
    render(<TakeDetails onTaken={onTaken} />);

    fireEvent.click(screen.getByRole("button", { name: "Take the details" }));

    expect(onTaken).toHaveBeenCalledWith(
      expect.objectContaining({ web_version: null })
    );
  });
});
