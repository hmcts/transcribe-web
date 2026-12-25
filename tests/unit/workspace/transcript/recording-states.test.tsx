import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  currentStageIndex,
  FailedState,
  InFlightDays,
  NoRecordingState,
  ProcessingState,
  TRANSCRIPTION_STAGES,
} from "@/components/workspace/transcript/recording-states";
import type { HearingDay, TranscriptionJob } from "@/lib/recording/types";

// DIAAT-557 (workspace-10): the states of a recording that has no transcript yet: processing,
// failed, none, and a new day being transcribed. Role tests, no snapshots.

const h = vi.hoisted(() => ({
  push: vi.fn(),
  flags: {} as Record<string, boolean>,
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useRedesignFlag: (name: string) => h.flags[name] === true,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "@/lib/toast";

const NOW = new Date("2026-11-10T09:10:00Z");

function jobOf(overrides: Partial<TranscriptionJob> = {}): TranscriptionJob {
  return {
    id: "job-1",
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: "hearing.mp3",
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "PROCESSING",
    audioDurationSeconds: 2 * 3600 + 36 * 60,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.flags = {};
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("which stage a job is at", () => {
  it("follows the API's stage, and PENDING and PROCESSING when it has none", () => {
    const at = (stage: NonNullable<TranscriptionJob["progress"]>["stage"]) =>
      currentStageIndex({
        status: "PROCESSING",
        progress: { stage, partsDone: 0 },
      });
    expect(at("queued")).toBe(0);
    expect(at("preparing")).toBe(1);
    expect(at("transcribing")).toBe(2);
    expect(at("assembling")).toBe(3);
    expect(currentStageIndex({ status: "PENDING" })).toBe(1);
    expect(currentStageIndex({ status: "PROCESSING" })).toBe(2);
    expect(TRANSCRIPTION_STAGES).toHaveLength(5);
  });
});

describe("the processing state", () => {
  it("says what is happening, with the audio length, a named progress bar and the five stages", () => {
    render(<ProcessingState job={jobOf()} />);

    // The badge, and the stage of the same name in the list.
    expect(screen.getAllByText("Transcribing")).toHaveLength(2);
    expect(screen.getByText("2h 36m of audio")).toBeDefined();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "We’re transcribing this hearing",
      })
    ).toBeDefined();
    expect(
      screen.getByText(
        /Transcription is still in progress\. This page updates automatically/
      )
    ).toBeDefined();
    const bar = screen.getByRole("progressbar", {
      name: "Transcription progress",
    });
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("100");
    const stages = within(
      screen.getByRole("list", { name: "Stages" })
    ).getAllByRole("listitem");
    expect(
      stages.map((s) => s.textContent?.replace(/\s*\(done\)/, ""))
    ).toEqual([
      "Waiting to start",
      "Preparing audio",
      "Transcribing",
      "Finishing",
      "Ready",
    ]);
  });

  it("marks the current stage with aria-current=step and the earlier ones as done in words", () => {
    render(
      <ProcessingState
        job={jobOf({
          progress: { stage: "transcribing", partsDone: 1, partsTotal: 3 },
        })}
      />
    );
    const items = screen.getAllByRole("listitem");
    expect(items.map((i) => i.getAttribute("aria-current"))).toEqual([
      null,
      null,
      "step",
      null,
      null,
    ]);
    expect(items[0].textContent).toContain("(done)");
    expect(items[1].textContent).toContain("(done)");
    expect(items[2].textContent).not.toContain("(done)");
    // Parts, from the API (DIAAT-435).
    expect(items[2].textContent).toBe("Transcribing · 1 of 3 parts");
  });

  it("is indeterminate while nothing is being transcribed, with no made-up figure", () => {
    render(
      <ProcessingState
        job={jobOf({
          status: "PENDING",
          progress: { stage: "preparing", partsDone: 0 },
        })}
      />
    );
    const bar = screen.getByRole("progressbar", {
      name: "Transcription progress",
    });
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    expect(screen.getByText(/being prepared for transcription/)).toBeDefined();
    expect(
      screen.getAllByRole("listitem")[1].getAttribute("aria-current")
    ).toBe("step");
  });

  it("gives a figure for the bar when a stage has one, and moves on with the clock", async () => {
    render(
      <ProcessingState
        job={jobOf({
          progress: { stage: "assembling", partsDone: 3, partsTotal: 3 },
        })}
      />
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("progressbar", { name: "Transcription progress" })
          .getAttribute("aria-valuenow")
      ).toBe("99")
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
  });

  it("states no time left and no promise to notify (D39), and no buttons for other tabs", () => {
    const { container } = render(<ProcessingState job={jobOf()} />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/minutes? left/i);
    expect(text).not.toMatch(/remaining/i);
    expect(text).not.toMatch(/let you know/i);
    expect(screen.queryByRole("link", { name: /dictate notes/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /fill in details/i })).toBeNull();
    expect(screen.getByText(/You can leave this page/)).toBeDefined();
  });

  it("pulses its dot only where motion is allowed, so it is still under prefers-reduced-motion", () => {
    const { container } = render(<ProcessingState job={jobOf()} />);
    const dot = container.querySelector('[data-slot="transcribing-dot"]');
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute("aria-hidden")).toBe("true");
    const classes = (dot?.getAttribute("class") ?? "").split(/\s+/);
    expect(classes).toContain("motion-safe:animate-pulse");
    // No unconditional animation class.
    expect(classes).not.toContain("animate-pulse");
  });
});

describe("the failed state", () => {
  const failed = jobOf({
    status: "FAILED",
    errorMessage: "The audio could not be read.",
  });

  it("is an alert with the API's words, and says what can be done", () => {
    render(<FailedState job={failed} hearingId="job-1" />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "We couldn’t transcribe this recording."
    );
    expect(alert.textContent).toContain("The audio could not be read.");
    expect(
      screen.getByRole("heading", { level: 2, name: "What you can do" })
    ).toBeDefined();
    expect(screen.getByText(/Upload the file again/)).toBeDefined();
    expect(screen.getByText(/MP3 or M4A/)).toBeDefined();
  });

  it("says something when the API gave no reason", () => {
    render(<FailedState job={jobOf({ status: "FAILED" })} hearingId="job-1" />);
    expect(screen.getByRole("alert").textContent).toContain(
      "An unknown error occurred."
    );
  });

  it("does not say the notes and details are safe: they exist only from 2c", () => {
    const { container } = render(
      <FailedState job={failed} hearingId="job-1" />
    );
    expect(container.textContent).not.toMatch(/notes/i);
  });

  it("Upload again goes to Add a recording with redesign_add_recording on", () => {
    h.flags = { redesign_add_recording: true };
    render(<FailedState job={failed} hearingId="job-1" />);
    expect(
      screen.getByRole("link", { name: "Upload again" }).getAttribute("href")
    ).toBe("/hearings/add-recording");
  });

  it("goes to the redesigned list after a delete with redesign_hearings on", async () => {
    h.flags = { redesign_hearings: true };
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    );
    render(<FailedState job={failed} hearingId="job-1" />);
    await user.click(
      screen.getByRole("button", { name: "Delete this recording…" })
    );
    const dialog = await screen.findByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Delete recording" })
    );
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/hearings"));
  });

  it("links to the upload page and to Help", () => {
    render(<FailedState job={failed} hearingId="job-1" />);
    expect(
      screen.getByRole("link", { name: "Upload again" }).getAttribute("href")
    ).toBe("/recording");
    expect(
      screen.getByRole("link", { name: "Get help" }).getAttribute("href")
    ).toBe("/help");
  });

  it("asks a named question before deleting, and deletes the hearing and goes to the list", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal("fetch", fetchMock);
    render(<FailedState job={failed} hearingId="job-1" />);

    await user.click(
      screen.getByRole("button", { name: "Delete this recording…" })
    );
    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete this recording?",
    });
    expect(dialog.textContent).toContain("This deletes the failed upload.");
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(
      within(dialog).getByRole("button", { name: "Delete recording" })
    );
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/recording"));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/hearings/job-1");
    expect(init.method).toBe("DELETE");
    expect(toast.success).toHaveBeenCalledWith("Recording deleted");
  });

  it("keeps the page and says why when the delete is refused", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: () => Promise.resolve({ error: "You cannot delete this." }),
      })
    );
    render(<FailedState job={failed} hearingId="job-1" />);
    await user.click(
      screen.getByRole("button", { name: "Delete this recording…" })
    );
    await user.click(
      await screen.findByRole("button", { name: "Delete recording" })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("You cannot delete this.")
    );
    expect(h.push).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toBeDefined();
  });

  it("Cancel keeps the recording and returns focus to the button", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<FailedState job={failed} hearingId="job-1" />);
    await user.click(
      screen.getByRole("button", { name: "Delete this recording…" })
    );
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(fetch).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Delete this recording…" })
    );
  });
});

