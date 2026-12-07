import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import type {
  TranscriptionJob,
  TranscriptSegment,
} from "@/lib/recording/types";
import { announcements, speech, WORDING } from "../announcement-fixtures";
import { oneDayHearing } from "../hearing-fixtures";

// DIAAT-458: a hearing's page shows automated announcements as one row where
// they happened, and lets a section be marked either way while the flag
// transcript_announcements is on.

let announcementsOn = false;
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useTranscriptAnnouncements: () => announcementsOn,
}));

function job(segments: TranscriptSegment[]): TranscriptionJob {
  return {
    id: "job-1",
    caseReference: "DEMO/458/01",
    tribunal: "First-tier Tribunal",
    audioFileName: "hearing.mp3",
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments,
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 5,
      lowConfidenceCount: 0,
      confidenceThreshold: 65,
      hasCorrections: false,
      hasBaseline: false,
    },
  };
}

const judge = () => speech("judge", 90, { text: "Good morning." });
const clerk = () => speech("clerk", 95, { text: "Thank you." });

/** Five announcements in two sections (a long recording's parts), then the hearing. */
const waitingRoom = () =>
  job([
    announcements("part-1", 5, 3, { speaker: "Part 1 · Speaker 4" }),
    announcements("part-2", 50, 2, { speaker: "Part 2 · Speaker 0" }),
    judge(),
    clerk(),
  ]);

function show(shown: TranscriptionJob) {
  render(<HearingDetailView initialHearing={oneDayHearing(shown)} />);
}

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve(body),
});

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  announcementsOn = false;
  fetchMock = vi.fn().mockResolvedValue(ok({}));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The line itself, not a section's "Mark as announcement" button.
const ROW = /^(Automated announcement|Marked as an announcement)/;
const row = () => screen.getByRole("button", { name: ROW });
const openRow = async () => {
  await userEvent.click(row());
  return within(screen.getByRole("list", { name: "Each time it was heard" }));
};
const section = (id: string) => document.getElementById(id) as HTMLElement;

describe("a transcript that starts with waiting-room announcements", () => {
  it("shows them as one row before the hearing and counts only the hearing's segments", () => {
    show(waitingRoom());

    expect(row().textContent).toContain("Automated announcement");
    expect(row().textContent).toContain("5 times");
    expect(screen.getAllByText(WORDING, { exact: false })).toHaveLength(1);
    expect(screen.queryByText(/Part [12] · Speaker/)).toBeNull();
    expect(screen.getByText("2 segments")).toBeDefined();
    expect(screen.getByText("Good morning.")).toBeDefined();
  });

  it("shows every run closed when the page opens", () => {
    show(
      job([
        announcements("first", 5, 4),
        speech("hello", 62),
        announcements("second", 76, 3),
        judge(),
        announcements("single", 104, 1),
        clerk(),
      ])
    );

    const rows = screen.getAllByRole("button", { name: ROW });
    expect(rows.map((row) => row.getAttribute("aria-expanded"))).toEqual([
      "false",
      "false",
      "false",
    ]);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("button", { name: "Hide" })).toBeNull();
  });

  it("offers no combining across an announcement", () => {
    show(
      job([
        speech("before", 0),
        announcements("run", 5, 2),
        speech("after", 40),
        speech("last", 45),
      ])
    );

    const has = (id: string, name: string) =>
      section(id).querySelector(`[aria-label="${name}"]`) !== null;
    expect(has("before", "Combine with section below")).toBe(false);
    expect(has("after", "Combine with section above")).toBe(false);
    expect(has("after", "Combine with section below")).toBe(true);
    expect(has("last", "Combine with section above")).toBe(true);
  });

  it("offers nothing to mark while the flag is off", async () => {
    show(waitingRoom());

    const list = await openRow();

    expect(list.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /Mark as/ })).toBeNull();
  });
});

