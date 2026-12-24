import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneH1,
} from "../a11y/structure";

// DIAAT-548a: the Hearings list page. The data layer (the two sources, the
// list model, the list state rules) has its own tests; here the sources are a
// fixture and the list state is the real hook.

// ─── mocks ────────────────────────────────────────────────────────────────────

let permissions = new Set<string>([
  "app.access",
  "dictation.use",
  "recording.own",
]);
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => permissions.has(p) }),
}));

let hasHearingRecordings = true;
let jurisdictionName: string | null = "Immigration and Asylum Chamber";
let columnTitle = "Title";
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: jurisdictionName ? { name: jurisdictionName } : null,
    hasHearingRecordings,
    wording: (key: string) =>
      key === "records.column_title" ? columnTitle : key,
  }),
}));

let dictationEnabled = true;
let flags = new Set<string>();
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => dictationEnabled,
  useRedesignFlag: (name: string) => flags.has(name),
  // The link helpers read it (hearing_workspace, D18): a flag name in `flags`, off by default.
  useHearingWorkspace: () => flags.has("hearing_workspace"),
}));

const refreshList = vi.fn(async () => undefined);
let listState: {
  items: unknown[];
  loading: boolean;
  sources: { dictation: string; recording: string };
  fullVocabulary?: boolean;
};
vi.mock("@/lib/hearings/use-hearing-list", () => ({
  useHearingList: () => ({ ...listState, refresh: refreshList }),
}));

const push = vi.fn();
const replace = vi.fn();
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => "/hearings",
  useSearchParams: () => new URLSearchParams(query),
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

const announce = vi.hoisted(() => vi.fn());
vi.mock("@/lib/announce", () => ({ announce }));

// The row menu (hearings-6) reads the transcripts provider's actions.
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    renameTranscription: vi.fn(),
    refreshMetadata: vi.fn(),
  }),
}));

const openMeeting = vi.fn();
vi.mock("@/components/hearings/use-transcript-preview", () => ({
  useTranscriptPreview: () => ({
    openMeeting,
    sheetProps: { meeting: null },
  }),
}));
vi.mock("@/components/meetings-table/transcript-sheet", () => ({
  TranscriptSheet: () => <div data-testid="transcript-sheet" />,
}));

vi.mock("@/components/audio/upload/backup-recovery", () => ({
  default: ({ onRetryUpload }: { onRetryUpload: (b: unknown) => void }) => (
    <button
      type="button"
      data-testid="backup-recovery"
      onClick={() => onRetryUpload({ id: "b1" })}
    >
      Recover recordings
    </button>
  ),
}));
vi.mock("@/components/audio/upload/backup-uploader", () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <button type="button" data-testid="backup-uploader" onClick={onClose}>
      Close uploader
    </button>
  ),
}));

import { HearingsPage } from "@/components/hearings/hearings-page";
import type { HearingListItem } from "@/lib/hearings/types";

// ─── fixtures ─────────────────────────────────────────────────────────────────

function hearing(
  key: string,
  over: Partial<HearingListItem> = {}
): HearingListItem {
  const [source, id] = key.split(":") as [HearingListItem["source"], string];
  return {
    key,
    source,
    id,
    reference: `Ref ${id}`,
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: "2026-12-09T11:55:00Z",
    recording: source === "recording" ? { state: "ready" } : { state: "none" },
    notes: { words: null, present: source === "dictation" },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open:
      source === "recording"
        ? { kind: "href", href: `/recording/jobs/${id}` }
        : { kind: "sheet" },
    can: { rename: false, download: false, markIssued: false, delete: false },
    ...(source === "dictation"
      ? {
          meeting: {
            id,
            title: `Ref ${id}`,
            source: { id, title: `Ref ${id}` },
          } as HearingListItem["meeting"],
        }
      : {}),
    ...over,
  };
}

