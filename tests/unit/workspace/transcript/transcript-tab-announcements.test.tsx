import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import type {
  TranscriptionJob,
  TranscriptSegment,
} from "@/lib/recording/types";
import {
  announcements,
  speech,
  WORDING,
} from "../../../recording/unit/announcement-fixtures";
import { oneDayHearing } from "../../../recording/unit/hearing-fixtures";
import {
  choosePassageItem,
  passageItemDisabled,
  passageMenuItems,
} from "./passage-menu";
import { TranscriptTabInWorkspace as HearingDetailView } from "./render-tab";

// The page's status region: the search strip has one of its own.
const pageStatus = () => {
  const strip = screen.getByRole("search", {
    name: "Search the transcript",
  }).parentElement;
  return screen
    .getAllByRole("status")
    .find((region) => !strip?.contains(region)) as HTMLElement;
};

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

const OUT_OF_DATE =
  "This page is out of date, so that change cannot be made. Reload the page to see the latest transcript.";

// The line itself, not a section's "Mark as announcement" button.
const ROW =
  /^(Show|Hide) each time: (Automated announcement|Marked as an announcement)/;
const row = () => screen.getByRole("button", { name: ROW });
// What the run's line says: in the workspace it is beside the button, not in it.
const rowText = () =>
  (row().closest("[data-announcement-row]") as HTMLElement).textContent;
const openRow = async () => {
  await userEvent.click(row());
  return within(screen.getByRole("list", { name: "Each time it was heard" }));
};
const section = (id: string) => document.getElementById(id) as HTMLElement;