describe("with transcript_announcements on", () => {
  beforeEach(() => {
    announcementsOn = true;
  });

  it("marks one time an announcement was heard as speech, and moves to the section it becomes", async () => {
    const marked = speech("was-heard-second", 20, {
      kind: "speech",
      speaker: "Part 1 · Speaker 4",
      text: WORDING,
    });
    fetchMock.mockResolvedValue(
      ok({
        job: job([
          announcements("part-1", 5, 1),
          marked,
          announcements("new-id", 35, 1),
          announcements("part-2", 50, 2),
          judge(),
          clerk(),
        ]),
      })
    );
    show(waitingRoom());

    const list = await openRow();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 0:20",
      })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/job-1/segments/part-1/kind");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ kind: "speech", phraseIndex: 1 });

    const speechSection = await waitFor(() => {
      const found = section("was-heard-second");
      expect(found).not.toBeNull();
      return found;
    });
    expect(speechSection.textContent).toContain("Marked as speech");
    expect(speechSection.contains(document.activeElement)).toBe(true);
    expect(screen.getByRole("status").textContent).toBe(
      "Marked as speech: the announcement at 0:20."
    );
    expect(
      screen
        .getAllByRole("button", { name: /Automated announcement/ })
        .map((button) => button.textContent?.includes("times"))
    ).toEqual([false, true]);
    expect(screen.getByText("3 segments")).toBeDefined();
  });

  it("marks a whole run as speech, one section after another, and moves to the first", async () => {
    const first = speech("part-1", 5, { kind: "speech", text: WORDING });
    const second = speech("part-2", 50, { kind: "speech", text: WORDING });
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([first, announcements("part-2", 50, 2), judge(), clerk()]),
        })
      )
      .mockResolvedValueOnce(
        ok({ job: job([first, second, judge(), clerk()]) })
      );
    show(waitingRoom());

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/jobs/job-1/segments/part-1/kind",
      "/api/jobs/job-1/segments/part-2/kind",
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.method).toBe("PATCH");
      expect(JSON.parse(init.body)).toEqual({ kind: "speech" });
    }
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: ROW })).toBeNull()
    );
    expect(section("part-1").textContent).toContain("Marked as speech");
    expect(section("part-2").textContent).toContain("Marked as speech");
    expect(section("part-1").contains(document.activeElement)).toBe(true);
    expect(screen.getByRole("status").textContent).toBe(
      "Marked as speech: the announcements from 0:05."
    );
    expect(screen.getByText("4 segments")).toBeDefined();
  });

  it("marks a section as an announcement from its own button, and moves to the row it joins", async () => {
    fetchMock.mockResolvedValue(
      ok({
        job: job([
          announcements("part-1", 5, 3),
          announcements("part-2", 50, 2),
          announcements("judge", 90, 1, {
            text: "Good morning.",
            repeats: [
              {
                text: "Good morning.",
                startTime: 90,
                endTime: 94,
                known: false,
              },
            ],
          }),
          clerk(),
        ]),
      })
    );
    show(waitingRoom());

    await userEvent.click(
      within(section("judge")).getByRole("button", {
        name: "Mark as announcement",
      })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/job-1/segments/judge/kind");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ kind: "announcement" });

    await waitFor(() => expect(row().textContent).toContain("6 times"));
    expect(row().textContent).toContain("1 marked by hand");
    expect(document.activeElement).toBe(row());
    expect(screen.getByRole("status").textContent).toBe(
      "Marked as an announcement: the section at 1:30."
    );
    expect(screen.getByText("1 segments")).toBeDefined();
  });

  it("moves to a passage marked by hand when it is marked as speech again, though it carries no mark", async () => {
    const byHand = announcements("judge", 90, 1, {
      text: "Good morning.",
      repeats: [
        { text: "Good morning.", startTime: 90, endTime: 94, known: false },
      ],
    });
    fetchMock.mockResolvedValue(ok({ job: waitingRoom() }));
    show(
      job([
        announcements("part-1", 5, 3),
        announcements("part-2", 50, 2),
        byHand,
        clerk(),
      ])
    );

    const list = await openRow();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 1:30",
      })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/jobs/job-1/segments/judge/kind"
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      kind: "speech",
    });
    await waitFor(() =>
      expect(section("judge").contains(document.activeElement)).toBe(true)
    );
    expect(section("judge").textContent).not.toContain("Marked as speech");
  });

  it("lets a section marked as speech be marked as an announcement again", async () => {
    const marked = speech("marked", 20, { kind: "speech", text: WORDING });
    fetchMock.mockResolvedValue(
      ok({ job: job([announcements("marked", 20, 1), judge()]) })
    );
    show(job([marked, judge()]));

    expect(section("marked").textContent).toContain("Marked as speech");
    expect(
      within(section("marked")).getAllByRole("button", {
        name: "Mark as announcement",
      })
    ).toHaveLength(1);
    await userEvent.click(
      within(section("marked")).getByRole("button", {
        name: "Mark as announcement",
      })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][0]).toBe(
      "/api/jobs/job-1/segments/marked/kind"
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      kind: "announcement",
    });
    await waitFor(() => expect(row()).toBeDefined());
  });

  it("says so and keeps the row when marking fails", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      json: () => Promise.resolve({}),
    });
    show(waitingRoom());

    const list = await openRow();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 0:20",
      })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That change could not be saved. Try again."
    );
    expect(list.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("says that part was saved when marking a whole run fails part-way, and moves to what is left", async () => {
    const first = speech("part-1", 5, { kind: "speech", text: WORDING });
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([first, announcements("part-2", 50, 2), judge(), clerk()]),
        })
      )
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: () => Promise.resolve({}),
      });
    show(waitingRoom());

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Only some of the announcements were marked as speech: the rest could not be saved. Try again."
    );
    expect(section("part-1").textContent).toContain("Marked as speech");
    expect(row().textContent).toContain("2 times");
    await waitFor(() => expect(document.activeElement).toBe(row()));
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("says both that part was saved and that the section has gone, when that is why it stopped", async () => {
    const first = speech("part-1", 5, { kind: "speech", text: WORDING });
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([first, announcements("part-2", 50, 2), judge(), clerk()]),
        })
      )
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: () => Promise.resolve({}),
      });
    show(waitingRoom());

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Only some of the announcements were marked as speech. This section has changed since the transcript was loaded: it may have been combined with another, for example in another tab. Reload the page to see the latest transcript."
      )
    );
    expect(section("part-1").textContent).toContain("Marked as speech");
    await waitFor(() => expect(document.activeElement).toBe(row()));
  });

  it("says only that the section has gone when none of the run was saved", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({}),
    });
    show(waitingRoom());

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "This section has changed since the transcript was loaded: it may have been combined with another, for example in another tab. Reload the page to see the latest transcript."
    );
  });

  it("leaves focus where the person has moved it while a mark was being saved", async () => {
    let finish: (response: unknown) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show(waitingRoom());
    const list = await openRow();

    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 0:20",
      })
    );
    const elsewhere = within(section("clerk")).getByRole("button", {
      name: "Edit section",
    });
    elsewhere.focus();
    finish(
      ok({
        job: job([
          announcements("part-1", 5, 1),
          speech("was-heard-second", 20, { kind: "speech", text: WORDING }),
          announcements("new-id", 35, 1),
          announcements("part-2", 50, 2),
          judge(),
          clerk(),
        ]),
      })
    );

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Marked as speech: the announcement at 0:20."
      )
    );
    expect(section("was-heard-second")).not.toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it("moves to the section the mark made, not to another marked as speech at the same time", async () => {
    const older = () => speech("older", 20, { kind: "speech", text: WORDING });
    fetchMock.mockResolvedValue(
      ok({
        job: job([
          older(),
          announcements("part-1", 5, 1),
          speech("made-by-the-mark", 20, { kind: "speech", text: WORDING }),
          announcements("new-id", 35, 1),
          judge(),
        ]),
      })
    );
    show(job([older(), announcements("part-1", 5, 3), judge()]));

    const list = await openRow();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 0:20",
      })
    );

    await waitFor(() =>
      expect(
        section("made-by-the-mark")?.contains(document.activeElement)
      ).toBe(true)
    );
  });

  it("offers no other mark while a whole run is being marked", async () => {
    const first = speech("part-1", 5, { kind: "speech", text: WORDING });
    const second = speech("part-2", 50, { kind: "speech", text: WORDING });
    let finish: (response: unknown) => void = () => undefined;
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([first, announcements("part-2", 50, 2), judge(), clerk()]),
        })
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
    show(waitingRoom());

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );
    // The first section is speech, and a new row holds the rest of the run.
    await waitFor(() => expect(row().textContent).toContain("2 times"));
    const list = await openRow();

    const marks = () =>
      [
        ...list.getAllByRole("button", { name: /^Mark as speech/ }),
        screen.getByRole("button", { name: "Mark all 2 as speech" }),
        ...screen.getAllByRole("button", { name: "Mark as announcement" }),
      ] as HTMLButtonElement[];
    expect(marks()).toHaveLength(6);
    expect(marks().every((button) => button.disabled)).toBe(true);

    finish(ok({ job: job([first, second, judge(), clerk()]) }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: ROW })).toBeNull()
    );
    const after = screen.getAllByRole("button", {
      name: "Mark as announcement",
    }) as HTMLButtonElement[];
    expect(after).toHaveLength(4);
    expect(after.some((button) => button.disabled)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("clears the status when a mark starts, so that the same words are read out again", async () => {
    const folded = () => job([announcements("run", 5, 1), judge()]);
    let finish: (response: unknown) => void = () => undefined;
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([
            speech("run", 5, { kind: "speech", text: WORDING }),
            judge(),
          ]),
        })
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
    show(folded());
    const status = () => screen.getByRole("status").textContent;

    const list = await openRow();
    await userEvent.click(
      list.getByRole("button", { name: /^Mark as speech/ })
    );
    await waitFor(() =>
      expect(status()).toBe("Marked as speech: the announcement at 0:05.")
    );

    await userEvent.click(
      within(section("run")).getByRole("button", {
        name: "Mark as announcement",
      })
    );

    expect(status()).toBe("");
    finish(ok({ job: folded() }));
    await waitFor(() =>
      expect(status()).toBe("Marked as an announcement: the section at 0:05.")
    );
  });

  it("gives focus back to a section's own button when marking it fails", async () => {
    let finish: (response: unknown) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show(job([judge(), clerk()]));
    const megaphone = within(section("judge")).getByRole("button", {
      name: "Mark as announcement",
    });

    await userEvent.click(megaphone);
    // A browser takes focus off a control as it is disabled. jsdom does not,
    // and will not blur a disabled control either: go by way of another one.
    const elsewhere = within(section("clerk")).getByRole("button", {
      name: "Edit section",
    });
    elsewhere.focus();
    elsewhere.blur();
    expect(document.activeElement).toBe(document.body);
    finish({ ok: false, status: 500, json: () => Promise.resolve({}) });

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That change could not be saved. Try again."
    );
    await waitFor(() => expect(document.activeElement).toBe(megaphone));
  });
});

describe("the modification history", () => {
  it("scrolls to the run's row for a section folded into it", async () => {
    const scrolledTo: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolledTo.push(this.id);
    };
    try {
      show(
        job([
          announcements("first", 5, 2),
          announcements("second", 50, 1, {
            correctionHistory: [
              {
                timestamp: "2026-11-10T09:30:00Z",
                kind: "segment",
                previousText: "Wading for the host.",
                newText: WORDING,
              },
            ],
          }),
          judge(),
        ])
      );

      await userEvent.click(
        screen.getByRole("button", { name: /Modification history/ })
      );
      await userEvent.click(screen.getByRole("button", { name: "Segment 2" }));

      expect(scrolledTo).toEqual(["first"]);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });
});

describe("a section marked as speech, with the flag off", () => {
  it("says it was marked and offers no way back", () => {
    show(
      job([speech("marked", 20, { kind: "speech", text: WORDING }), judge()])
    );

    expect(section("marked").textContent).toContain("Marked as speech");
    expect(screen.queryByRole("button", { name: /Mark as/ })).toBeNull();
  });
});