// Eight hearings: two pages of five. Newest hearing date first by default.
const EIGHT = [
  hearing("dictation:d1", {
    reference: "Smith v SSHD",
    hearingTypes: ["Face to face"],
    date: "2026-12-09",
    dateLabel: "Today at 10:00 AM",
  }),
  hearing("recording:r1", {
    reference: "HU/00001/2026",
    date: "2026-12-09",
    dateLabel: "9 Dec 2026",
    status: "transcribing",
    recording: { state: "processing", progress: 40 },
  }),
  hearing("dictation:d2", {
    reference: "Jones v SSHD",
    hearingTypes: ["Case management"],
    date: "2026-12-08",
    dateLabel: "Yesterday at 3:00 PM",
    status: "issued",
    decision: { state: "issued", hasDocument: true },
  }),
  hearing("recording:r2", {
    reference: "PA/00002/2026",
    date: "2026-12-05",
    dateLabel: "5 Dec 2026",
    status: "attention",
    recording: { state: "failed", days: 3, daysComplete: 2, daysFailed: 1 },
    failureNote: "1 of 3 days failed",
  }),
  hearing("recording:r3", {
    reference: "EA/00003/2026",
    date: "2026-12-04",
    dateLabel: "4 Dec 2026",
  }),
  hearing("recording:r4", {
    reference: "HU/00004/2026",
    date: "2026-12-03",
    dateLabel: "3 Dec 2026",
  }),
  hearing("dictation:d3", {
    reference: "Brown v SSHD",
    hearingTypes: ["Face to face"],
    date: "2026-12-02",
    dateLabel: "2 days ago at 9:00 AM",
  }),
  hearing("recording:r5", {
    reference: "HU/00005/2026",
    date: "2026-11-20",
    dateLabel: "20 Nov 2026",
  }),
];

function load(
  items: HearingListItem[],
  sources: { dictation: string; recording: string } = {
    dictation: "ok",
    recording: "ok",
  },
  loading = false
) {
  listState = { items, loading, sources };
}

function rowRefs(): string[] {
  const body = document.querySelector("tbody");
  return [...(body?.querySelectorAll("tr") ?? [])].map(
    (row) =>
      within(row as HTMLElement).getAllByRole(
        row.querySelector("a[href]") ? "link" : "button"
      )[0].textContent ?? ""
  );
}

beforeEach(() => {
  permissions = new Set(["app.access", "dictation.use", "recording.own"]);
  hasHearingRecordings = true;
  jurisdictionName = "Immigration and Asylum Chamber";
  columnTitle = "Title";
  dictationEnabled = true;
  flags = new Set();
  query = "";
  load(EIGHT);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  push.mockReset();
  replace.mockReset();
  track.mockReset();
  openMeeting.mockReset();
  refreshList.mockClear();
  announce.mockClear();
});

// ─── structure and rows ──────────────────────────────────────────────────────

