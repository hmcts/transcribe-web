import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// DIAAT-236: the review panel sidebar must stay in view (position: sticky)
// while scrolling a long transcript, rather than being anchored in normal
// document flow where it scrolls out of view once the transcript column
// (which can run to ~15,000 words) grows taller than the sidebar.

function makeJob(overrides: Partial<TranscriptionJob> = {}): TranscriptionJob {
  return {
    id: "job-1",
    caseReference: "PA/00001/2025",
    tribunal: "First-tier Tribunal",
    audioFileName: "hearing.mp3",
    uploadedAt: new Date().toISOString(),
    status: "COMPLETED",
    segments: [
      {
        id: "s1",
        speaker: "Judge",
        speakerColor: "#000000",
        text: "Good morning.",
        startTime: 0,
        duration: 5,
        confidence: 0.98,
      },
    ],
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 1000,
      lowConfidenceCount: 1,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
    lowConfidenceSegments: [
      {
        speaker: "Judge",
        speakerColor: "#000000",
        confidence: 0.7,
        startTime: 0,
      },
    ],
    ...overrides,
  };
}

describe("HearingDetailView review panel sidebar", () => {
  it("renders the sidebar with sticky positioning so it stays in view while scrolling", () => {
    const job = makeJob();
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    const heading = screen.getByRole("heading", { name: /needs review/i });
    // The sidebar is the nearest <aside> ancestor of the panel.
    const sidebar = heading.closest("aside");
    expect(sidebar).not.toBeNull();
    expect(sidebar?.className.split(/\s+/)).toContain("sticky");
    // A top offset is required to clear the sticky player and search strip
    // above it — without one, the sidebar would stick flush to the viewport
    // top and render underneath/behind them.
    expect(sidebar?.className).toMatch(/\btop-\[calc\(var\(--sticky-height,/);
    // Bounded height + internal scroll, so a sidebar taller than the
    // viewport (e.g. many low-confidence segments) never spills past the
    // bottom of the screen once stuck.
    expect(sidebar?.className).toMatch(/overflow-y-auto/);
  });

  it("keeps the sidebar below the sticky strip as the strip's height changes", () => {
    const reports: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(report: () => void) {
          reports.push(report);
        }
        observe = () => undefined;
        disconnect = () => undefined;
      }
    );
    try {
      render(<HearingDetailView initialHearing={oneDayHearing(makeJob())} />);
      const sidebar = screen
        .getByRole("heading", { name: /needs review/i })
        .closest("aside");
      const strip = screen
        .getByRole("search", { name: "Transcript" })
        .closest<HTMLElement>(".sticky");

      for (const height of [120, 184]) {
        Object.defineProperty(strip, "offsetHeight", {
          configurable: true,
          value: height,
        });
        for (const report of reports) report();
        expect(sidebar?.style.getPropertyValue("--sticky-height")).toBe(
          `${height}px`
        );
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lets the player and search strip scroll with the page when they would take more than half the window", () => {
    const reports: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(report: () => void) {
          reports.push(report);
        }
        observe = () => undefined;
        disconnect = () => undefined;
      }
    );
    const windowHeight = window.innerHeight;
    const page = document.documentElement;
    try {
      const { unmount } = render(
        <HearingDetailView initialHearing={oneDayHearing(makeJob())} />
      );
      const sidebar = screen
        .getByRole("heading", { name: /needs review/i })
        .closest("aside");
      const strip = screen
        .getByRole("search", { name: "Transcript" })
        .closest<HTMLElement>(".sticky");
      expect(
        screen
          .getByRole("button", { name: "Skip back 10 seconds" })
          .closest(".sticky")
      ).toBe(strip);
      Object.defineProperty(strip, "offsetHeight", {
        configurable: true,
        value: 200,
      });
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: 600,
      });
      for (const report of reports) report();
      expect(strip?.style.position).toBe("");
      expect(page.style.scrollPaddingTop).toBe(
        "calc(200px + var(--pinned-top))"
      );

      // Zoomed in, the window holds fewer CSS pixels.
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: 300,
      });
      window.dispatchEvent(new Event("resize"));
      expect(strip?.style.position).toBe("static");
      expect(sidebar?.style.getPropertyValue("--sticky-height")).toBe("0px");
      expect(page.style.scrollPaddingTop).toBe("calc(0px + var(--pinned-top))");

      unmount();
      expect(page.style.scrollPaddingTop).toBe("");
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: windowHeight,
      });
      vi.unstubAllGlobals();
    }
  });

  it("gives a sidebar that appears later the strip's height measured before it", async () => {
    const user = userEvent.setup();
    const reports: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(report: () => void) {
          reports.push(report);
        }
        observe = () => undefined;
        disconnect = () => undefined;
      }
    );
    try {
      render(
        <HearingDetailView
          initialHearing={hearingOf([
            makeJob({
              id: "job-1",
              accuracy: undefined,
              lowConfidenceSegments: undefined,
            }),
            makeJob({ id: "job-2" }),
          ])}
        />
      );
      expect(
        screen.queryByRole("heading", { name: /needs review/i })
      ).toBeNull();
      const strip = screen
        .getByRole("search", { name: "Transcript" })
        .closest<HTMLElement>(".sticky");
      Object.defineProperty(strip, "offsetHeight", {
        configurable: true,
        value: 150,
      });
      for (const report of reports) report();

      const day2 = document.getElementById("day-job-2-heading")
        ?.parentElement as HTMLElement;
      await user.click(
        within(day2).getByRole("button", { name: "Listen to this day" })
      );

      const sidebar = screen
        .getByRole("heading", { name: /needs review/i })
        .closest("aside");
      expect(sidebar?.style.getPropertyValue("--sticky-height")).toBe("150px");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("plays at the speed chosen", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <HearingDetailView initialHearing={oneDayHearing(makeJob())} />
    );

    await user.selectOptions(
      screen.getByRole("combobox", { name: "Playback speed" }),
      "1.5"
    );

    expect(
      (container.querySelector("audio") as HTMLAudioElement).playbackRate
    ).toBe(1.5);
  });

  it("omits the sidebar entirely when there is no accuracy data", () => {
    const job = makeJob({
      accuracy: undefined,
      lowConfidenceSegments: undefined,
    });
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    expect(screen.queryByText(/needs review/i)).toBeNull();
  });
});

