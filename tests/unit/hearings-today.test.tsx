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
  expectAccessibleNames,
  expectNoDuplicateIds,
  expectOneH1,
} from "../a11y/structure";

// DIAAT-552a: Today. The hearing list itself is tested in
// hearings-list-model / hearings-use-hearing-list; here it is a fixture.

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
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: jurisdictionName ? { name: jurisdictionName } : null,
    hasHearingRecordings,
    wording: (key: string) => key,
  }),
}));

let dictationEnabled = true;
let flags = new Set<string>();
let flagsRead = true;
let flagsFailed = false;
const reloadFlags = vi.fn(async () => undefined);
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => dictationEnabled,
  useRedesignFlag: (name: string) => flags.has(name),
  useRuntimeFlags: () => ({
    redesignManageLoaded: flagsRead,
    redesignManageSettled: flagsRead || flagsFailed,
    reload: reloadFlags,
  }),
  // The link helpers read it (hearing_workspace, D18): a flag name in `flags`, off by default.
  useHearingWorkspace: () => flags.has("hearing_workspace"),
  useDecisionTab: () => flags.has("decision_tab"),
}));

const refreshMetadata = vi.fn(async () => undefined);
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ refreshMetadata }),
}));

let email: string | null = "alice.smith@example.test";
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({ user: email ? { email } : null }),
}));

const refreshList = vi.fn(async () => undefined);
let listState: {
  items: unknown[];
  loading: boolean;
  sources: { dictation: string; recording: string };
};
vi.mock("@/lib/hearings/use-hearing-list", () => ({
  useHearingList: () => ({ ...listState, refresh: refreshList }),
}));

const getLiveDraft = vi.fn();
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: (...args: unknown[]) => getLiveDraft(...args),
}));

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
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

vi.mock("@/components/welcome-page", () => ({
  default: () => <div data-testid="welcome-page">Welcome back</div>,
}));

import { TodayFlagGate } from "@/components/hearings/today/today-flag-gate";
import { TodayPage } from "@/components/hearings/today/today-page";
import MainParentComponent from "@/components/main-component";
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
    updatedAt: "2026-12-01T10:00:00Z",
    recording: source === "recording" ? { state: "ready" } : { state: "none" },
    notes: { words: null, present: source === "dictation" },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "sheet" },
    can: { rename: false, download: false, markIssued: false, delete: false },
    ...over,
  };
}

const ready = (items: HearingListItem[]) => {
  listState = {
    items,
    loading: false,
    sources: { dictation: "ok", recording: "ok" },
  };
};

const draftWithContent = {
  transcript: {
    background: [{ speaker: "Judge", text: "Opening", timestamp: "10:00" }],
  },
  form_data: {},
  saved_at: "2026-12-17T08:50:00Z",
};

function at(iso: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(iso));
}

beforeEach(() => {
  permissions = new Set(["app.access", "dictation.use", "recording.own"]);
  hasHearingRecordings = true;
  jurisdictionName = "Immigration and Asylum Chamber";
  dictationEnabled = true;
  flags = new Set();
  flagsRead = true;
  flagsFailed = false;
  reloadFlags.mockClear();
  email = "alice.smith@example.test";
  getLiveDraft.mockResolvedValue(null);
  ready([]);
  at("2026-12-17T09:30:00Z");
});

afterEach(() => {
  vi.useRealTimers();
  replace.mockReset();
  refreshMetadata.mockClear();
  getLiveDraft.mockReset();
});

const startLink = (name: string) =>
  screen.getByRole("link", { name: new RegExp(`^${name}`) });

// ─── greeting and structure ───────────────────────────────────────────────────