describe("the page and its rows", () => {
  it("shows dictations and recordings in one list as separate rows", () => {
    const { container } = render(<HearingsPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Hearings" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Every hearing in one place, with its recording, your notes and the decision."
      )
    ).toBeTruthy();
    expect(screen.getByText("Immigration and Asylum Chamber")).toBeTruthy();
    // Newest first, five a page: both sources, never merged.
    // (The same day ties on the key, latest first.)
    expect(rowRefs()).toEqual([
      "HU/00001/2026",
      "Smith v SSHD",
      "Jones v SSHD",
      "PA/00002/2026",
      "EA/00003/2026",
    ]);
    expectOneH1(container);
    expectNoDuplicateIds(container);
    expectAccessibleNames(container);
  });

  it("has a caption that names the place and the sort, and columns with scope", () => {
    render(<HearingsPage />);
    expect(
      screen.getByRole("table", {
        name: "Your hearings in Immigration and Asylum Chamber, sorted by date",
      })
    ).toBeTruthy();
    const heads = screen.getAllByRole("columnheader");
    expect(heads.every((th) => th.getAttribute("scope") === "col")).toBe(true);
    expect(
      heads.map((th) => th.textContent?.replace(/[↑↓↕\s]+$/, "").trim())
    ).toEqual([
      "",
      "Case reference",
      "Date",
      "Recording, notes, decision",
      "Status",
      "Actions",
    ]);
  });

  it("calls the reference what the jurisdiction calls it", () => {
    columnTitle = "Appeal number";
    render(<HearingsPage />);
    expect(
      screen.getByRole("columnheader", { name: /Appeal number/ })
    ).toBeTruthy();
    expect(
      screen.getByRole("searchbox", {
        name: "Search hearings by appeal number or date",
      })
    ).toBeTruthy();
  });

  it("uses only the new status words and none of the old ones", () => {
    render(<HearingsPage />);
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/\b(Done|Completed|Processing|Failed|Pending)\b/);
    expect(
      screen.getAllByText("Draft", { exact: false }).length
    ).toBeGreaterThan(0);
    expect(text).toContain("Transcribing");
    expect(text).toContain("Needs attention");
    expect(text).toContain("Issued");
  });

  it("shows a failure as text under the badge, and 'Updated' under the status", () => {
    render(<HearingsPage />);
    expect(screen.getByText("1 of 3 days failed")).toBeTruthy();
    expect(screen.getAllByText("Updated 5 minutes ago").length).toBeGreaterThan(
      0
    );
  });

  it("does not ship the footer lines of the prototype (D39)", () => {
    render(<HearingsPage />);
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("Only you can see your hearings");
    expect(text).not.toContain("Audio is deleted once it has been transcribed");
    expect(text).not.toContain("Party names are hidden");
  });

  it("offers the three-state icons for every row", () => {
    render(<HearingsPage />);
    expect(
      screen.getAllByRole("group", { name: "Recording, notes, decision" })
    ).toHaveLength(5);
  });

  it("opens a dictation as the preview sheet, from its button", () => {
    render(<HearingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Smith v SSHD" }));
    expect(openMeeting).toHaveBeenCalledWith(
      expect.objectContaining({ id: "d1" })
    );
    expect(push).not.toHaveBeenCalled();
  });

  it("opens a recording by its link", () => {
    render(<HearingsPage />);
    expect(
      screen.getByRole("link", { name: "HU/00001/2026" }).getAttribute("href")
    ).toBe("/recording/jobs/r1");
  });
});

// ─── loading ─────────────────────────────────────────────────────────────────

describe("loading", () => {
  it("shows a status and skeletons while a source loads, and no table", () => {
    load([], { dictation: "ok", recording: "ok" }, true);
    render(<HearingsPage />);
    // One list status region says it; the skeletons are `aria-busy` but are not
    // a live region (`aria-busy` on a status holds its announcements back).
    expect(screen.getByTestId("list-status").textContent).toBe(
      "Loading your hearings"
    );
    expect(screen.getByTestId("list-status").getAttribute("role")).toBe(
      "status"
    );
    const busy = document.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
    expect(busy?.getAttribute("role")).toBeNull();
    expect(busy?.closest("[role=status]")).toBeNull();
    expect(busy?.querySelector("[role=status]")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("No hearings yet")).toBeNull();
  });
});

// ─── search and filters ──────────────────────────────────────────────────────

describe("search", () => {
  it("narrows the rows and announces the count once, after the typing stops", () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    render(<HearingsPage />);
    const status = () =>
      screen
        .getAllByRole("status")
        .map((el) => el.textContent)
        .find((text) => /hearings? shown/.test(text ?? ""));
    expect(status()).toBe("8 hearings shown");

    const box = screen.getByRole("searchbox", {
      name: "Search hearings by case reference or date",
    });
    fireEvent.change(box, { target: { value: "H" } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.change(box, { target: { value: "HU/0000" } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    // Still the old announcement: the text has not been still for 500 ms.
    expect(status()).toBe("8 hearings shown");
    expect(rowRefs()).toEqual([
      "HU/00001/2026",
      "HU/00004/2026",
      "HU/00005/2026",
    ]);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(status()).toBe("3 hearings shown, filtered");
  });

  it("finds a dictation by its title and a recording by its file name", () => {
    load([
      hearing("dictation:d1", { reference: "Smith v SSHD" }),
      hearing("recording:r1", {
        reference: "HU/00001/2026",
        audioFileNames: ["hearing-final.mp3"],
      }),
    ]);
    render(<HearingsPage />);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "final.mp3" },
    });
    expect(rowRefs()).toEqual(["HU/00001/2026"]);
  });
});

