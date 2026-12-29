import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import {
  FeedbackPanel,
  loadedSummary,
  receivedLabel,
  recordingLabel,
} from "@/components/admin/feedback-panel";
import type { MeResponse } from "@/lib/access/types";
import type { KeptFeedback, KeptFeedbackPage } from "@/lib/admin-feedback-api";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { DT } from "../jurisdiction-helpers";

// DIAAT-461: Admin > Feedback, for feedback.read.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.sysadminOnly;
// DIAAT-564: /admin shows the tabs once the runtime flags have been read and redesign_manage is off.
vi.mock("@/hooks/use-manage-flag", () => ({
  useManageFlag: () => ({ enabled: false, loaded: true }),
}));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(DT),
}));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => <div>Jurisdictions panel</div>,
}));
const openFeedback = vi.fn();
let feedbackEnabled = true;
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: feedbackEnabled,
    openFeedback,
    setAbout: vi.fn(),
  }),
}));
vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const request = vi.mocked(apiClient.request);

const STUCK: KeptFeedback = {
  id: "5f0c2a91-7d3e-4b8a-9c11-2e4f6a8b0c1d",
  received_at: "2026-12-11T09:14:00Z",
  sender: { name: "Judge Example", email: "judge.example@example.test" },
  may_contact: true,
  kind: "problem",
  impact: "stuck",
  description: "The transcript stopped loading.",
  recording: {
    mime_type: "video/webm",
    duration_seconds: 47.6,
    with_voice: true,
  },
  technical: { page: "/recording/jobs/:id" },
};

const IDEA: KeptFeedback = {
  id: "a1b2c3d4-0000-4000-8000-000000000002",
  received_at: "2026-12-10T16:02:00Z",
  sender: { name: null, email: null },
  may_contact: false,
  kind: "idea",
  impact: null,
  description: "",
  recording: {
    mime_type: "video/mp4",
    duration_seconds: 125,
    with_voice: false,
  },
  technical: null,
};

const PRAISE: KeptFeedback = {
  id: "c0ffee00-0000-4000-8000-000000000003",
  received_at: "2026-12-01T12:00:00Z",
  sender: { name: "Another Judge", email: null },
  may_contact: false,
  kind: "praise",
  impact: null,
  description: "Search is quick.",
  recording: null,
  technical: { page: "/somewhere/new" },
};

function keptPage(
  reports: KeptFeedback[],
  over: Partial<KeptFeedbackPage> = {}
): KeptFeedbackPage {
  return {
    reports,
    counts: { all: reports.length, problem: 1, idea: 1, praise: 1 },
    page: 1,
    page_size: 50,
    retention_days: 30,
    ...over,
  };
}

function serve(
  answer: (endpoint: string) => KeptFeedbackPage = () =>
    keptPage([STUCK, IDEA, PRAISE])
) {
  request.mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("/admin/feedback"))
      return { data: answer(endpoint) };
    throw new Error(`Unexpected ${endpoint}`);
  });
}

function feedbackCalls(): string[] {
  return request.mock.calls
    .map(([endpoint]) => String(endpoint))
    .filter((endpoint) => endpoint.startsWith("/admin/feedback"));
}

function many(count: number, from = 0): KeptFeedback[] {
  return Array.from({ length: count }, (_, index) => ({
    ...PRAISE,
    id: `00000000-0000-4000-8000-${String(from + index).padStart(12, "0")}`,
  }));
}

beforeEach(() => {
  persona = ME.sysadminOnly;
  feedbackEnabled = true;
  request.mockReset();
});