describe("the greeting and the structure of the page", () => {
  it.each([
    ["2026-12-17T11:59:00Z", "Good morning"],
    ["2026-12-17T12:00:00Z", "Good afternoon"],
    ["2026-12-17T17:59:00Z", "Good afternoon"],
    ["2026-12-17T18:00:00Z", "Good evening"],
  ])("at %s the h1 begins %s and names the person", (moment, word) => {
    vi.setSystemTime(new Date(moment));
    render(<TodayPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      `${word}, A Smith`
    );
  });

  it("is only the greeting when the name is not known", () => {
    email = null;
    render(<TodayPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Good morning"
    );
  });

  it("uses the display name the live welcome page does (from the email)", () => {
    email = "TribunalJudge.Seelhoff@ejudiciary.net";
    render(<TodayPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Good morning, Tribunal Judge Seelhoff"
    );
  });

  it("has the date and jurisdiction as an eyebrow", () => {
    render(<TodayPage />);
    expect(
      screen.getByText("Thursday 17 December · Immigration and Asylum Chamber")
    ).toBeTruthy();
  });

  it("has one h1, each card an h2, named controls, and no repeated id", () => {
    getLiveDraft.mockResolvedValue(draftWithContent);
    ready([hearing("dictation:a")]);
    const { container } = render(<TodayPage />);
    return waitFor(() => screen.getByText("Pick up where you left off")).then(
      () => {
        expectOneH1(container);
        expectAccessibleNames(container);
        expectNoDuplicateIds(container);
        const h2s = screen
          .getAllByRole("heading", { level: 2 })
          .map((h) => h.textContent);
        expect(h2s).toEqual([
          "Pick up where you left off",
          "Start something",
          "Your open hearings",
        ]);
      }
    );
  });
});

// ─── start actions ────────────────────────────────────────────────────────────