// DIAAT-249: reframe the highlight as "review", not "error" — a muted caption
// near the Transcript heading, shown only when the transcript actually renders
// at least one low-confidence highlight, so clean transcripts (and ones where
// every highlight was cleared) don't show a caption about highlights that
// aren't there.
describe("HearingDetailView highlight caption", () => {
  // A segment that renders word-by-word with a sub-threshold word, so a
  // low-confidence highlight actually exists (the caption's precondition).
  const HIGHLIGHTED_SEGMENT = {
    id: "s1",
    speaker: "Judge",
    speakerColor: "#000000",
    text: "Good morning.",
    startTime: 0,
    duration: 5,
    confidence: 0.98,
    words: [
      { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
      { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.5 },
    ],
  };

  it("shows the review caption when a low-confidence word is highlighted", () => {
    const job = makeJob({ segments: [HIGHLIGHTED_SEGMENT] });
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    expect(
      screen.getByText(/lower recognition confidence — review and confirm/i)
    ).toBeDefined();
  });

  it("omits the caption when there is no accuracy data", () => {
    const job = makeJob({
      segments: [HIGHLIGHTED_SEGMENT],
      accuracy: undefined,
      lowConfidenceSegments: undefined,
    });
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    expect(screen.queryByText(/lower recognition confidence/i)).toBeNull();
  });

  it("omits the caption when accuracy exists but nothing is highlighted", () => {
    // All words above the threshold — accuracy data present, but there are no
    // low-confidence highlights to review, so the caption must not appear.
    const job = makeJob({
      segments: [
        {
          ...HIGHLIGHTED_SEGMENT,
          words: [
            { text: "good", startTime: 0, endTime: 0.5, confidence: 0.97 },
            { text: "morning", startTime: 0.5, endTime: 1.0, confidence: 0.95 },
          ],
        },
      ],
    });
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    expect(screen.queryByText(/lower recognition confidence/i)).toBeNull();
  });
});

// DIAAT-246: the sync-highlight preference is owned here, defaults on, and is
// persisted to localStorage so it survives reloads.
describe("HearingDetailView sync-highlight toggle", () => {
  const STORAGE_KEY = "batch:syncHighlight";

  beforeEach(() => {
    localStorage.clear();
  });

  it("defaults the toggle on", () => {
    const job = makeJob();
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    const toggle = screen.getByRole("button", {
      name: /highlight words with audio/i,
    });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("flips state and writes localStorage when toggled off", async () => {
    const user = userEvent.setup();
    const job = makeJob();
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    const toggle = screen.getByRole("button", {
      name: /highlight words with audio/i,
    });

    await user.click(toggle);

    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("false");
  });

  it("hydrates the stored 'off' choice on mount", async () => {
    localStorage.setItem(STORAGE_KEY, "false");
    const job = makeJob();
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    const toggle = screen.getByRole("button", {
      name: /highlight words with audio/i,
    });
    await waitFor(() => {
      expect(toggle.getAttribute("aria-pressed")).toBe("false");
    });
  });
});

describe("HearingDetailView back link", () => {
  it.each([
    ["a completed job", makeJob()],
    [
      "a processing job",
      makeJob({ status: "PROCESSING", segments: undefined }),
    ],
    ["a failed job", makeJob({ status: "FAILED", segments: undefined })],
  ])("returns to the recording list for %s", (_label, job) => {
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    const link = screen.getByRole("link", { name: /back to hearing list/i });
    // The list is app/recording/page.tsx; "/" is the dictation home page.
    expect(link.getAttribute("href")).toBe("/recording");
  });
});

describe("HearingDetailView baseline transcript upload", () => {
  afterEach(() => vi.unstubAllGlobals());

  // Front Door's WAF blocks multipart bodies from the browser, so the file
  // goes as the raw body, with its name and size in headers; the route
  // handler builds the multipart request to the API.
  it("stops a jurisdiction switch while the upload is in progress (DIAAT-332)", async () => {
    const job = makeJob();
    let finish: (value: unknown) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
    );
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.upload(
      screen.getByLabelText(/baseline transcript file input/i),
      new File(["Judge: Good morning."], "day 2.txt", { type: "text/plain" })
    );
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });

    finish({ ok: true, status: 200, json: () => Promise.resolve({ job }) });
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("keeps a jurisdiction switch stopped until the upload is done, even once the page has gone", async () => {
    const job = makeJob();
    let finish: (value: unknown) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
    );
    const { unmount } = render(
      <HearingDetailView initialHearing={oneDayHearing(job)} />
    );

    await userEvent.upload(
      screen.getByLabelText(/baseline transcript file input/i),
      new File(["Judge: Good morning."], "day 2.txt", { type: "text/plain" })
    );
    unmount();
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });

    finish({ ok: true, status: 200, json: () => Promise.resolve({ job }) });
    await waitFor(() =>
      expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined()
    );
  });

  it("sends the .txt file as the raw request body, its name and size in headers", async () => {
    const job = makeJob();
    const updated = makeJob({
      accuracy: {
        ...(job.accuracy as NonNullable<TranscriptionJob["accuracy"]>),
        hasBaseline: true,
        baselineWordErrorRate: 12.5,
      },
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: updated }),
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    const file = new File(["Judge: Good morning."], "R v Smith – day 2.txt", {
      type: "text/plain",
    });
    await userEvent.upload(
      screen.getByLabelText(/baseline transcript file input/i),
      file
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/jobs/${job.id}/baseline`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe(file);
    // Exactly application/octet-stream, as Front Door's WAF exemption for
    // this path requires; the file's own type goes in X-Upload-Content-Type.
    expect(init.headers).toEqual({
      "Content-Type": "application/octet-stream",
      "X-Upload-Content-Type": "text/plain",
      "X-Upload-Filename": encodeURIComponent(file.name),
      "X-Upload-Size": String(file.size),
    });
    // The job the route returns replaces the one on screen.
    expect(await screen.findByText(/baseline wer/i)).toBeDefined();
  });
});

describe("HearingDetailView speaker rename", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the chosen scope for that section and shows the returned job", async () => {
    const job = makeJob({
      segments: [
        {
          id: "s1",
          speaker: "Speaker 1",
          speakerColor: "#000000",
          text: "Good morning.",
          startTime: 0,
          duration: 5,
        },
        {
          id: "s2",
          speaker: "Speaker 2",
          speakerColor: "#111111",
          text: "Morning.",
          startTime: 5,
          duration: 5,
        },
      ],
    });
    const renamed = makeJob({
      segments: job.segments?.map((s, i) =>
        i === 1 ? { ...s, speaker: "Counsel" } : s
      ),
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: renamed }),
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Rename speaker Speaker 2" })
    );
    const input = screen.getByLabelText("New name for Speaker 2");
    await userEvent.clear(input);
    await userEvent.type(input, "Counsel");
    await userEvent.click(screen.getByRole("button", { name: "Replace all" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/jobs/${job.id}/segments/s2/speaker`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({
      speaker: "Counsel",
      applyToAll: true,
    });
    expect(await screen.findByText("Counsel")).toBeDefined();
  });
});