describe("the status and date controls", () => {
  it("filters by status, and the pressed segment keeps focus", () => {
    render(<HearingsPage />);
    const group = screen.getByRole("group", { name: "Status" });
    const issued = within(group).getByRole("button", { name: /^Issued/ });
    issued.focus();
    fireEvent.click(issued);

    expect(issued.getAttribute("aria-pressed")).toBe("true");
    expect(
      within(group)
        .getByRole("button", { name: /^All/ })
        .getAttribute("aria-pressed")
    ).toBe("false");
    expect(rowRefs()).toEqual(["Jones v SSHD"]);
    expect(document.activeElement).toBe(issued);
  });

  it("shows counts in the segments, and no 'Ready to issue' while it would be 0 (Phase 1)", () => {
    render(<HearingsPage />);
    const group = screen.getByRole("group", { name: "Status" });
    expect(within(group).getByRole("button", { name: "All 8" })).toBeTruthy();
    expect(
      within(group).getByRole("button", { name: "In progress 7" })
    ).toBeTruthy();
    expect(
      within(group).getByRole("button", { name: "Issued 1" })
    ).toBeTruthy();
    expect(
      within(group).queryByRole("button", { name: /Ready to issue/ })
    ).toBeNull();
  });

  it("offers the 'Ready to issue' segment, with its count, when the rows come from the summary API (Phase 2)", () => {
    listState = {
      ...listState,
      fullVocabulary: true,
      items: [
        hearing("recording:r1", {
          reference: "HU/00001/2026",
          status: "ready",
          decision: { state: "ready", hasDocument: false },
        }),
        hearing("recording:r2", { reference: "PA/00002/2026" }),
      ],
    };
    render(<HearingsPage />);
    const group = screen.getByRole("group", { name: "Status" });
    expect(
      within(group).getByRole("button", { name: "Ready to issue 1" })
    ).toBeTruthy();
    fireEvent.click(
      within(group).getByRole("button", { name: "Ready to issue 1" })
    );
    expect(rowRefs()).toEqual(["HU/00001/2026"]);
  });

  it.each([
    ["Today", ["HU/00001/2026", "Smith v SSHD"]],
    [
      "Last 7 days",
      [
        "HU/00001/2026",
        "Smith v SSHD",
        "Jones v SSHD",
        "PA/00002/2026",
        "EA/00003/2026",
      ],
    ],
  ])("the %s chip filters by London day, and keeps focus", (label, expected) => {
    render(<HearingsPage />);
    const chip = within(
      screen.getByRole("group", { name: "Hearing date" })
    ).getByRole("button", { name: label });
    chip.focus();
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(rowRefs()).toEqual(expected);
    expect(document.activeElement).toBe(chip);
  });

  it("'Pick a date' shows a labelled date input and filters to that day", () => {
    render(<HearingsPage />);
    expect(screen.queryByLabelText("Date")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pick a date" }));
    const input = screen.getByLabelText("Date") as HTMLInputElement;
    expect(input.type).toBe("date");
    fireEvent.change(input, { target: { value: "2026-12-05" } });
    expect(rowRefs()).toEqual(["PA/00002/2026"]);
  });

  it("filters by hearing type from the select, which is named and has an 'all' option", () => {
    render(<HearingsPage />);
    const select = screen.getByLabelText("Hearing type") as HTMLSelectElement;
    expect(
      within(select).getByRole("option", { name: "All hearing types" })
    ).toBeTruthy();
    fireEvent.change(select, { target: { value: "Face to face" } });
    expect(rowRefs()).toEqual(["Smith v SSHD", "Brown v SSHD"]);
  });

  it("has no type select when no hearing has a type", () => {
    load([hearing("recording:r1"), hearing("recording:r2")]);
    render(<HearingsPage />);
    expect(screen.queryByLabelText("Hearing type")).toBeNull();
  });

  it("offers 'Reset filters' only while a filter is active, and it clears them all", () => {
    render(<HearingsPage />);
    expect(screen.queryByRole("button", { name: "Reset filters" })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "zzz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    // The empty state has its own button as well as the filter row's.
    expect(
      screen.getAllByRole("button", { name: "Reset filters" })
    ).toHaveLength(2);

    fireEvent.click(
      screen.getAllByRole("button", { name: "Reset filters" })[0]
    );
    expect(screen.queryByRole("button", { name: "Reset filters" })).toBeNull();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(
      screen
        .getByRole("button", { name: "Any date" })
        .getAttribute("aria-pressed")
    ).toBe("true");
    expect(rowRefs()).toHaveLength(5);
  });
});

describe("the Source select and the ?type= address", () => {
  it("is offered only when both kinds are there", () => {
    load([hearing("recording:r1"), hearing("recording:r2")]);
    render(<HearingsPage />);
    expect(screen.queryByLabelText("Source")).toBeNull();
  });

  it("filters, and writes the choice back to the address without a history entry", () => {
    render(<HearingsPage />);
    fireEvent.change(screen.getByLabelText("Source"), {
      target: { value: "recording" },
    });
    expect(rowRefs().every((ref) => /\/0000\d\/2026$/.test(ref))).toBe(true);
    expect(replace).toHaveBeenCalledWith("/hearings?type=recording");

    fireEvent.change(screen.getByLabelText("Source"), {
      target: { value: "all" },
    });
    expect(replace).toHaveBeenLastCalledWith("/hearings");
  });

  it("opens with the Source select on Recordings for ?type=recording", () => {
    query = "type=recording";
    render(<HearingsPage />);
    expect((screen.getByLabelText("Source") as HTMLSelectElement).value).toBe(
      "recording"
    );
    expect(rowRefs().some((ref) => ref === "Smith v SSHD")).toBe(false);
  });

  it("opens on Dictations for ?type=dictation, and ignores anything else", () => {
    query = "type=dictation";
    const { unmount } = render(<HearingsPage />);
    expect((screen.getByLabelText("Source") as HTMLSelectElement).value).toBe(
      "dictation"
    );
    unmount();
    query = "type=whatever";
    render(<HearingsPage />);
    expect((screen.getByLabelText("Source") as HTMLSelectElement).value).toBe(
      "all"
    );
  });
});

// ─── sort and pager ──────────────────────────────────────────────────────────

describe("sorting", () => {
  it("puts aria-sort on the three sortable headers and follows the sort", () => {
    render(<HearingsPage />);
    const th = (name: RegExp) => screen.getByRole("columnheader", { name });
    expect(th(/^Date/).getAttribute("aria-sort")).toBe("descending");
    expect(th(/^Case reference/).getAttribute("aria-sort")).toBe("none");
    expect(th(/^Status/).getAttribute("aria-sort")).toBe("none");

    const button = within(th(/^Case reference/)).getByRole("button");
    button.focus();
    fireEvent.click(button);
    expect(th(/^Case reference/).getAttribute("aria-sort")).toBe("descending");
    expect(th(/^Date/).getAttribute("aria-sort")).toBe("none");
    expect(document.activeElement).toBe(button);

    fireEvent.click(button);
    expect(th(/^Case reference/).getAttribute("aria-sort")).toBe("ascending");
    expect(
      screen.getByRole("table").querySelector("caption")?.textContent
    ).toContain("sorted by case reference");
  });

  it("announces each change of sort politely, not on first render, and adds no sort option", () => {
    render(<HearingsPage />);
    expect(announce).not.toHaveBeenCalled();
    const th = (name: RegExp) => screen.getByRole("columnheader", { name });
    const reference = within(th(/^Case reference/)).getByRole("button");
    fireEvent.click(reference);
    expect(announce).toHaveBeenLastCalledWith(
      "Sorted by case reference, descending"
    );
    fireEvent.click(reference);
    expect(announce).toHaveBeenLastCalledWith(
      "Sorted by case reference, ascending"
    );
    fireEvent.click(within(th(/^Status/)).getByRole("button"));
    expect(announce).toHaveBeenLastCalledWith("Sorted by status, descending");
    fireEvent.click(within(th(/^Date/)).getByRole("button"));
    expect(announce).toHaveBeenLastCalledWith("Sorted by date, descending");
    expect(announce).toHaveBeenCalledTimes(4);
  });

  it("hides the sort arrow from assistive technology", () => {
    render(<HearingsPage />);
    const glyphs = screen
      .getAllByRole("columnheader")
      .flatMap((th) => [...th.querySelectorAll("button > svg")]);
    expect(glyphs).toHaveLength(3);
    expect(glyphs.every((g) => g.getAttribute("aria-hidden") === "true")).toBe(
      true
    );
  });
});

describe("the kit controls", () => {
  it("uses the kit Segmented for Status and Hearing date", () => {
    render(<HearingsPage />);
    for (const name of ["Status", "Hearing date"]) {
      const group = screen.getByRole("group", { name });
      expect(group.getAttribute("data-slot")).toBe("segmented");
    }
    expect(
      screen.getByRole("button", { name: "All 8" }).getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("uses the kit's wrapper and row headers for the table", () => {
    render(<HearingsPage />);
    expect(document.querySelector('[data-slot="table-wrap"]')).not.toBeNull();
    expect(screen.getAllByRole("rowheader")).toHaveLength(rowRefs().length);
  });
});

describe("the pager", () => {
  it("moves between pages, is disabled at the ends and moves focus to the h1", () => {
    render(<HearingsPage />);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(screen.getByText("Page 1 of 2 (8 hearings)")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "First page" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    const next = screen.getByRole("button", { name: "Next" });
    next.focus();
    fireEvent.click(next);

    expect(screen.getByText("Page 2 of 2 (8 hearings)")).toBeTruthy();
    expect(rowRefs()).toEqual([
      "HU/00004/2026",
      "Brown v SSHD",
      "HU/00005/2026",
    ]);
    expect(document.activeElement).toBe(h1);
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Last page" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "First page" }));
    expect(screen.getByText("Page 1 of 2 (8 hearings)")).toBeTruthy();
    expect(document.activeElement).toBe(h1);
    fireEvent.click(screen.getByRole("button", { name: "Last page" }));
    expect(screen.getByText("Page 2 of 2 (8 hearings)")).toBeTruthy();
  });

  it("is '{n} of {m} hearings' with one page", () => {
    load(EIGHT.slice(0, 3));
    render(<HearingsPage />);
    expect(screen.getByText("3 of 3 hearings")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
  });

  it("h1 is focusable but not a tab stop", () => {
    render(<HearingsPage />);
    expect(
      screen.getByRole("heading", { level: 1 }).getAttribute("tabindex")
    ).toBe("-1");
  });
});

// ─── empty states ────────────────────────────────────────────────────────────

describe("empty states", () => {
  it("says there are no hearings yet, and offers to dictate (Phase 1)", () => {
    load([]);
    render(<HearingsPage />);
    expect(
      screen.getByRole("heading", { level: 2, name: "No hearings yet" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Dictate a decision or upload a recording to create your first hearing."
      )
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset filters" })).toBeNull();

    // The empty state's own action, as well as the header's.
    const buttons = screen.getAllByRole("button", {
      name: "Dictate a decision",
    });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(push).toHaveBeenCalledWith("/record?mode=mic");
  });

  it("with hearing_workspace on, Dictate a decision goes straight to the workspace's draft", () => {
    flags = new Set(["hearing_workspace"]);
    load([]);
    render(<HearingsPage />);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Dictate a decision" })[0]
    );
    expect(push).toHaveBeenCalledWith("/hearing/current/notes");
  });

  it("offers only what the role can do, and has no empty actions row", () => {
    load([]);
    permissions = new Set(["app.access", "recording.own"]);
    const first = render(<HearingsPage />);
    expect(
      screen.getByText("Upload a recording to create your first hearing.")
    ).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: "Add a recording" })
    ).toHaveLength(2);
    first.unmount();

    permissions = new Set(["app.access", "dictation.use"]);
    const second = render(<HearingsPage />);
    expect(
      screen.getByText("Dictate a decision to create your first hearing.")
    ).toBeTruthy();
    second.unmount();

    permissions = new Set(["app.access"]);
    const { container } = render(<HearingsPage />);
    expect(
      screen.getByText("Hearings you create will appear here.")
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Dictate a decision" })
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Add a recording" })).toBeNull();
    expect(container.querySelector(".justify-center.gap-2")).toBeNull();
  });

  it("offers New hearing instead with redesign_new_hearing on", () => {
    flags = new Set([
      "redesign_new_hearing",
      "hearing_records",
      "hearing_workspace",
    ]);
    load([]);
    render(<HearingsPage />);
    expect(
      screen.queryByRole("button", { name: "Dictate a decision" })
    ).toBeNull();
    const links = screen.getAllByRole("link", { name: "New hearing" });
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute("href")).toBe("/hearings/new");
  });

  it.each([
    "redesign_new_hearing",
    "hearing_records",
    "hearing_workspace",
  ])("keeps Dictate a decision, and no New hearing, with only %s missing", (missing) => {
    flags = new Set([
      "redesign_new_hearing",
      "hearing_records",
      "hearing_workspace",
    ]);
    flags.delete(missing);
    load([]);
    render(<HearingsPage />);
    expect(screen.queryByRole("link", { name: "New hearing" })).toBeNull();
    expect(
      screen.getAllByRole("button", { name: "Dictate a decision" }).length
    ).toBeGreaterThan(0);
  });

  it("says nothing matches, and offers Reset filters", () => {
    render(<HearingsPage />);
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "nothing like this" },
    });
    expect(
      screen.getByRole("heading", { level: 2, name: "No hearings match" })
    ).toBeTruthy();
    expect(
      screen.getByText("Try a different search, or reset the filters.")
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("No hearings yet")).toBeNull();
  });
});

// ─── header actions ──────────────────────────────────────────────────────────

describe("the header actions", () => {
  it("'Dictate a decision' keeps the analytics event and goes to the recorder", () => {
    render(<HearingsPage />);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Dictate a decision" })[0]
    );
    expect(track).toHaveBeenCalledWith("start_new_recording_clicked", {
      mode: "mic",
    });
    expect(push).toHaveBeenCalledWith("/record?mode=mic");
  });

  it("'Add a recording' goes to the live /recording page until redesign_add_recording is on (P-19)", () => {
    render(<HearingsPage />);
    expect(
      screen.getByRole("link", { name: "Add a recording" }).getAttribute("href")
    ).toBe("/recording");
  });

  it("'Add a recording' goes to the new page with redesign_add_recording on", () => {
    flags = new Set(["redesign_add_recording"]);
    render(<HearingsPage />);
    expect(
      screen.getByRole("link", { name: "Add a recording" }).getAttribute("href")
    ).toBe("/hearings/add-recording");
  });

  it("has no 'Dictate a decision' for a role that only records", () => {
    permissions = new Set(["app.access", "recording.own"]);
    render(<HearingsPage />);
    expect(
      screen.queryByRole("button", { name: "Dictate a decision" })
    ).toBeNull();
    expect(screen.getByRole("link", { name: "Add a recording" })).toBeTruthy();
  });

  it("has no 'Add a recording' for a role that only dictates", () => {
    permissions = new Set(["app.access", "dictation.use"]);
    render(<HearingsPage />);
    expect(screen.queryByRole("link", { name: "Add a recording" })).toBeNull();
    expect(
      screen.getAllByRole("button", { name: "Dictate a decision" })
    ).toHaveLength(1);
  });

  it("hides 'Dictate a decision' while dictation is switched off", () => {
    dictationEnabled = false;
    render(<HearingsPage />);
    expect(
      screen.queryByRole("button", { name: "Dictate a decision" })
    ).toBeNull();
  });

  it("hides 'Add a recording' where the jurisdiction has no recordings", () => {
    hasHearingRecordings = false;
    render(<HearingsPage />);
    expect(screen.queryByRole("link", { name: "Add a recording" })).toBeNull();
  });
});

// ─── notices for a source that is not there ──────────────────────────────────

describe("source notices", () => {
  it("says why dictations are not shown when dictation is switched off", () => {
    dictationEnabled = false;
    load(
      EIGHT.filter((h) => h.source === "recording"),
      {
        dictation: "off",
        recording: "ok",
      }
    );
    render(<HearingsPage />);
    const fact = screen.getByText(
      "Dictations aren't shown because dictation is switched off."
    );
    // The kit Notice: an icon (never colour alone) and the amber variant.
    expect(
      fact.closest('[data-slot="notice"]')?.getAttribute("data-variant")
    ).toBe("amber");
    // The live banner's wording, about a dictation page, is not used.
    expect(document.body.textContent).not.toContain("stays on this page");
    expect(rowRefs().length).toBeGreaterThan(0);
  });

  it("says recordings are not used in this jurisdiction", () => {
    hasHearingRecordings = false;
    load(
      EIGHT.filter((h) => h.source === "dictation"),
      {
        dictation: "ok",
        recording: "off",
      }
    );
    render(<HearingsPage />);
    expect(
      screen.getByText(
        "Recordings aren't used in Immigration and Asylum Chamber."
      )
    ).toBeTruthy();
  });

  it("shows the rows of the other source and a failure alert with Try again when one fetch failed", () => {
    load(
      EIGHT.filter((h) => h.source === "dictation"),
      {
        dictation: "ok",
        recording: "error",
      }
    );
    render(<HearingsPage />);
    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("data-slot")).toBe("notice");
    expect(alert.textContent).toContain(
      "We couldn't load your recordings. Try again."
    );
    expect(rowRefs()).toHaveLength(3);
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(refreshList).toHaveBeenCalledTimes(1);
  });

  it("has no notice for a source the role does not have", () => {
    load(
      EIGHT.filter((h) => h.source === "recording"),
      {
        dictation: "unused",
        recording: "ok",
      }
    );
    render(<HearingsPage />);
    expect(screen.queryByTestId("source-notices")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

// ─── backups ─────────────────────────────────────────────────────────────────

describe("recover recordings (parity P-3)", () => {
  it("is below the list while dictation is on", () => {
    render(<HearingsPage />);
    const backup = screen.getByTestId("backup-recovery");
    const table = screen.getByRole("table");
    expect(
      table.compareDocumentPosition(backup) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("is also there when the list is empty", () => {
    load([]);
    render(<HearingsPage />);
    expect(screen.getByTestId("backup-recovery")).toBeTruthy();
  });

  it("is not offered while dictation is off: the re-upload would be refused", () => {
    dictationEnabled = false;
    render(<HearingsPage />);
    expect(screen.queryByTestId("backup-recovery")).toBeNull();
  });

  it("is not offered to a role that cannot dictate", () => {
    permissions = new Set(["app.access", "recording.own"]);
    render(<HearingsPage />);
    expect(screen.queryByTestId("backup-recovery")).toBeNull();
  });

  it("swaps the page for the uploader on retry, and back on close", () => {
    render(<HearingsPage />);
    fireEvent.click(screen.getByTestId("backup-recovery"));
    expect(screen.getByTestId("backup-uploader")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(screen.getByTestId("backup-uploader"));
    expect(screen.getByRole("table")).toBeTruthy();
  });
});

// ─── row menu (DIAAT-548b; the menu has its own tests) ───────────────────────

describe("the row menu on the page", () => {
  it("gives every row an actions button named after its reference", () => {
    render(<HearingsPage />);
    const buttons = screen.getAllByRole("button", { name: /^Actions for / });
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(
      rowRefs().map((ref) => `Actions for ${ref}`)
    );
  });

  it("opens a dictation's preview sheet from its menu", async () => {
    const user = userEvent.setup();
    render(<HearingsPage />);
    await user.click(
      screen.getByRole("button", { name: "Actions for Smith v SSHD" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Open" }));
    expect(openMeeting).toHaveBeenCalledTimes(1);
    expect(openMeeting.mock.calls[0][0]).toMatchObject({ id: "d1" });
  });

  it("has a live region of its own for the text of the menu's toasts", () => {
    render(<HearingsPage />);
    expect(screen.getByTestId("row-action-status").getAttribute("role")).toBe(
      "status"
    );
  });
});