describe("the three ways to start", () => {
  it("offers Dictate and Add a recording as real links, to the live pages in Phase 1", () => {
    render(<TodayPage />);
    expect(startLink("Dictate a decision").getAttribute("href")).toBe(
      "/record?mode=mic"
    );
    expect(startLink("Add a recording").getAttribute("href")).toBe(
      "/recording"
    );
    expect(screen.queryByRole("link", { name: /Set up a hearing/ })).toBeNull();
  });

  it("with hearing_workspace on, Dictate goes straight to the workspace's draft (no hop through /record)", () => {
    flags = new Set(["hearing_workspace"]);
    render(<TodayPage />);
    expect(startLink("Dictate a decision").getAttribute("href")).toBe(
      "/hearing/current/notes"
    );
  });

  it("describes each card, and makes Dictate the one primary", () => {
    render(<TodayPage />);
    const dictate = startLink("Dictate a decision");
    expect(dictate.getAttribute("aria-labelledby")).toMatch(/-description$/);
    expect(
      screen.getByText(
        "Choose a template, speak your notes, and we fill in the decision."
      )
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Upload audio. Get a searchable transcript with speakers."
      )
    ).toBeTruthy();
    expect(dictate.getAttribute("data-primary")).toBe("true");
    expect(
      document.querySelectorAll("a[data-primary]"),
      "exactly one primary start (AC-X16)"
    ).toHaveLength(1);
  });

  it("sends Add a recording to the new page when redesign_add_recording is on", () => {
    // shell-4-route-map (BD-shell-4-3): the confirmed address is /hearings/add-recording.
    flags = new Set(["redesign_add_recording"]);
    render(<TodayPage />);
    expect(startLink("Add a recording").getAttribute("href")).toBe(
      "/hearings/add-recording"
    );
  });

  it("shows Set up a hearing only when redesign_new_hearing is on, and sends Dictate to the new page", () => {
    flags = new Set([
      "redesign_new_hearing",
      "hearing_records",
      "hearing_workspace",
    ]);
    render(<TodayPage />);
    expect(startLink("Set up a hearing").getAttribute("href")).toBe(
      "/hearings/new/later"
    );
    expect(startLink("Dictate a decision").getAttribute("href")).toBe(
      "/hearings/new/dictate"
    );
    expect(
      screen.getByText("Choose the template and case details first.")
    ).toBeTruthy();
  });

  it.each([
    "redesign_new_hearing",
    "hearing_records",
    "hearing_workspace",
  ])("offers no Set up a hearing, and the live Dictate, with only %s missing", (missing) => {
    flags = new Set([
      "redesign_new_hearing",
      "hearing_records",
      "hearing_workspace",
    ]);
    flags.delete(missing);
    render(<TodayPage />);
    expect(screen.queryByRole("link", { name: /Set up a hearing/ })).toBeNull();
    expect(startLink("Dictate a decision").getAttribute("href")).not.toBe(
      "/hearings/new/dictate"
    );
  });

  it("hides Dictate and says why when dictation is switched off", () => {
    dictationEnabled = false;
    render(<TodayPage />);
    expect(
      screen.queryByRole("link", { name: /Dictate a decision/ })
    ).toBeNull();
    expect(
      screen.getByText("Dictation is switched off at the moment.")
    ).toBeTruthy();
    expect(startLink("Add a recording")).toBeTruthy();
  });

  it("hides Add a recording and says why when the jurisdiction has no recordings", () => {
    hasHearingRecordings = false;
    render(<TodayPage />);
    expect(screen.queryByRole("link", { name: /Add a recording/ })).toBeNull();
    expect(
      screen.getByText(
        "Recordings aren't used in Immigration and Asylum Chamber."
      )
    ).toBeTruthy();
    expect(startLink("Dictate a decision")).toBeTruthy();
  });

  it("offers nothing a role does not hold, and no note about it", () => {
    permissions = new Set(["app.access", "recording.own"]);
    render(<TodayPage />);
    expect(
      screen.queryByRole("link", { name: /Dictate a decision/ })
    ).toBeNull();
    expect(screen.queryByText(/Dictation is switched off/)).toBeNull();

    permissions = new Set(["app.access", "dictation.use"]);
    const { unmount } = render(<TodayPage />);
    unmount();
    hasHearingRecordings = false;
    render(<TodayPage />);
    expect(screen.queryByText(/Recordings aren't used/)).toBeNull();
  });
});

// ─── resume card ──────────────────────────────────────────────────────────────

describe("Pick up where you left off, with a decision in draft (hearings-13)", () => {
  const withDecisionDraft = () =>
    ready([
      hearing("recording:r1", {
        reference: "PA/00001/2026",
        status: "drafting",
        updatedAt: "2026-12-17T09:20:00Z",
        decision: {
          state: "draft",
          missing: 2,
          hasDocument: false,
          source: "decision",
        },
      }),
    ]);

  it("shows the decision draft and continues to its Decision tab when the workspace and the Decision tab are on", async () => {
    flags = new Set(["hearing_workspace", "decision_tab"]);
    withDecisionDraft();
    getLiveDraft.mockResolvedValue(draftWithContent);
    render(<TodayPage />);
    const card = screen.getByRole("region", {
      name: "Pick up where you left off",
    });
    expect(card.textContent).toContain(
      "PA/00001/2026 — decision draft, 2 things to finish · saved"
    );
    expect(
      within(card)
        .getByRole("link", { name: /Continue/ })
        .getAttribute("href")
    ).toBe("/hearing/r1/decision");
    // It replaces the dictation draft's variant.
    expect(getLiveDraft).not.toHaveBeenCalled();
  });

  it("stays the dictation draft while there is no Decision tab to continue to", async () => {
    flags = new Set(["hearing_workspace"]);
    withDecisionDraft();
    getLiveDraft.mockResolvedValue(draftWithContent);
    render(<TodayPage />);
    expect(await screen.findByText(/Dictation draft/)).toBeTruthy();
    expect(screen.queryByText(/decision draft/)).toBeNull();
  });
});

describe("Pick up where you left off", () => {
  it("shows a dictation draft with content, how long ago it was saved, and a link to the Record page", async () => {
    getLiveDraft.mockResolvedValue(draftWithContent);
    render(<TodayPage />);
    const heading = await screen.findByRole("heading", {
      name: "Pick up where you left off",
    });
    const card = heading.closest("section") as HTMLElement;
    expect(
      within(card).getByText(/Dictation draft · saved 40 minutes ago/)
    ).toBeTruthy();
    const link = within(card).getByRole("link", {
      name: "Continue dictation draft",
    });
    expect(link.getAttribute("href")).toBe("/record?mode=mic");
    // It never restores or discards by itself.
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("keeps its link on /record with hearing_workspace on: a held draft is offered there, so /record stays and no hop is made", async () => {
    // The old Record page does not redirect a page that holds a draft offered for restore
    // (DictationWorkspace `holdsWork`), and this card is drawn only for such a draft: going
    // straight to /hearing/current would change the restore UI the visitor lands on, which is the
    // owner's call (decisions/gate-b10-href-helpers.md).
    flags = new Set(["hearing_workspace"]);
    getLiveDraft.mockResolvedValue(draftWithContent);
    render(<TodayPage />);
    const heading = await screen.findByRole("heading", {
      name: "Pick up where you left off",
    });
    const link = within(heading.closest("section") as HTMLElement).getByRole(
      "link",
      { name: "Continue dictation draft" }
    );
    expect(link.getAttribute("href")).toBe("/record?mode=mic");
  });

  it("counts notes or a template's answers as content, as the Record page's own banner does", async () => {
    getLiveDraft.mockResolvedValue({
      transcript: {},
      form_data: { notes: "<p>Some notes</p>" },
      saved_at: "2026-12-17T09:29:00Z",
    });
    render(<TodayPage />);
    expect(await screen.findByText("Pick up where you left off")).toBeTruthy();
  });

  it("shows nothing for a draft with nothing in it, for no draft (404), and for a failure", async () => {
    getLiveDraft.mockResolvedValueOnce({
      transcript: {},
      form_data: {},
      saved_at: "2026-12-17T09:00:00Z",
    });
    const first = render(<TodayPage />);
    await waitFor(() => expect(getLiveDraft).toHaveBeenCalledTimes(1));
    await act(async () => undefined);
    expect(screen.queryByText("Pick up where you left off")).toBeNull();
    first.unmount();

    getLiveDraft.mockResolvedValueOnce(null);
    const second = render(<TodayPage />);
    await waitFor(() => expect(getLiveDraft).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(screen.queryByText("Pick up where you left off")).toBeNull();
    second.unmount();

    getLiveDraft.mockRejectedValueOnce(new Error("network"));
    render(<TodayPage />);
    await waitFor(() => expect(getLiveDraft).toHaveBeenCalledTimes(3));
    await act(async () => undefined);
    expect(screen.queryByText("Pick up where you left off")).toBeNull();
    // A failed lookup is not an error card, and the rest of the page is there.
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Your open hearings" })
    ).toBeTruthy();
  });

  it("does not ask for the draft with dictation switched off, or without dictation permission", async () => {
    dictationEnabled = false;
    getLiveDraft.mockResolvedValue(draftWithContent);
    const first = render(<TodayPage />);
    await act(async () => undefined);
    first.unmount();

    dictationEnabled = true;
    permissions = new Set(["app.access", "recording.own"]);
    render(<TodayPage />);
    await act(async () => undefined);

    expect(getLiveDraft).not.toHaveBeenCalled();
    expect(screen.queryByText("Pick up where you left off")).toBeNull();
  });

  it("does not hold the page up while the lookup is slow", () => {
    getLiveDraft.mockReturnValue(new Promise(() => undefined));
    render(<TodayPage />);
    expect(
      screen.getByRole("heading", { name: "Your open hearings" })
    ).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
  });
});

// ─── open hearings ────────────────────────────────────────────────────────────

describe("Your open hearings", () => {
  it("takes the five most recently updated that are not Issued, and counts all of them in View all", () => {
    const items = [
      ...Array.from({ length: 6 }, (_, n) =>
        hearing(`recording:r${n}`, {
          reference: `PA/0000${n}/2026`,
          updatedAt: `2026-12-0${n + 1}T10:00:00Z`,
        })
      ),
      hearing("dictation:issued", {
        reference: "Issued one",
        status: "issued",
        updatedAt: "2026-12-16T10:00:00Z",
      }),
    ];
    ready(items);
    render(<TodayPage />);
    const card = screen
      .getByRole("heading", { name: "Your open hearings" })
      .closest("section") as HTMLElement;
    const rows = within(card).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => within(r).getByText(/^PA\//).textContent)).toEqual([
      "PA/00005/2026",
      "PA/00004/2026",
      "PA/00003/2026",
      "PA/00002/2026",
      "PA/00001/2026",
    ]);
    expect(within(card).queryByText("Issued one")).toBeNull();
    expect(
      within(card).getByRole("link", { name: "View all 7 hearings" })
    ).toBeTruthy();
  });

  it("makes each row one link with the reference, the sub-line, the three icons and the status", () => {
    ready([
      hearing("dictation:d1", {
        reference: "Bail review",
        hearingTypes: ["Face to face"],
        dateLabel: "Today at 9:00 AM",
      }),
      hearing("recording:r1", {
        reference: "PA/12345/2026",
        dateLabel: "1 Dec 2026",
        status: "transcribing",
        recording: { state: "processing", progress: 40 },
      }),
    ]);
    render(<TodayPage />);
    const dictation = screen.getByRole("link", { name: /Bail review/ });
    expect(dictation.tagName).toBe("A");
    expect(dictation.getAttribute("href")).toBe("/decisions");
    expect(
      within(dictation).getByText("Face to face · Today at 9:00 AM")
    ).toBeTruthy();
    expect(within(dictation).getAllByRole("img")).toHaveLength(3);
    expect(within(dictation).getByText("Draft")).toBeTruthy();

    const recording = screen.getByRole("link", { name: /PA\/12345\/2026/ });
    expect(recording.getAttribute("href")).toBe("/recording/jobs/r1");
    expect(within(recording).getByText("Recording · 1 Dec 2026")).toBeTruthy();
    expect(within(recording).getByText("Transcribing")).toBeTruthy();
  });

  it("with hearing_workspace on, a recording row opens the workspace's Transcript tab; a dictation row is unchanged", () => {
    flags = new Set(["hearing_workspace"]);
    ready([
      hearing("dictation:d1", { reference: "Bail review" }),
      hearing("recording:r1", { reference: "PA/12345/2026" }),
    ]);
    render(<TodayPage />);
    expect(
      screen.getByRole("link", { name: /PA\/12345\/2026/ }).getAttribute("href")
    ).toBe("/hearing/r1/transcript");
    expect(
      screen.getByRole("link", { name: /Bail review/ }).getAttribute("href")
    ).toBe("/decisions");
  });

  it("with hearing_workspace on, a recording that needs attention sends See what to do to the workspace", () => {
    flags = new Set(["hearing_workspace"]);
    ready([
      hearing("recording:r2", {
        reference: "PA/99999/2026",
        status: "attention",
        recording: { state: "failed" },
      }),
    ]);
    render(<TodayPage />);
    expect(
      screen.getByRole("link", { name: /See what to do/ }).getAttribute("href")
    ).toBe("/hearing/r2/transcript");
  });

  it("goes to /hearings once that list is on", () => {
    flags = new Set(["redesign_hearings"]);
    ready([hearing("dictation:d1", { reference: "Bail review" })]);
    render(<TodayPage />);
    expect(
      screen
        .getByRole("link", { name: "View all 1 hearing" })
        .getAttribute("href")
    ).toBe("/hearings");
    expect(
      screen.getByRole("link", { name: /Bail review/ }).getAttribute("href")
    ).toBe("/hearings?type=dictation");
  });

  it("shows the empty card to a user with no hearings at all, next to the starts", () => {
    ready([]);
    render(<TodayPage />);
    expect(
      screen.getByRole("heading", { name: "No open hearings" })
    ).toBeTruthy();
    expect(
      screen.getByText("Dictate or upload a recording to start one.")
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "View all 0 hearings" })
    ).toBeTruthy();
    expect(startLink("Dictate a decision")).toBeTruthy();
  });

  it("shows the empty card when every hearing is Issued", () => {
    ready([hearing("dictation:a", { status: "issued" })]);
    render(<TodayPage />);
    expect(
      screen.getByRole("heading", { name: "No open hearings" })
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "View all 1 hearing" })
    ).toBeTruthy();
  });

  it("shows a skeleton while loading, announced, and no empty card", () => {
    listState = {
      items: [],
      loading: true,
      sources: { dictation: "ok", recording: "ok" },
    };
    render(<TodayPage />);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Loading your hearings");
    // The skeleton is busy; the status is not inside it or anything else busy, or it would
    // not be announced.
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(status.closest("[aria-busy]")).toBeNull();
    expect(status.querySelector("[aria-busy]")).toBeNull();
    expect(screen.queryByText("No open hearings")).toBeNull();
    // The starts do not wait for the hearings.
    expect(startLink("Dictate a decision")).toBeTruthy();
  });

  it("says it could not load, with Try again, when every source it uses failed", () => {
    listState = {
      items: [],
      loading: false,
      sources: { dictation: "unused", recording: "error" },
    };
    render(<TodayPage />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "We couldn't load your hearings. Try again."
    );
    expect(screen.queryByText("No open hearings")).toBeNull();
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(refreshList).toHaveBeenCalledTimes(1);
  });

  it("still lists the dictations when only the recordings failed, and says so", () => {
    listState = {
      items: [hearing("dictation:d1", { reference: "Bail review" })],
      loading: false,
      sources: { dictation: "ok", recording: "error" },
    };
    render(<TodayPage />);
    expect(screen.getByRole("alert").textContent).toContain(
      "We couldn't load your recordings. Try again."
    );
    expect(screen.getByRole("link", { name: /Bail review/ })).toBeTruthy();
  });
});

