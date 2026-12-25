import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/providers/transcripts", () => ({
  useTranscripts: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() },
}));
vi.mock("@/lib/download", () => ({ downloadTranscriptDocument: vi.fn() }));
vi.mock("@/lib/database", () => ({
  addTagToTranscription: vi.fn(),
  getTranscriptionJobs: vi.fn().mockResolvedValue([]),
  removeTagFromTranscription: vi.fn(),
}));
vi.mock("@/lib/api-client", () => ({
  apiClient: { request: vi.fn().mockResolvedValue({ error: "not found" }) },
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import MeetingsList from "@/components/meetings-list";
import { DONE_MEETING_TAG } from "@/components/meetings-table/types";
import { track } from "@/lib/analytics";
import { apiClient } from "@/lib/api-client";
import {
  addTagToTranscription,
  getTranscriptionJobs,
  removeTagFromTranscription,
} from "@/lib/database";
import { downloadTranscriptDocument } from "@/lib/download";
import { toast } from "@/lib/toast";
import { useTranscripts } from "@/providers/transcripts";
import type { TranscriptionJob } from "@/src/api/generated";
import type { TranscriptionMetadata } from "@/src/api/generated/models/TranscriptionMetadata";

const mockTranscripts = {
  deleteTranscription: vi.fn(),
  renameTranscription: vi.fn(),
  refreshMetadata: vi.fn(),
};

beforeEach(() => {
  vi.mocked(useTranscripts).mockReturnValue(mockTranscripts as any);
});

const MEETINGS = [
  {
    id: "m1",
    title: "Planning Meeting",
    created_datetime: new Date("2025-01-15T10:00:00Z").toISOString(),
    is_showable_in_ui: true,
    has_error: false,
    tags: [],
    document_url: null,
  },
  {
    id: "m2",
    title: "Review Session",
    created_datetime: new Date("2025-01-14T09:00:00Z").toISOString(),
    is_showable_in_ui: true,
    has_error: false,
    tags: ["urgent"],
    document_url: null,
  },
];

describe("MeetingsList", () => {
  it("shows loading state", () => {
    render(<MeetingsList isLoading={true} meetings={[]} />);
    expect(screen.getByText(/Loading your meetings/)).toBeTruthy();
  });

  it("shows empty state when no meetings", () => {
    render(<MeetingsList isLoading={false} meetings={[]} />);
    expect(screen.getByText(/don't have any recordings/)).toBeTruthy();
  });

  it("renders meeting titles", () => {
    render(<MeetingsList isLoading={false} meetings={MEETINGS} />);
    expect(screen.getByText("Planning Meeting")).toBeTruthy();
    expect(screen.getByText("Review Session")).toBeTruthy();
  });

  it("filters out meetings not showable in UI", () => {
    const hidden = {
      ...MEETINGS[0],
      id: "hidden",
      title: "Hidden",
      is_showable_in_ui: false,
    };
    render(<MeetingsList isLoading={false} meetings={[...MEETINGS, hidden]} />);
    expect(screen.queryByText("Hidden")).toBeNull();
  });

  it("renders tags on meetings that have them", () => {
    render(<MeetingsList isLoading={false} meetings={MEETINGS} />);
    expect(screen.getByText("urgent")).toBeTruthy();
  });
});

class ResizeObserverStub {
  observe() {
    /* not needed in jsdom */
  }
  unobserve() {
    /* not needed in jsdom */
  }
  disconnect() {
    /* not needed in jsdom */
  }
}

const recordingOf = (
  overrides: Partial<TranscriptionMetadata>
): TranscriptionMetadata => ({
  id: "r1",
  title: "Synthetic hearing one",
  created_datetime: "2026-03-18T10:00:00",
  is_showable_in_ui: true,
  tags: [],
  ...overrides,
});

const ONE = recordingOf({ id: "r1", title: "Synthetic hearing one" });
const TWO = recordingOf({
  id: "r2",
  title: "Synthetic hearing two",
  created_datetime: "2026-03-17T10:00:00",
  document_blob_path: "documents/r2.docx",
});
const DONE = recordingOf({
  id: "r3",
  title: "Synthetic hearing three",
  created_datetime: "2026-03-16T10:00:00",
  tags: ["Bail", DONE_MEETING_TAG],
});

function renderList(meetings: TranscriptionMetadata[] = [ONE, TWO, DONE]) {
  return render(<MeetingsList isLoading={false} meetings={meetings} />);
}

function chooseAction(title: string, action: string) {
  // Radix opens its menu on pointer down.
  fireEvent.pointerDown(
    screen.getByRole("button", { name: `Open actions for ${title}` }),
    {
      button: 0,
      ctrlKey: false,
    }
  );
  fireEvent.click(screen.getByRole("menuitem", { name: action }));
}

const entry = (speaker: string, text: string, timestamp = "") => ({
  speaker,
  text,
  timestamp,
});

describe("MeetingsList actions", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ResizeObserverStub);
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => undefined;
    mockTranscripts.deleteTranscription
      .mockReset()
      .mockResolvedValue(undefined);
    mockTranscripts.renameTranscription
      .mockReset()
      .mockResolvedValue(undefined);
    mockTranscripts.refreshMetadata.mockReset().mockResolvedValue(undefined);
    vi.mocked(apiClient.request)
      .mockReset()
      .mockResolvedValue({ error: "not found" });
    vi.mocked(getTranscriptionJobs).mockReset().mockResolvedValue([]);
    vi.mocked(addTagToTranscription)
      .mockReset()
      .mockResolvedValue(undefined as never);
    vi.mocked(removeTagFromTranscription)
      .mockReset()
      .mockResolvedValue(undefined as never);
    vi.mocked(downloadTranscriptDocument)
      .mockReset()
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("dates and titles", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("says when each recording was made: today, yesterday or days ago, else its date", () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-03-20T12:00:00"));

      renderList([
        recordingOf({
          id: "a",
          title: "Today's hearing",
          created_datetime: "2026-03-20T09:30:00",
        }),
        recordingOf({
          id: "b",
          title: "Yesterday's hearing",
          created_datetime: "2026-03-19T16:45:00",
        }),
        recordingOf({
          id: "c",
          title: "This week's hearing",
          created_datetime: "2026-03-17T10:00:00",
        }),
        recordingOf({
          id: "d",
          title: "An older hearing",
          created_datetime: "2026-02-01T10:00:00",
        }),
        recordingOf({
          id: "e",
          title: "An undated hearing",
          created_datetime: null,
        }),
      ]);

      expect(screen.getByText("Today at 9:30 AM")).toBeTruthy();
      expect(screen.getByText("20/03/2026 at 09:30")).toBeTruthy();
      expect(screen.getByText("Yesterday at 4:45 PM")).toBeTruthy();
      expect(screen.getByText("3 days ago at 10:00 AM")).toBeTruthy();
      expect(screen.getByText("Feb 1, 2026 at 10:00 AM")).toBeTruthy();
      expect(screen.getAllByText("Unknown date")).toHaveLength(2);
    });

    it("names a recording with a blank title as untitled", () => {
      renderList([recordingOf({ title: "   " })]);

      expect(screen.getByText("Untitled Meeting")).toBeTruthy();
    });
  });

  describe("opening a recording", () => {
    it("shows its saved sectioned transcript and records that it was opened", async () => {
      vi.mocked(apiClient.request).mockResolvedValue({
        data: {
          background: [
            entry("Judge Example", "The appeal is listed today.", "10:01 AM"),
          ],
          evidence: [entry("", "No speaker was recognised.")],
          facts: [],
        },
      });
      renderList();

      chooseAction("Synthetic hearing one", "Open");

      const sheet = await screen.findByRole("dialog");
      await within(sheet).findByText("The appeal is listed today.");
      expect(within(sheet).getByText("Synthetic hearing one")).toBeTruthy();
      expect(within(sheet).getByText("Judge Example")).toBeTruthy();
      expect(within(sheet).getByText("10:01 AM")).toBeTruthy();
      expect(within(sheet).getByText("Unknown speaker")).toBeTruthy();
      expect(
        within(sheet).getByText(
          "No transcript lines were saved in this section."
        )
      ).toBeTruthy();
      expect(apiClient.request).toHaveBeenCalledExactlyOnceWith(
        "/transcriptions/r1/sectioned-transcript"
      );
      expect(getTranscriptionJobs).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledExactlyOnceWith(
        "opened_existing_transcript",
        {
          transcriptId: "r1",
        }
      );
    });

    it("shows the transcript inside the viewer's answer", async () => {
      vi.mocked(apiClient.request).mockResolvedValue({
        data: {
          messages: {
            background: [],
            evidence: [entry("Witness Example", "I saw the letter.")],
            facts: [],
          },
          appellantName: "Sam Sample",
        },
      });
      renderList();

      chooseAction("Synthetic hearing one", "Open");

      const sheet = await screen.findByRole("dialog");
      expect(await within(sheet).findByText("I saw the letter.")).toBeTruthy();
      expect(within(sheet).getByText("Witness Example")).toBeTruthy();
    });

    it("shows that it is loading until the transcript arrives", async () => {
      let answer: (value: unknown) => void = () => undefined;
      vi.mocked(apiClient.request).mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }) as never
      );
      renderList();

      chooseAction("Synthetic hearing one", "Open");

      expect(await screen.findByText("Loading transcript...")).toBeTruthy();
      await act(async () => {
        answer({
          data: {
            background: [entry("Judge Example", "Ready now.")],
            evidence: [],
            facts: [],
          },
        });
      });
      expect(screen.queryByText("Loading transcript...")).toBeNull();
      expect(screen.getByText("Ready now.")).toBeTruthy();
    });

    it("falls back to the newest job that has dialogue when no transcript was saved", async () => {
      const job = (
        created: string | undefined,
        dialogue: TranscriptionJob["dialogue_entries"]
      ): TranscriptionJob => ({
        transcription_id: "r1",
        created_datetime: created,
        dialogue_entries: dialogue,
      });
      vi.mocked(getTranscriptionJobs).mockResolvedValue([
        job("2026-03-01T10:00:00Z", [
          {
            speaker: "Speaker 1",
            text: "From the older job.",
            start_time: 1,
            end_time: 2,
          },
        ]),
        job("2026-03-02T10:00:00Z", [
          {
            speaker: "Speaker 2",
            text: "From the newer job.",
            start_time: 75.5,
            end_time: 80,
          },
          {
            speaker: "Speaker 3",
            text: "Said at the very start.",
            start_time: 0,
            end_time: 1,
          },
        ]),
        job("2026-03-03T10:00:00Z", []),
        job(undefined, [
          {
            speaker: "Speaker 4",
            text: "From an undated job.",
            start_time: 3,
            end_time: 4,
          },
        ]),
      ]);
      renderList();

      chooseAction("Synthetic hearing one", "Open");

      const sheet = await screen.findByRole("dialog");
      expect(
        await within(sheet).findByText("From the newer job.")
      ).toBeTruthy();
      expect(within(sheet).getByText("Said at the very start.")).toBeTruthy();
      expect(within(sheet).queryByText("From the older job.")).toBeNull();
      expect(within(sheet).queryByText("From an undated job.")).toBeNull();
      expect(
        within(sheet).getByText(format(new Date(75_500), "p"))
      ).toBeTruthy();
      expect(getTranscriptionJobs).toHaveBeenCalledExactlyOnceWith("r1");
    });

    it("says no transcript was found when no job has dialogue", async () => {
      renderList();

      chooseAction("Synthetic hearing one", "Open");

      const sheet = await screen.findByRole("dialog");
      expect(
        await within(sheet).findByText("No saved transcript was found.")
      ).toBeTruthy();
    });

    it("says the transcript could not be loaded when the request fails", async () => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("Network down");
      vi.mocked(apiClient.request).mockRejectedValue(failure);
      renderList();

      chooseAction("Synthetic hearing one", "Open");

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(
          "Failed to load saved transcript"
        )
      );
      expect(
        await screen.findByText("No saved transcript was found.")
      ).toBeTruthy();
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        "Error loading saved transcript:",
        failure
      );
    });

    it("closes the preview on Escape", async () => {
      vi.mocked(apiClient.request).mockResolvedValue({
        data: {
          background: [entry("Judge Example", "First recording.")],
          evidence: [],
          facts: [],
        },
      });
      renderList();
      chooseAction("Synthetic hearing one", "Open");
      await screen.findByText("First recording.");

      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.queryByText("First recording.")).toBeNull();
    });

    it.each([
      [false, "smooth"],
      [true, "auto"],
    ])("scrolls to a section, just above its divider, when its tab is chosen (less motion: %s)", async (reduce, behavior) => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: reduce && query === "(prefers-reduced-motion: reduce)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
      const scrollTo = vi.fn();
      const offsetTop = vi
        .spyOn(HTMLElement.prototype, "offsetTop", "get")
        .mockReturnValue(120);
      const ownScrollTo = Object.getOwnPropertyDescriptor(
        HTMLElement.prototype,
        "scrollTo"
      );
      HTMLElement.prototype.scrollTo = scrollTo;
      vi.mocked(apiClient.request).mockResolvedValue({
        data: {
          background: [entry("Judge Example", "Some background.")],
          evidence: [],
          facts: [entry("Judge Example", "A finding of fact.")],
        },
      });
      try {
        renderList();
        chooseAction("Synthetic hearing one", "Open");
        const sheet = await screen.findByRole("dialog");
        await within(sheet).findByText("A finding of fact.");

        fireEvent.mouseDown(
          within(sheet).getByRole("tab", { name: /Findings|Facts/ }),
          {
            button: 0,
            ctrlKey: false,
          }
        );

        expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
          top: 112,
          behavior,
        });
      } finally {
        offsetTop.mockRestore();
        if (ownScrollTo)
          Object.defineProperty(HTMLElement.prototype, "scrollTo", ownScrollTo);
        else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
      }
    });
  });

  describe("deleting a recording", () => {
    it("asks first, then deletes it and says so", async () => {
      renderList();

      chooseAction("Synthetic hearing one", "Delete");

      const dialog = await screen.findByRole("alertdialog");
      expect(dialog.textContent).toContain(
        "This will permanently delete Synthetic hearing one. This action cannot be undone."
      );
      expect(mockTranscripts.deleteTranscription).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(
        mockTranscripts.deleteTranscription
      ).toHaveBeenCalledExactlyOnceWith("r1");
      expect(track).toHaveBeenCalledExactlyOnceWith("deleted_transcript", {
        transcriptId: "r1",
      });
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Recording deleted"
      );
    });

    it("says it is deleted only once the delete has finished", async () => {
      let finish: () => void = () => undefined;
      mockTranscripts.deleteTranscription.mockReturnValue(
        new Promise<void>((resolve) => {
          finish = resolve;
        })
      );
      renderList();
      chooseAction("Synthetic hearing one", "Delete");
      const dialog = await screen.findByRole("alertdialog");

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      expect(
        mockTranscripts.deleteTranscription
      ).toHaveBeenCalledExactlyOnceWith("r1");
      expect(toast.success).not.toHaveBeenCalled();
      await act(async () => finish());
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Recording deleted"
      );
    });

    it("says so when the delete fails", async () => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("Refused");
      mockTranscripts.deleteTranscription.mockRejectedValue(failure);
      renderList();
      chooseAction("Synthetic hearing one", "Delete");
      const dialog = await screen.findByRole("alertdialog");

      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(
          "Failed to delete recording"
        )
      );
      expect(toast.success).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        "Error deleting transcript:",
        failure
      );
    });

    it("deletes nothing when cancelled", async () => {
      renderList();
      chooseAction("Synthetic hearing one", "Delete");
      const dialog = await screen.findByRole("alertdialog");

      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(mockTranscripts.deleteTranscription).not.toHaveBeenCalled();
    });
  });

  describe("renaming a recording", () => {
    it("saves the new title without its surrounding spaces", async () => {
      renderList();
      chooseAction("Synthetic hearing one", "Rename");
      const dialog = await screen.findByRole("dialog");
      const input = within(dialog).getByLabelText("Title") as HTMLInputElement;
      expect(input.value).toBe("Synthetic hearing one");
      expect(dialog.textContent).toContain(
        "Update the title shown in your list."
      );

      fireEvent.change(input, {
        target: { value: "  Renamed synthetic hearing  " },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(
        mockTranscripts.renameTranscription
      ).toHaveBeenCalledExactlyOnceWith("r1", "Renamed synthetic hearing");
      expect(track).toHaveBeenCalledExactlyOnceWith("renamed_transcript", {
        transcriptId: "r1",
      });
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "Recording renamed"
      );
    });

    it("saves on Enter", async () => {
      renderList();
      chooseAction("Synthetic hearing two", "Rename");
      const input = within(await screen.findByRole("dialog")).getByLabelText(
        "Title"
      );

      fireEvent.change(input, { target: { value: "Renamed by keyboard" } });
      fireEvent.keyDown(input, { key: "Enter" });

      await waitFor(() =>
        expect(
          mockTranscripts.renameTranscription
        ).toHaveBeenCalledExactlyOnceWith("r2", "Renamed by keyboard")
      );
    });

    it("ignores other keys", async () => {
      renderList();
      chooseAction("Synthetic hearing two", "Rename");
      const input = within(await screen.findByRole("dialog")).getByLabelText(
        "Title"
      );

      fireEvent.keyDown(input, { key: "a" });

      expect(mockTranscripts.renameTranscription).not.toHaveBeenCalled();
    });

    it("asks for a title instead of saving a blank one", async () => {
      renderList();
      chooseAction("Synthetic hearing one", "Rename");
      const dialog = await screen.findByRole("dialog");

      fireEvent.change(within(dialog).getByLabelText("Title"), {
        target: { value: "   " },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "Please provide a title"
      );
      expect(mockTranscripts.renameTranscription).not.toHaveBeenCalled();
      expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("shows that it is saving, then says so when the rename fails", async () => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("Refused");
      let fail: (error: Error) => void = () => undefined;
      mockTranscripts.renameTranscription.mockReturnValue(
        new Promise<void>((_resolve, reject) => {
          fail = reject;
        })
      );
      renderList();
      chooseAction("Synthetic hearing one", "Rename");
      const dialog = await screen.findByRole("dialog");

      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

      const saving = await within(dialog).findByRole("button", {
        name: "Saving...",
      });
      expect(saving.hasAttribute("disabled")).toBe(true);
      expect(
        within(dialog)
          .getByRole("button", { name: "Cancel" })
          .hasAttribute("disabled")
      ).toBe(true);
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.getByRole("dialog")).toBeTruthy();
      await act(async () => fail(failure));

      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "Failed to rename recording"
      );
      expect(toast.success).not.toHaveBeenCalled();
      expect(
        within(dialog)
          .getByRole("button", { name: "Save" })
          .hasAttribute("disabled")
      ).toBe(false);
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        "Error renaming transcript:",
        failure
      );
    });

    it("renames nothing when cancelled", async () => {
      renderList();
      chooseAction("Synthetic hearing one", "Rename");
      const dialog = await screen.findByRole("dialog");

      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(mockTranscripts.renameTranscription).not.toHaveBeenCalled();
    });

    it("closes on Escape without renaming", async () => {
      renderList();
      chooseAction("Synthetic hearing one", "Rename");

      fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(mockTranscripts.renameTranscription).not.toHaveBeenCalled();
    });

    it("starts from an empty title when the recording has none", async () => {
      renderList([recordingOf({ title: "" })]);
      chooseAction("Untitled Meeting", "Rename");

      const input = within(await screen.findByRole("dialog")).getByLabelText(
        "Title"
      ) as HTMLInputElement;

      expect(input.value).toBe("");
    });
  });

  describe("downloading a recording's document", () => {
    it("offers the download only where there is a document, and downloads it", async () => {
      renderList();
      fireEvent.pointerDown(
        screen.getByRole("button", {
          name: "Open actions for Synthetic hearing one",
        }),
        { button: 0, ctrlKey: false }
      );
      expect(
        screen.queryByRole("menuitem", { name: "Download document" })
      ).toBeNull();
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

      chooseAction("Synthetic hearing two", "Download document");

      await waitFor(() =>
        expect(downloadTranscriptDocument).toHaveBeenCalledExactlyOnceWith("r2")
      );
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("says so when the download fails", async () => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("Gone");
      vi.mocked(downloadTranscriptDocument).mockRejectedValue(failure);
      renderList();

      chooseAction("Synthetic hearing two", "Download document");

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(
          "Failed to download document"
        )
      );
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        "Error downloading document:",
        failure
      );
    });
  });

  describe("marking a recording done", () => {
    it("tags it done, refreshes the list and says so", async () => {
      renderList();

      chooseAction("Synthetic hearing one", "Mark as done");

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledExactlyOnceWith(
          "Marked 1 recording(s) as done"
        )
      );
      expect(addTagToTranscription).toHaveBeenCalledExactlyOnceWith(
        "r1",
        "Done"
      );
      expect(removeTagFromTranscription).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledExactlyOnceWith("marked_transcript_done", {
        transcriptId: "r1",
      });
      expect(mockTranscripts.refreshMetadata).toHaveBeenCalledTimes(1);
    });

    it("takes the done tag off a done recording", async () => {
      renderList();

      chooseAction("Synthetic hearing three", "Mark as not done");

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledExactlyOnceWith(
          "Marked 1 recording(s) as not done"
        )
      );
      expect(removeTagFromTranscription).toHaveBeenCalledExactlyOnceWith(
        "r3",
        "Done"
      );
      expect(addTagToTranscription).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledExactlyOnceWith(
        "unmarked_transcript_done",
        {
          transcriptId: "r3",
        }
      );
    });

    it("says so when the change fails, and refreshes the list to show what was saved", async () => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("Refused");
      vi.mocked(addTagToTranscription).mockRejectedValue(failure);
      renderList();

      chooseAction("Synthetic hearing one", "Mark as done");

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(
          "Failed to update recording status"
        )
      );
      expect(toast.success).not.toHaveBeenCalled();
      expect(mockTranscripts.refreshMetadata).toHaveBeenCalledTimes(1);
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        "Error updating recording status:",
        failure
      );
    });
  });

  describe("acting on the selected recordings", () => {
    const select = (title: string) =>
      fireEvent.click(
        screen.getByRole("checkbox", { name: `Select ${title}` })
      );

    it("marks only the selected recordings that are not done yet", async () => {
      renderList();
      select("Synthetic hearing one");
      select("Synthetic hearing two");
      select("Synthetic hearing three");

      fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledExactlyOnceWith(
          "Marked 2 recording(s) as done"
        )
      );
      expect(vi.mocked(addTagToTranscription).mock.calls).toEqual([
        ["r1", "Done"],
        ["r2", "Done"],
      ]);
      expect(mockTranscripts.refreshMetadata).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.getByText("0 selected")).toBeTruthy());
    });

    it("changes nothing when every selected recording is already done", async () => {
      renderList();
      select("Synthetic hearing three");

      fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));

      await waitFor(() =>
        expect(toast.message).toHaveBeenCalledExactlyOnceWith(
          "Selected recordings are already marked as done."
        )
      );
      expect(addTagToTranscription).not.toHaveBeenCalled();
      expect(mockTranscripts.refreshMetadata).not.toHaveBeenCalled();
    });

    it("shows that it is marking while the change is saved", async () => {
      let finish: () => void = () => undefined;
      vi.mocked(addTagToTranscription).mockReturnValue(
        new Promise((resolve) => {
          finish = () => resolve(undefined as never);
        })
      );
      renderList();
      select("Synthetic hearing one");

      fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));

      const marking = await screen.findByRole("button", { name: "Marking..." });
      expect(marking.hasAttribute("disabled")).toBe(true);
      expect(
        screen
          .getByRole("button", { name: "Delete selected" })
          .hasAttribute("disabled")
      ).toBe(true);
      await act(async () => finish());
      expect(
        await screen.findByRole("button", { name: "Mark as done" })
      ).toBeTruthy();
    });

    it("deletes every selected recording after asking, and says how many", async () => {
      renderList();
      select("Synthetic hearing one");
      select("Synthetic hearing three");

      fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(dialog.textContent).toContain(
        "This will permanently delete 2 selected recording(s)."
      );
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledExactlyOnceWith(
          "Deleted 2 recording(s)"
        )
      );
      expect(mockTranscripts.deleteTranscription.mock.calls).toEqual([
        ["r1"],
        ["r3"],
      ]);
      expect(vi.mocked(track).mock.calls).toEqual([
        ["deleted_transcript", { transcriptId: "r1" }],
        ["deleted_transcript", { transcriptId: "r3" }],
      ]);
    });

    it("says so when deleting the selected recordings fails", async () => {
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const failure = new Error("Refused");
      mockTranscripts.deleteTranscription.mockRejectedValue(failure);
      renderList();
      select("Synthetic hearing two");

      fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
      fireEvent.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Delete",
        })
      );

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(
          "Failed to delete selected recordings"
        )
      );
      expect(toast.success).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        "Error deleting transcripts:",
        failure
      );
    });
  });
});
