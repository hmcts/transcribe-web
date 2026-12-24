import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";
import { expectAlsoOnPage } from "./toast-content-on-page";

// DIAAT-548b, hearings-7: the selection bar and the bulk Mark as issued /
// not issued on the Hearings page. The list state rules have their own tests;
// here the page is real, the sources are a fixture, the database calls are
// mocked, and the toasts are the real store (read back with toastStore).

// ─── mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (p: string) =>
      ["app.access", "dictation.use", "recording.own"].includes(p),
  }),
}));
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { name: "Immigration and Asylum Chamber" },
    hasHearingRecordings: true,
    wording: (key: string) => (key === "records.column_title" ? "Title" : key),
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => true,
  useRedesignFlag: () => false,
  useHearingWorkspace: () => false,
}));

const refreshList = vi.hoisted(() => vi.fn(async () => undefined));
let listItems: unknown[] = [];
vi.mock("@/lib/hearings/use-hearing-list", () => ({
  useHearingList: () => ({
    items: listItems,
    loading: false,
    sources: { dictation: "ok", recording: "ok" },
    refresh: refreshList,
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/hearings",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ track }));

const addTagStrict = vi.hoisted(() => vi.fn());
const removeTag = vi.hoisted(() => vi.fn());
const deleteStrict = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database", () => ({
  addTagToTranscriptionStrict: addTagStrict,
  removeTagFromTranscription: removeTag,
  deleteTranscriptionStrict: deleteStrict,
}));
vi.mock("@/lib/recording/browser-fetch", () => ({
  recordingFetch: vi.fn(),
}));

const getDecision = vi.hoisted(() => vi.fn());
const setDecisionStatus = vi.hoisted(() => vi.fn());
vi.mock("@/lib/decision/api", () => ({ getDecision, setDecisionStatus }));

const refreshMetadata = vi.hoisted(() => vi.fn());
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    renameTranscription: vi.fn(),
    refreshMetadata,
  }),
}));
vi.mock("@/components/hearings/use-transcript-preview", () => ({
  useTranscriptPreview: () => ({
    openMeeting: vi.fn(),
    sheetProps: { meeting: null },
  }),
}));
vi.mock("@/components/meetings-table/transcript-sheet", () => ({
  TranscriptSheet: () => null,
}));
vi.mock("@/components/audio/upload/backup-recovery", () => ({
  default: () => null,
}));
vi.mock("@/components/audio/upload/backup-uploader", () => ({
  default: () => null,
}));

import { HearingsPage } from "@/components/hearings/hearings-page";
import { DecisionError } from "@/lib/decision/errors";
import type { HearingListItem } from "@/lib/hearings/types";
import { toastStore } from "@/lib/toast";

// ─── fixtures ─────────────────────────────────────────────────────────────────

function dictation(
  id: string,
  reference: string,
  isDone = false,
  date = "2026-12-09"
): HearingListItem {
  return {
    key: `dictation:${id}`,
    source: "dictation",
    id,
    reference,
    hearingTypes: [],
    date,
    dateLabel: "9 Dec 2026",
    updatedAt: null,
    recording: { state: "none" },
    notes: { words: null, present: true },
    decision: { state: isDone ? "issued" : "none", hasDocument: false },
    status: isDone ? "issued" : "draft",
    meeting: {
      id,
      title: reference,
      isDone,
      source: { id, title: reference },
    } as HearingListItem["meeting"],
    open: { kind: "sheet" },
    can: { rename: true, download: false, markIssued: true, delete: true },
  };
}

function recording(
  id: string,
  reference: string,
  date = "2026-12-08"
): HearingListItem {
  return {
    key: `recording:${id}`,
    source: "recording",
    id,
    reference,
    hearingTypes: [],
    date,
    dateLabel: "8 Dec 2026",
    updatedAt: null,
    recording: { state: "ready", days: 3 },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "href", href: `/recording/jobs/${id}` },
    can: { rename: false, download: false, markIssued: false, delete: true },
  };
}

const ITEMS = () => [
  dictation("d1", "Smith v SSHD", false, "2026-12-09"),
  dictation("d2", "Jones v SSHD", true, "2026-12-08"),
  dictation("d3", "Brown v SSHD", false, "2026-12-07"),
  recording("r1", "HU/00001/2026", "2026-12-06"),
  recording("r2", "PA/00002/2026", "2026-12-05"),
  dictation("d4", "Page2 v SSHD", false, "2026-11-01"),
  dictation("d5", "Page2b v SSHD", false, "2026-10-01"),
];

function setup(items: HearingListItem[] = ITEMS()) {
  listItems = items;
  const user = userEvent.setup();
  const view = render(<HearingsPage />);
  return { user, ...view };
}