// ─── fresh data ───────────────────────────────────────────────────────────────

describe("fresh data on landing", () => {
  it("refreshes the dictation metadata once, however often the page renders", async () => {
    const { rerender } = render(<TodayPage />);
    rerender(<TodayPage />);
    ready([hearing("dictation:a")]);
    rerender(<TodayPage />);
    await act(async () => undefined);
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
  });

  it("does not poll: no timer other than the clock's minute", async () => {
    const setIntervalSpy = vi.spyOn(globalThis, "setInterval");
    render(<TodayPage />);
    const delays = setIntervalSpy.mock.calls.map((call) => call[1]);
    expect(delays.every((delay) => delay === 60_000)).toBe(true);
    setIntervalSpy.mockRestore();
  });
});

// ─── the route gate ───────────────────────────────────────────────────────────

describe("the /today flag gate", () => {
  it("shows the page when redesign_today is on", () => {
    flags = new Set(["redesign_today"]);
    render(
      <TodayFlagGate>
        <p>Today content</p>
      </TodayFlagGate>
    );
    expect(screen.getByText("Today content")).toBeTruthy();
  });

  it("is not found when the flags have been read and it is off", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      render(
        <TodayFlagGate>
          <p>Today content</p>
        </TodayFlagGate>
      )
    ).toThrow("NEXT_NOT_FOUND");
    vi.mocked(console.error).mockRestore();
  });

  it("waits, and does not flash not-found, until the flags have been read", () => {
    flagsRead = false;
    render(
      <TodayFlagGate>
        <p>Today content</p>
      </TodayFlagGate>
    );
    expect(screen.queryByText("Today content")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Loading");
  });

  it("says it could not load when the flags cannot be read, and Try again reads them", () => {
    flagsRead = false;
    flagsFailed = true;
    render(
      <TodayFlagGate>
        <p>Today content</p>
      </TodayFlagGate>
    );
    expect(screen.queryByText("Today content")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reloadFlags).toHaveBeenCalledTimes(1);
  });
});