describe("a transcript that starts with waiting-room announcements", () => {
  it("shows them as one row before the hearing and counts only the hearing's segments", () => {
    show(waitingRoom());

    expect(rowText()).toContain("Automated announcement");
    expect(rowText()).toContain("5 times");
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
    expect(
      screen.queryByRole("button", { name: /^Hide each time/ })
    ).toBeNull();
  });

  it("offers no combining across an announcement", async () => {
    show(
      job([
        speech("before", 0),
        announcements("run", 5, 2),
        speech("after", 40),
        speech("last", 45),
      ])
    );

    const user = userEvent.setup();
    const has = async (id: string, name: string) =>
      (await passageMenuItems(user, section(id))).includes(name);
    expect(await has("before", "Combine with section below")).toBe(false);
    expect(await has("after", "Combine with section above")).toBe(false);
    expect(await has("after", "Combine with section below")).toBe(true);
    expect(await has("last", "Combine with section above")).toBe(true);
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
    expect(pageStatus().textContent).toBe(
      "Marked as speech: the announcement at 0:20."
    );
    expect(
      screen
        .getAllByRole("button", { name: ROW })
        .map((button) =>
          button
            .closest("[data-announcement-row]")
            ?.textContent?.includes("times")
        )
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
    expect(pageStatus().textContent).toBe(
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

    await choosePassageItem(
      userEvent.setup(),
      section("judge"),
      "Mark as announcement"
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/job-1/segments/judge/kind");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ kind: "announcement" });

    await waitFor(() => expect(rowText()).toContain("6 times"));
    expect(rowText()).toContain("1 marked by hand");
    expect(document.activeElement).toBe(row());
    expect(pageStatus().textContent).toBe(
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
    // The words beside the badge, not a menu item: the live row's own control.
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
      status: 500,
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
    expect(pageStatus().textContent).toBe("");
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
    expect(rowText()).toContain("2 times");
    await waitFor(() => expect(document.activeElement).toBe(row()));
    expect(pageStatus().textContent).toBe("");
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
    // Not a control that saves: those wait while a mark is saved.
    const elsewhere = screen.getByRole("searchbox");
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
      expect(pageStatus().textContent).toBe(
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
    await waitFor(() => expect(rowText()).toContain("2 times"));
    const list = await openRow();

    const user = userEvent.setup();
    const marks = () =>
      [
        ...list.getAllByRole("button", { name: /^Mark as speech/ }),
        screen.getByRole("button", { name: "Mark all 2 as speech" }),
        ...screen.getAllByRole("button", { name: "Mark as announcement" }),
      ] as HTMLButtonElement[];
    // In the row: two times heard, Mark all, and the words of the first section (speech).
    expect(marks()).toHaveLength(4);
    expect(marks().every((button) => button.disabled)).toBe(true);
    // The sections that are not speech offer it in their menu: held too.
    expect(
      await passageItemDisabled(user, section("judge"), "Mark as announcement")
    ).toBe(true);
    expect(
      await passageItemDisabled(user, section("clerk"), "Mark as announcement")
    ).toBe(true);

    finish(ok({ job: job([first, second, judge(), clerk()]) }));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: ROW })).toBeNull()
    );
    const after = screen.getAllByRole("button", {
      name: "Mark as announcement",
    }) as HTMLButtonElement[];
    expect(after).toHaveLength(2);
    expect(after.some((button) => button.disabled)).toBe(false);
    expect(
      await passageItemDisabled(user, section("judge"), "Mark as announcement")
    ).toBe(false);
    expect(
      await passageItemDisabled(user, section("clerk"), "Mark as announcement")
    ).toBe(false);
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
    const status = () => pageStatus().textContent;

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
    const menu = within(section("judge")).getByRole("button", {
      name: /^More for passage at /,
    });

    await choosePassageItem(
      userEvent.setup(),
      section("judge"),
      "Mark as announcement"
    );
    // A browser takes focus off a control as it is disabled. jsdom does not,
    // and will not blur a disabled control either: go by way of another one,
    // which cannot be one that saves, as those wait while a mark is saved.
    const elsewhere = screen.getByRole("searchbox");
    elsewhere.focus();
    elsewhere.blur();
    expect(document.activeElement).toBe(document.body);
    finish({ ok: false, status: 500, json: () => Promise.resolve({}) });

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That change could not be saved. Try again."
    );
    await waitFor(() => expect(document.activeElement).toBe(menu));
  });

  it.each([
    [403, "announcements were switched off"],
    [404, "the day has gone"],
    [422, "the section is no longer an announcement"],
  ])("says the page is out of date when a mark is refused with %d (%s)", async (status) => {
    fetchMock.mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.resolve({}),
    });
    show(waitingRoom());

    const list = await openRow();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 0:20",
      })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(OUT_OF_DATE);
  });

  it.each([
    [404, "the day has gone"],
    [422, "a section is no longer what the page shows"],
  ])("says the page is out of date when a combine is refused with %d (%s)", async (status) => {
    fetchMock.mockResolvedValue({
      ok: false,
      status,
      json: () => Promise.resolve({}),
    });
    show(job([judge(), clerk()]));

    await choosePassageItem(
      userEvent.setup(),
      section("judge"),
      "Combine with section below"
    );

    expect((await screen.findByRole("alert")).textContent).toBe(OUT_OF_DATE);
  });

  it("says the page is out of date when a correction is refused with 404, as the day has gone", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 404,
      json: () => Promise.resolve({}),
    });
    show(job([judge(), clerk()]));

    await choosePassageItem(
      userEvent.setup(),
      section("judge"),
      "Edit section"
    );
    await userEvent.type(within(section("judge")).getByRole("textbox"), "!");
    await userEvent.click(
      within(section("judge")).getByRole("button", { name: "Save" })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(OUT_OF_DATE);
  });

  it("still says to try again when a correction is refused with 422, as a text too long is", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 422,
      json: () => Promise.resolve({}),
    });
    show(job([judge(), clerk()]));

    await choosePassageItem(
      userEvent.setup(),
      section("judge"),
      "Edit section"
    );
    await userEvent.type(within(section("judge")).getByRole("textbox"), "!");
    await userEvent.click(
      within(section("judge")).getByRole("button", { name: "Save" })
    );

    expect((await screen.findByRole("alert")).textContent).toBe(
      "That change could not be saved. Try again."
    );
  });

  it("says that part was saved and the page is out of date when a whole run is refused part-way", async () => {
    const first = speech("part-1", 5, { kind: "speech", text: WORDING });
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([first, announcements("part-2", 50, 2), judge(), clerk()]),
        })
      )
      .mockResolvedValueOnce({
        ok: false,
        status: 422,
        json: () => Promise.resolve({}),
      });
    show(waitingRoom());

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        `Only some of the announcements were marked as speech. ${OUT_OF_DATE}`
      )
    );
  });

  it("holds every other change on the page while a mark is being saved", async () => {
    let finish: (response: unknown) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show(job([judge(), clerk()]));
    const user = userEvent.setup();
    const rename = () =>
      within(section("clerk")).getByRole("button", {
        name: "Rename speaker Speaker 1",
      }) as HTMLButtonElement;
    const inClerk = (name: string) =>
      passageItemDisabled(user, section("clerk"), name);
    const held = ["Edit section", "Mark as announcement"];

    await choosePassageItem(
      userEvent.setup(),
      section("judge"),
      "Mark as announcement"
    );

    expect(rename().disabled).toBe(true);
    expect([await inClerk(held[0]), await inClerk(held[1])]).toEqual([
      true,
      true,
    ]);
    expect(await inClerk("Combine with section above")).toBe(true);
    finish(ok({ job: job([announcements("judge", 90, 1), clerk()]) }));

    await waitFor(() => expect(rename().disabled).toBe(false));
    expect(await inClerk("Edit section")).toBe(false);
    expect(await inClerk("Mark as announcement")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("starts no mark on a section while it is being combined, and holds the rest of the page", async () => {
    let finish: (response: unknown) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    show(job([speech("first", 0), judge(), clerk()]));
    const user = userEvent.setup();
    const item = (id: string, name: string) =>
      passageItemDisabled(user, section(id), name);

    await choosePassageItem(
      user,
      section("judge"),
      "Combine with section below"
    );

    expect(await item("judge", "Mark as announcement")).toBe(true);
    expect(await item("clerk", "Mark as announcement")).toBe(true);
    expect(await item("first", "Edit section")).toBe(true);
    finish(ok({ job: job([speech("first", 0), speech("combined", 90)]) }));

    await waitFor(async () =>
      expect(await item("combined", "Mark as announcement")).toBe(false)
    );
    expect(await item("first", "Edit section")).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("starts no mark or combine while any other change is being saved, and holds nothing else", async () => {
    let finish: (response: unknown) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const shown = () =>
      job([speech("first", 0), announcements("run", 5, 2), judge(), clerk()]);
    show(shown());
    const user = userEvent.setup();
    const button = (id: string, name: string) =>
      within(section(id)).getByRole("button", { name }) as HTMLButtonElement;
    const item = (id: string, name: string) =>
      passageItemDisabled(user, section(id), name);
    const list = await openRow();
    const marksInRow = () =>
      [
        screen.getByRole("button", { name: "Mark all 2 as speech" }),
        list.getByRole("button", {
          name: "Mark as speech: the announcement at 0:05",
        }),
      ].map((mark) => (mark as HTMLButtonElement).disabled);

    await choosePassageItem(user, section("first"), "Edit section");
    await userEvent.type(within(section("first")).getByRole("textbox"), "!");
    await userEvent.click(button("first", "Save"));

    expect(marksInRow()).toEqual([true, true]);
    expect(await item("judge", "Mark as announcement")).toBe(true);
    expect(await item("judge", "Combine with section below")).toBe(true);
    expect(await item("judge", "Edit section")).toBe(false);
    finish(ok({ job: shown() }));

    await waitFor(async () =>
      expect(await item("judge", "Mark as announcement")).toBe(false)
    );
    expect(await item("judge", "Combine with section below")).toBe(false);
    expect(marksInRow()).toEqual([false, false]);
  });

  it("says a whole run was marked from the earliest of its sections, which need not be its first", async () => {
    const asSpeech = (id: string, startTime: number) =>
      speech(id, startTime, { kind: "speech", text: WORDING });
    fetchMock
      .mockResolvedValueOnce(
        ok({
          job: job([
            asSpeech("later", 30),
            announcements("earlier", 20, 1),
            judge(),
          ]),
        })
      )
      .mockResolvedValueOnce(
        ok({
          job: job([asSpeech("later", 30), asSpeech("earlier", 20), judge()]),
        })
      );
    show(
      job([
        announcements("later", 30, 1),
        announcements("earlier", 20, 1),
        judge(),
      ])
    );

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 2 as speech" })
    );

    await waitFor(() =>
      expect(pageStatus().textContent).toBe(
        "Marked as speech: the announcements from 0:20."
      )
    );
  });

  it("stops a jurisdiction switch while a whole run is being marked", async () => {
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
    await waitFor(() => expect(rowText()).toContain("2 times"));

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finish(ok({ job: job([first, second, judge(), clerk()]) }));
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("stops a jurisdiction switch until a whole run is marked, even once the page has gone", async () => {
    const first = speech("part-1", 5, { kind: "speech", text: WORDING });
    const second = speech("part-2", 50, { kind: "speech", text: WORDING });
    const finish: ((response: unknown) => void)[] = [];
    fetchMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish.push(resolve);
        })
    );
    const { unmount } = render(
      <HearingDetailView initialHearing={oneDayHearing(waitingRoom())} />
    );

    await openRow();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 5 as speech" })
    );
    await waitFor(() => expect(finish).toHaveLength(1));
    unmount();

    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finish[0](
      ok({
        job: job([first, announcements("part-2", 50, 2), judge(), clerk()]),
      })
    );
    await waitFor(() => expect(finish).toHaveLength(2));
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });
    finish[1](ok({ job: job([first, second, judge(), clerk()]) }));
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("shows a run as playing from the earliest of its sections, which need not be its first", () => {
    show(
      job([
        announcements("later", 30, 1),
        announcements("earlier", 20, 1),
        judge(),
      ])
    );
    const audio = document.querySelector("audio") as HTMLAudioElement;

    audio.currentTime = 22;
    fireEvent(audio, new Event("timeupdate"));
    fireEvent(audio, new Event("play"));

    expect(section("later").className).toContain("border-l-primary");
    expect(within(section("later")).getByText("0:20")).toBeDefined();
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