const box = (reference: string) =>
  screen.getByRole("checkbox", { name: `Select ${reference}` });
const bar = () => screen.queryByRole("region", { name: "Selected hearings" });
const toasts = () => toastStore.getSnapshot();

beforeEach(() => {
  refreshMetadata.mockResolvedValue(undefined);
  addTagStrict.mockResolvedValue({ id: "tag" });
  removeTag.mockResolvedValue(undefined);
  toastStore.reset();
});

afterEach(() => {
  vi.resetAllMocks();
  refreshList.mockResolvedValue(undefined);
});

// ─── the bar ──────────────────────────────────────────────────────────────────

describe("the selection bar", () => {
  it("is not there until a row is selected, and goes when the selection does", async () => {
    const { user } = setup();
    expect(bar()).toBeNull();
    await user.click(box("Smith v SSHD"));
    const region = bar();
    expect(region).not.toBeNull();
    expect(within(region as HTMLElement).getByText("1 selected")).toBeTruthy();
    await user.click(box("Smith v SSHD"));
    expect(bar()).toBeNull();
  });

  it("is a labelled region with the four buttons, Delete in the danger style", async () => {
    const { user, container } = setup();
    await user.click(box("Smith v SSHD"));
    const region = bar() as HTMLElement;
    const names = within(region)
      .getAllByRole("button")
      .map((b) => b.textContent?.trim());
    expect(names).toEqual([
      "Mark as issued",
      "Mark as not issued",
      "Delete…",
      "Clear selection",
    ]);
    // Not a live region: the page's status line says "n selected".
    expect(region.getAttribute("aria-live")).toBeNull();
    expect(region.getAttribute("role")).toBe("region");
    expectAccessibleNames(container);
    expectNoDuplicateIds(container);
  });

  it("says how many are selected on the polite status line, and does not move focus", async () => {
    const { user } = setup();
    await user.click(box("Smith v SSHD"));
    await user.click(box("Jones v SSHD"));
    expect(document.activeElement).toBe(box("Jones v SSHD"));
    await waitFor(() =>
      expect(screen.getByTestId("selection-status").textContent).toBe(
        "2 selected"
      )
    );
    expect(screen.getByTestId("selection-status").getAttribute("role")).toBe(
      "status"
    );
  });

  it("the header checkbox selects the current page only", async () => {
    const { user } = setup();
    await user.click(
      screen.getByRole("checkbox", {
        name: "Select all hearings on this page",
      })
    );
    // Seven hearings, five to a page.
    expect(within(bar() as HTMLElement).getByText("5 selected")).toBeTruthy();
  });

  it("Clear selection empties the selection and puts focus on the header checkbox", async () => {
    const { user } = setup();
    await user.click(box("Smith v SSHD"));
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(bar()).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("checkbox", {
          name: "Select all hearings on this page",
        })
      )
    );
  });

  it("clears the selection when a filter changes", async () => {
    const { user } = setup();
    await user.click(box("Smith v SSHD"));
    expect(bar()).not.toBeNull();
    await user.click(screen.getByRole("button", { name: /^Issued/ }));
    expect(bar()).toBeNull();
  });

  it("offers no Mark buttons when only recordings are selected, but still Delete", async () => {
    const { user } = setup();
    await user.click(box("HU/00001/2026"));
    const region = bar() as HTMLElement;
    expect(
      within(region).queryByRole("button", { name: /Mark as/ })
    ).toBeNull();
    expect(
      within(region).getByRole("button", { name: "Delete…" })
    ).toBeTruthy();
  });
});

// ─── bulk mark ────────────────────────────────────────────────────────────────