describe("the no recording state", () => {
  it("Add a recording goes to Add a recording with redesign_add_recording on", () => {
    h.flags = { redesign_add_recording: true };
    render(<NoRecordingState />);
    expect(
      screen.getByRole("link", { name: "Add a recording" }).getAttribute("href")
    ).toBe("/hearings/add-recording");
  });

  it("explains it with an h2 and one action", () => {
    render(<NoRecordingState />);
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "No recording for this hearing",
      })
    ).toBeDefined();
    expect(
      screen.getByText(
        "Add the hearing recording to get a transcript with speakers and timestamps."
      )
    ).toBeDefined();
    expect(
      screen.getByRole("link", { name: "Add a recording" }).getAttribute("href")
    ).toBe("/recording");
  });

  it("does not promise quoting (DIAAT-545) or build the decided-on-the-papers variant", () => {
    const { container } = render(<NoRecordingState />);
    expect(container.textContent).not.toMatch(/quote/i);
    expect(container.textContent).not.toMatch(/papers/i);
  });
});

describe("a new day being transcribed", () => {
  const day = (overrides: Partial<HearingDay> = {}): HearingDay => ({
    ...jobOf(),
    hearingId: "job-1",
    hearingDate: "2026-11-11",
    dayNumber: 2,
    ...overrides,
  });

  it("says so in a status, and that the days below can still be used", () => {
    render(<InFlightDays days={[day()]} />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Day 2 is being transcribed.");
    expect(status.textContent).toContain(
      "You can keep working with the days below. We’ll add it here when it’s ready."
    );
  });

  it("keeps the changing percentage out of the live region's reading", () => {
    render(
      <InFlightDays
        days={[
          day({
            progress: { stage: "assembling", partsDone: 2, partsTotal: 2 },
          }),
        ]}
      />
    );
    const figure = screen.getByText("(99%)");
    expect(figure.getAttribute("aria-hidden")).toBe("true");
  });

  it("says nothing when no day is in flight, and says it for each that is", () => {
    const { container, rerender } = render(<InFlightDays days={[]} />);
    expect(container.textContent).toBe("");
    rerender(
      <InFlightDays days={[day(), day({ id: "job-3", dayNumber: 3 })]} />
    );
    expect(screen.getAllByRole("status")).toHaveLength(2);
  });
});