describe("HearingDetailView combining segments", () => {
  afterEach(() => vi.unstubAllGlobals());

  const segment = (id: string, text: string, startTime: number) => ({
    id,
    speaker: "Judge",
    speakerColor: "#000000",
    text,
    startTime,
    duration: 2,
  });

  const job = makeJob({
    segments: [
      segment("seg-0", "Good", 0),
      segment("seg-1", "morning.", 2),
      segment("seg-2", "Please sit.", 4),
    ],
  });

  it("offers no up arrow on the first segment and no down arrow on the last", () => {
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    expect(
      screen.getAllByRole("button", { name: "Combine with section above" })
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("button", { name: "Combine with section below" })
    ).toHaveLength(2);
    const first = document.getElementById("seg-0") as HTMLElement;
    const last = document.getElementById("seg-2") as HTMLElement;
    expect(
      first.querySelector('[aria-label="Combine with section above"]')
    ).toBeNull();
    expect(
      last.querySelector('[aria-label="Combine with section below"]')
    ).toBeNull();
  });

  it.each([
    ["Combine with section below", "seg-1", "seg-1", "seg-2"],
    ["Combine with section above", "seg-1", "seg-0", "seg-1"],
  ])("%s on %s merges %s with %s and shows the returned job", async (name, id, target, next) => {
    const merged = makeJob({
      segments: [
        segment("seg-0", "Good morning.", 0),
        segment("seg-1", "Please sit.", 4),
      ],
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: merged }),
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    const row = document.getElementById(id) as HTMLElement;
    await userEvent.click(
      row.querySelector(`[aria-label="${name}"]`) as HTMLElement
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/jobs/${job.id}/segments/${target}/merge-next`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ nextSegmentId: next });
    expect(await screen.findByText("Good morning.")).toBeDefined();
  });

  const okResponse = (body: unknown) => ({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  });

  it("shows an error and keeps the transcript when a combine fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: () => Promise.resolve({}),
      })
    );
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-0 [aria-label="Combine with section below"]'
      ) as HTMLElement
    );

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /could not be saved/
    );
    expect(screen.getByText("morning.")).toBeDefined();
  });

  it("disables every combine arrow while one is in flight", async () => {
    let finish: (value: unknown) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          })
      )
    );
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-0 [aria-label="Combine with section below"]'
      ) as HTMLElement
    );

    await waitFor(() =>
      expect(
        screen
          .getAllByRole("button", { name: /^Combine with/ })
          .every((b) => (b as HTMLButtonElement).disabled)
      ).toBe(true)
    );
    finish(okResponse({ job }));
  });

  it("explains when a section no longer exists, e.g. after a combine in another tab", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: () => Promise.resolve({}),
      })
    );
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-1 [aria-label="Combine with section below"]'
      ) as HTMLElement
    );

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /may have been combined with another/
    );
    expect(screen.getByText("morning.")).toBeDefined();
  });

  it("starts no combine until an earlier edit has been saved", async () => {
    let finishEdit: (value: unknown) => void = () => undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishEdit = resolve;
          })
      )
      .mockResolvedValue(okResponse({ job }));
    vi.stubGlobal("fetch", fetchMock);
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);
    const combine = () =>
      document.querySelector(
        '#seg-0 [aria-label="Combine with section below"]'
      ) as HTMLButtonElement;

    await userEvent.click(
      document.querySelector(
        '#seg-2 [aria-label="Edit section"]'
      ) as HTMLElement
    );
    const editor = screen.getByRole("textbox");
    await userEvent.clear(editor);
    await userEvent.type(editor, "Please be seated.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(combine().disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      `/api/jobs/${job.id}/segments/seg-2`
    );
    finishEdit(okResponse({ job }));
    await waitFor(() => expect(combine().disabled).toBe(false));
    await userEvent.click(combine());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe(
      `/api/jobs/${job.id}/segments/seg-0/merge-next`
    );
  });
  it("closes an open editor on a section once it is combined", async () => {
    const overlapping = makeJob({
      segments: [
        { ...segment("seg-0", "Good", 0), duration: 5 },
        { ...segment("seg-1", "morning.", 2), duration: 1 },
      ],
    });
    const merged = makeJob({
      segments: [{ ...segment("seg-01", "Good morning.", 0), duration: 5 }],
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(okResponse({ job: merged }))
    );
    render(<HearingDetailView initialHearing={oneDayHearing(overlapping)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-0 [aria-label="Edit section"]'
      ) as HTMLElement
    );
    expect(screen.getByRole("textbox")).toBeDefined();
    await userEvent.click(
      document.querySelector(
        '#seg-1 [aria-label="Combine with section above"]'
      ) as HTMLElement
    );

    expect(await screen.findByText("Good morning.")).toBeDefined();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("holds a baseline upload until a pending combine has finished", async () => {
    let finishCombine: (value: unknown) => void = () => undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishCombine = resolve;
          })
      )
      .mockResolvedValue(okResponse({ job }));
    vi.stubGlobal("fetch", fetchMock);
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-0 [aria-label="Combine with section below"]'
      ) as HTMLElement
    );
    await userEvent.upload(
      screen.getByLabelText(/baseline transcript file input/i),
      new File(["Judge: Good morning."], "day 2.txt", { type: "text/plain" })
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    finishCombine(okResponse({ job }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe(`/api/jobs/${job.id}/baseline`);
  });
  it("shows an error when a combine request cannot be sent", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-0 [aria-label="Combine with section below"]'
      ) as HTMLElement
    );

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /could not be saved/
    );
  });

  it("keeps an editor open with its draft when the save fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        json: () => Promise.resolve({}),
      })
    );
    render(<HearingDetailView initialHearing={oneDayHearing(job)} />);

    await userEvent.click(
      document.querySelector(
        '#seg-2 [aria-label="Edit section"]'
      ) as HTMLElement
    );
    const editor = screen.getByRole("textbox");
    await userEvent.clear(editor);
    await userEvent.type(editor, "Please be seated.");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(
      /may have been combined with another/
    );
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Please be seated."
    );
  });
});