// ─── "/" ──────────────────────────────────────────────────────────────────────

describe("the home address /", () => {
  it("with the flag off keeps the old welcome page for a judge", () => {
    render(<MainParentComponent />);
    expect(screen.getByTestId("welcome-page")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });

  it("with the flag on sends a judge-capable user to /today, without showing the welcome page", () => {
    flags = new Set(["redesign_today"]);
    render(<MainParentComponent />);
    expect(screen.queryByTestId("welcome-page")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/today");
  });

  it("with the flag on sends a user who only owns recordings to /today too", () => {
    flags = new Set(["redesign_today"]);
    permissions = new Set(["app.access", "recording.own"]);
    render(<MainParentComponent />);
    expect(replace).toHaveBeenCalledWith("/today");
  });

  it("with the flag on still sends an admin-only user to /admin", () => {
    flags = new Set(["redesign_today"]);
    permissions = new Set(["admin.access"]);
    render(<MainParentComponent />);
    expect(replace).toHaveBeenCalledWith("/admin");
    expect(replace).not.toHaveBeenCalledWith("/today");
    expect(screen.queryByTestId("welcome-page")).toBeNull();
  });

  it("with the flag on keeps the welcome page for someone who is not a judge", () => {
    flags = new Set(["redesign_today"]);
    permissions = new Set(["app.access", "admin.access"]);
    render(<MainParentComponent />);
    expect(screen.getByTestId("welcome-page")).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});