describe("Mark as issued and Mark as not issued in bulk", () => {
  it("marks the dictations, skips the recording and says so", async () => {
    const { user } = setup();
    await user.click(box("Smith v SSHD"));
    await user.click(box("Brown v SSHD"));
    await user.click(box("HU/00001/2026"));
    await user.click(screen.getByRole("button", { name: "Mark as issued" }));

    expect(addTagStrict).toHaveBeenCalledTimes(2);
    expect(addTagStrict).toHaveBeenCalledWith("d1", "Done");
    expect(addTagStrict).toHaveBeenCalledWith("d3", "Done");
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
    // The live events, one per row, after the call worked.
    expect(track).toHaveBeenCalledWith("marked_transcript_done", {
      transcriptId: "d1",
    });
    expect(track).toHaveBeenCalledWith("marked_transcript_done", {
      transcriptId: "d3",
    });

    const message =
      "2 marked as issued. 1 recording can't be marked as issued yet.";
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toBe(message);
    expect(toasts()[0].kind).toBe("success");
    expectAlsoOnPage(screen, message);
    // Everything worked: the selection is cleared and the bar is gone.
    expect(bar()).toBeNull();
  });

  it("marks as not issued only what is issued", async () => {
    const { user } = setup();
    await user.click(box("Smith v SSHD")); // not issued
    await user.click(box("Jones v SSHD")); // issued
    await user.click(
      screen.getByRole("button", { name: "Mark as not issued" })
    );
    expect(removeTag).toHaveBeenCalledTimes(1);
    expect(removeTag).toHaveBeenCalledWith("d2", "Done");
    expect(addTagStrict).not.toHaveBeenCalled();
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toBe("1 marked as not issued.");
    expect(track).toHaveBeenCalledWith("unmarked_transcript_done", {
      transcriptId: "d2",
    });
  });

  it("says so when every selected hearing is already in that state, and sends nothing", async () => {
    const { user } = setup();
    await user.click(box("Jones v SSHD"));
    await user.click(screen.getByRole("button", { name: "Mark as issued" }));
    expect(addTagStrict).not.toHaveBeenCalled();
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toBe(
      "Selected hearings are already marked as issued."
    );
  });

  it("reports each failure, keeps the failed rows selected and the toast on screen", async () => {
    addTagStrict.mockImplementation(async (id: string) => {
      if (id === "d3") throw new Error("refused");
      return { id: "tag" };
    });
    const { user } = setup();
    await user.click(box("Smith v SSHD"));
    await user.click(box("Brown v SSHD"));
    await user.click(screen.getByRole("button", { name: "Mark as issued" }));

    // Both were tried: a failure on one stops nothing.
    expect(addTagStrict).toHaveBeenCalledTimes(2);
    const message = "1 marked, 1 couldn't be updated: Brown v SSHD.";
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toBe(message);
    expect(toasts()[0].kind).toBe("error");
    // D24: a failure does not time out.
    expect(toasts()[0].duration).toBe(Number.POSITIVE_INFINITY);
    expectAlsoOnPage(screen, message);
    // Only the failed row is still selected, and the bar is still there.
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeTruthy();
    expect(
      (box("Brown v SSHD") as HTMLElement).getAttribute("aria-checked")
    ).toBe("true");
    expect(
      (box("Smith v SSHD") as HTMLElement).getAttribute("aria-checked")
    ).toBe("false");
    // The success is counted, the failure is not.
    expect(track).toHaveBeenCalledTimes(1);
    // The list is read again either way.
    expect(refreshMetadata).toHaveBeenCalled();
  });

  it("issues a stored decision through the decision status endpoint and reports decision_not_ready per row (D4)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const storedRow = (id: string, reference: string): HearingListItem => ({
      ...dictation(id, reference),
      decision: {
        state: "draft",
        hasDocument: false,
        source: "decision",
      },
    });
    getDecision.mockImplementation(async (id: string) => ({
      state: id === "s2" ? "draft" : "ready",
      version: 3,
    }));
    setDecisionStatus.mockImplementation(async (id: string) => {
      if (id === "s2") {
        throw new DecisionError({
          status: 409,
          code: "decision_not_ready",
          message: "Not ready",
        });
      }
      return { state: "issued", version: 4 };
    });
    const { user } = setup([
      storedRow("s1", "Stored One"),
      storedRow("s2", "Stored Two"),
      dictation("d1", "Smith v SSHD"),
    ]);
    await user.click(box("Stored One"));
    await user.click(box("Stored Two"));
    await user.click(box("Smith v SSHD"));
    await user.click(screen.getByRole("button", { name: "Mark as issued" }));

    // The stored decisions go through the endpoint with their own version; the plain dictation keeps the tag.
    expect(setDecisionStatus).toHaveBeenCalledWith("s1", "issued", 3);
    expect(setDecisionStatus).toHaveBeenCalledWith("s2", "issued", 3);
    expect(addTagStrict).toHaveBeenCalledTimes(1);
    expect(addTagStrict).toHaveBeenCalledWith("d1", "Done");
    const message = "2 marked, 1 not ready to issue: Stored Two.";
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0].message).toBe(message);
    expect(toasts()[0].kind).toBe("error");
    expectAlsoOnPage(screen, message);
    // Only the refused row stays selected.
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeTruthy();
    expect(
      (box("Stored Two") as HTMLElement).getAttribute("aria-checked")
    ).toBe("true");
  });

  it("ignores a second press while one is running", async () => {
    let release: () => void = () => undefined;
    addTagStrict.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ id: "tag" });
        })
    );
    const { user } = setup();
    await user.click(box("Smith v SSHD"));
    const button = screen.getByRole("button", { name: "Mark as issued" });
    await user.click(button);
    await user.click(button);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(addTagStrict).toHaveBeenCalledTimes(1);
    await act(async () => {
      release();
    });
    await waitFor(() => expect(bar()).toBeNull());
  });
});