describe("Feedback", () => {
  it("lists each report with who sent it, what they sent, where from and its reference", async () => {
    serve();
    render(<FeedbackPanel />);

    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows).toHaveLength(3);

    const stuck = within(rows[0]);
    expect(stuck.getByText("Judge Example")).toBeTruthy();
    expect(stuck.getByText("judge.example@example.test")).toBeTruthy();
    expect(stuck.getByText("Problem")).toBeTruthy();
    expect(stuck.getByText("Stuck")).toBeTruthy();
    expect(stuck.getByText("The transcript stopped loading.")).toBeTruthy();
    expect(stuck.getByText("Hearing")).toBeTruthy();
    expect(stuck.getByText("0:48 with voice")).toBeTruthy();
    expect(stuck.getByText("5f0c2a91")).toBeTruthy();

    const idea = within(rows[1]);
    expect(idea.getByText("Idea")).toBeTruthy();
    expect(idea.getByText("No description")).toBeTruthy();
    expect(idea.getByText("Not sent")).toBeTruthy();
    expect(idea.getByText("2:05")).toBeTruthy();
    expect(idea.getByText("Name not known")).toBeTruthy();

    const praise = within(rows[2]);
    expect(praise.getByText("Praise")).toBeTruthy();
    expect(praise.getByText("/somewhere/new")).toBeTruthy();
    expect(praise.getByText("None")).toBeTruthy();
    expect(praise.queryByRole("button", { name: /Play/ })).toBeNull();

    expect(screen.getByText(/Each report is kept for 30 days\./)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("3 reports.");
    expect(feedbackCalls()).toEqual(["/admin/feedback?page=1&page_size=50"]);
    expect(request).toHaveBeenCalledWith(
      "/admin/feedback?page=1&page_size=50",
      {
        method: "GET",
        cache: "no-store",
      }
    );
  });

  it("shows each kind's count, and asks for one kind from its first page", async () => {
    serve((endpoint) =>
      endpoint.includes("kind=idea")
        ? keptPage([IDEA], {
            counts: { all: 3, problem: 1, idea: 1, praise: 1 },
          })
        : keptPage([STUCK, IDEA, PRAISE])
    );
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    const all = await screen.findByRole("button", { name: "All 3" });
    expect(all.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Problems 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Praise 1" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Ideas 1" }));

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));
    expect(feedbackCalls()).toContain(
      "/admin/feedback?kind=idea&page=1&page_size=50"
    );
    expect(
      screen
        .getByRole("button", { name: "Ideas 1" })
        .getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "All 3" }).getAttribute("aria-pressed")
    ).toBe("false");
  });

  it("pages through older reports, and back to the first page when the kind changes", async () => {
    serve((endpoint) =>
      endpoint.includes("page=2")
        ? keptPage(many(10, 50), {
            page: 2,
            counts: { all: 60, problem: 0, idea: 0, praise: 60 },
          })
        : keptPage(many(50), {
            counts: { all: 60, problem: 0, idea: 0, praise: 60 },
          })
    );
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    expect(await screen.findByText("1 to 50 of 60")).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Newer" })
        .getAttribute("aria-disabled")
    ).toBe("true");

    await user.click(screen.getByRole("button", { name: "Older" }));

    expect(await screen.findByText("51 to 60 of 60")).toBeTruthy();
    const older = screen.getByRole("button", { name: "Older" });
    expect(older.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(older);
    await user.click(older);
    expect(feedbackCalls().filter((call) => call.includes("page=3"))).toEqual(
      []
    );
    expect(feedbackCalls()).toContain("/admin/feedback?page=2&page_size=50");

    await user.click(screen.getByRole("button", { name: "Newer" }));
    expect(await screen.findByText("1 to 50 of 60")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Older" }));
    await screen.findByText("51 to 60 of 60");
    await user.click(screen.getByRole("button", { name: "Praise 60" }));

    await waitFor(() =>
      expect(feedbackCalls().at(-1)).toBe(
        "/admin/feedback?kind=praise&page=1&page_size=50"
      )
    );
  });

  it("holds paging while another kind loads, so it never pages from the kind before", async () => {
    const counts = { all: 60, problem: 0, idea: 60, praise: 0 };
    serve((endpoint) =>
      endpoint.includes("page=2")
        ? keptPage(many(10, 50), { page: 2, counts })
        : keptPage(many(50), { counts })
    );
    const user = userEvent.setup();
    render(<FeedbackPanel />);
    await screen.findByText("1 to 50 of 60");
    await user.click(screen.getByRole("button", { name: "Older" }));
    await screen.findByText("51 to 60 of 60");

    let answerIdeas: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerIdeas = resolve;
        })
    );
    await user.click(screen.getByRole("button", { name: "Ideas 60" }));

    const newer = screen.getByRole("button", { name: "Newer" });
    expect(newer.getAttribute("aria-disabled")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Older" })
        .getAttribute("aria-disabled")
    ).toBe("true");
    await user.click(newer);
    expect(
      feedbackCalls().filter((call) => call.includes("kind=idea"))
    ).toEqual(["/admin/feedback?kind=idea&page=1&page_size=50"]);

    await act(async () => {
      answerIdeas({ data: keptPage(many(50), { counts }) });
    });
    expect(await screen.findByText("1 to 50 of 60")).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Older" })
        .getAttribute("aria-disabled")
    ).toBeNull();
  });

  it("keeps showing the page it has, marked busy, until the next one comes", async () => {
    const counts = { all: 60, problem: 0, idea: 0, praise: 60 };
    serve(() => keptPage(many(50), { counts }));
    const user = userEvent.setup();
    render(<FeedbackPanel />);
    await screen.findByText("1 to 50 of 60");

    let answerOlder: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerOlder = resolve;
        })
    );
    await user.click(screen.getByRole("button", { name: "Older" }));

    const results = screen.getByRole("region", { name: "Feedback reports" });
    expect(results.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("1 to 50 of 60")).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Older" })
        .getAttribute("aria-disabled")
    ).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading feedback");

    await act(async () => {
      answerOlder({ data: keptPage(many(10, 50), { page: 2, counts }) });
    });

    expect(await screen.findByText("51 to 60 of 60")).toBeTruthy();
    expect(results.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("status").textContent).toBe(
      "51 to 60 of 60 reports."
    );
  });

  it("goes back to the last page when reports expire under the one asked for", async () => {
    let expired = false;
    serve((endpoint) => {
      if (endpoint.includes("page=2")) {
        expired = true;
        return keptPage([], {
          page: 2,
          counts: { all: 45, problem: 0, idea: 0, praise: 45 },
        });
      }
      return expired
        ? keptPage(many(45), {
            counts: { all: 45, problem: 0, idea: 0, praise: 45 },
          })
        : keptPage(many(50), {
            counts: { all: 60, problem: 0, idea: 0, praise: 60 },
          });
    });
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    await user.click(await screen.findByRole("button", { name: "Older" }));

    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(46));
    expect(feedbackCalls()).toEqual([
      "/admin/feedback?page=1&page_size=50",
      "/admin/feedback?page=2&page_size=50",
      "/admin/feedback?page=1&page_size=50",
    ]);
    expect(screen.queryByText("There is no feedback to show.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Older" })).toBeNull();
  });

  it("shows no paging when every report fits on one page", async () => {
    serve();
    render(<FeedbackPanel />);

    await screen.findByText("Judge Example");
    expect(screen.queryByRole("button", { name: "Older" })).toBeNull();
  });

  it("shows what was asked for last, whichever answer comes back first", async () => {
    serve();
    const user = userEvent.setup();
    render(<FeedbackPanel />);
    await screen.findByText("Judge Example");

    let answerIdeas: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockImplementation((endpoint: string) =>
      endpoint.includes("kind=idea")
        ? new Promise((resolve) => {
            answerIdeas = resolve;
          })
        : Promise.resolve({ data: keptPage([PRAISE]) })
    );
    await user.click(screen.getByRole("button", { name: "Ideas 1" }));
    await user.click(screen.getByRole("button", { name: "Praise 1" }));
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(2));

    await act(async () => {
      answerIdeas({ data: keptPage([IDEA]) });
    });

    expect(screen.getByText("Search is quick.")).toBeTruthy();
    expect(screen.queryByText("No description")).toBeNull();
  });

  it("says when there is nothing to show", async () => {
    serve(() =>
      keptPage([], { counts: { all: 0, problem: 0, idea: 0, praise: 0 } })
    );
    render(<FeedbackPanel />);

    expect(
      await screen.findByText("There is no feedback to show.")
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("offers a retry when the reports cannot be loaded, then takes focus to them", async () => {
    serve();
    let answerRetry: (value: ApiResponse<unknown>) => void = () => undefined;
    request
      .mockResolvedValueOnce({ error: "Unavailable", status: 503 })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerRetry = resolve;
          })
      );
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    expect(
      await screen.findByText("The feedback could not be loaded.")
    ).toBeTruthy();
    const retry = screen.getByRole("button", { name: "Retry" });
    await user.click(retry);

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(retry);

    await act(async () => {
      answerRetry({ data: keptPage([STUCK, IDEA, PRAISE]) });
    });

    expect(await screen.findByText("Judge Example")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: "Feedback reports" })
    );
  });

  it("says so again when a retry fails too, and keeps focus on Retry", async () => {
    request.mockResolvedValue({ error: "Failed to fetch" });
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("The feedback could not be loaded.Retry");
    const retry = screen.getByRole("button", { name: "Retry" });
    await user.click(retry);

    await waitFor(() =>
      expect(alert.textContent).toBe(
        "The feedback could not be loaded.\u00a0Retry"
      )
    );
    expect(screen.getByRole("alert")).toBe(alert);
    expect(document.activeElement).toBe(retry);
  });

  it("gives the API's words for a refusal, with no retry", async () => {
    request.mockResolvedValue({
      error: "You do not have permission to do that.",
      status: 403,
      code: "permission_denied",
    });
    render(<FeedbackPanel />);

    expect(
      await screen.findByText("You do not have permission to do that.")
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it.each([
    ["no list", { reports: "none" }],
    [
      "a report without its sender",
      {
        reports: [{ ...PRAISE, sender: undefined }],
        counts: { all: 1, problem: 0, idea: 0, praise: 1 },
      },
    ],
  ])("refuses an answer with %s", async (_, answer) => {
    request.mockResolvedValue({ data: answer });
    render(<FeedbackPanel />);

    expect(
      await screen.findByText("The feedback could not be loaded.")
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("shows a kind or an impact it does not know as it came", async () => {
    serve(() =>
      keptPage([
        {
          ...STUCK,
          kind: "complaint",
          impact: "blocked",
        } as unknown as KeptFeedback,
      ])
    );
    render(<FeedbackPanel />);

    expect(await screen.findByText("complaint")).toBeTruthy();
    expect(screen.getByText("blocked")).toBeTruthy();
  });

  it("plays a recording in a dialog, from the API's route", async () => {
    serve();
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    await user.click(
      await screen.findByRole("button", {
        name: /^Play the recording from Judge Example, .+, reference 5f0c2a91$/,
      })
    );

    const dialog = await screen.findByRole("dialog", {
      name: "Screen recording",
    });
    expect(
      within(dialog).getByText(/^0:48 with voice, from Judge Example, /)
    ).toBeTruthy();
    const video = dialog.querySelector("video");
    expect(video?.getAttribute("src")).toBe(
      "/api/admin/feedback/5f0c2a91-7d3e-4b8a-9c11-2e4f6a8b0c1d/recording"
    );
    expect(video?.hasAttribute("controls")).toBe(true);
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("says so when a recording cannot be played, and starts afresh for the next one", async () => {
    serve();
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    await user.click(
      await screen.findByRole("button", {
        name: /^Play the recording from Judge Example, /,
      })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Screen recording",
    });
    fireEvent.error(dialog.querySelector("video") as HTMLVideoElement);

    expect(within(dialog).getByRole("alert").textContent).toBe(
      "The recording could not be played."
    );

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(
      screen.getByRole("button", {
        name: /^Play the recording, .+, reference a1b2c3d4$/,
      })
    );

    const next = await screen.findByRole("dialog", {
      name: "Screen recording",
    });
    expect(next.querySelector("video")?.getAttribute("src")).toBe(
      "/api/admin/feedback/a1b2c3d4-0000-4000-8000-000000000002/recording"
    );
    expect(within(next).queryByRole("alert")).toBeNull();
  });

  it("gives focus back to the Play button when the recording is closed", async () => {
    serve();
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    const play = await screen.findByRole("button", {
      name: /^Play the recording, .+, reference a1b2c3d4$/,
    });
    await user.click(play);
    const dialog = await screen.findByRole("dialog", {
      name: "Screen recording",
    });
    expect(within(dialog).getByText(/^2:05, /).textContent).not.toContain(
      "from"
    );
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(play);
  });

  it("opens the feedback form from Give feedback, when feedback can be sent", async () => {
    serve();
    const user = userEvent.setup();
    render(<FeedbackPanel />);

    const button = await screen.findByRole("button", { name: "Give feedback" });
    await user.click(button);

    expect(openFeedback).toHaveBeenCalledWith(button);
  });

  it("offers no Give feedback while feedback cannot be sent", async () => {
    feedbackEnabled = false;
    serve();
    render(<FeedbackPanel />);

    await screen.findByText("Judge Example");
    expect(screen.queryByRole("button", { name: "Give feedback" })).toBeNull();
  });
});

describe("what a report shows", () => {
  const now = new Date(2026, 11, 11, 15, 0);
  const at = (day: number, hours: number, minutes: number) =>
    new Date(2026, 11, day, hours, minutes).toISOString();

  it("says when it was received, in words for today and yesterday", () => {
    expect(
      receivedLabel(new Date(2026, 11, 11, 14, 59, 30).toISOString(), now)
    ).toBe("Just now");
    expect(receivedLabel(at(11, 10, 14), now)).toBe("Today, 10:14");
    expect(receivedLabel(at(10, 16, 2), now)).toBe("Yesterday, 16:02");
    expect(receivedLabel(at(7, 9, 0), now)).toBe("7 Dec 2026");
    expect(receivedLabel("not a time", now)).toBe("not a time");
  });

  it("gives a time a little ahead of the clock as now, and one further ahead as it is", () => {
    expect(
      receivedLabel(new Date(2026, 11, 11, 15, 0, 30).toISOString(), now)
    ).toBe("Just now");
    expect(receivedLabel(at(11, 15, 40), now)).toBe("Today, 15:40");
  });

  it("says how many reports a load found", () => {
    const counts = { all: 60, problem: 1, idea: 0, praise: 59 };
    expect(loadedSummary(keptPage([STUCK], { counts }), "problem")).toBe(
      "1 report."
    );
    expect(loadedSummary(keptPage([], { counts }), "idea")).toBe(
      "No reports to show."
    );
    expect(
      loadedSummary(keptPage(many(10, 50), { counts, page: 2 }), "all")
    ).toBe("51 to 60 of 60 reports.");
  });

  it("gives a recording's length in minutes and seconds, and whether it has voice", () => {
    expect(
      recordingLabel({
        mime_type: "video/webm",
        duration_seconds: 47.6,
        with_voice: true,
      })
    ).toBe("0:48 with voice");
    expect(
      recordingLabel({
        mime_type: "video/mp4",
        duration_seconds: 125,
        with_voice: false,
      })
    ).toBe("2:05");
  });
});

describe("the Feedback tab", () => {
  it("is there for feedback.read and for nobody else", async () => {
    serve();
    const tabsFor = async (me: MeResponse) => {
      persona = me;
      const { unmount } = render(<AdminPage />);
      const names = (await screen.findAllByRole("tab")).map((t) =>
        t.textContent?.trim()
      );
      unmount();
      return names;
    };

    expect(await tabsFor(ME.sysadminOnly)).toContain("Feedback");
    expect(await tabsFor(ME.sysadminMultiAsSystem)).toContain("Feedback");
    for (const other of [
      ME.jurisdictionAdministrator,
      ME.jurisdictionSuperAdministrator,
      ME.legalTextManager,
      ME.sysadminMultiAsSuper,
    ]) {
      expect(await tabsFor(other)).not.toContain("Feedback");
    }
    expect(feedbackCalls()).toEqual([]);
  });

  it("opens the working Feedback panel", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(await screen.findByRole("tab", { name: "Feedback" }));

    expect(
      await screen.findByText("The transcript stopped loading.")
    ).toBeTruthy();
    expect(feedbackCalls()).toEqual(["/admin/feedback?page=1&page_size=50"]);
  });
});
