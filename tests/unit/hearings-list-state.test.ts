import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dictationItem, recordingItem } from "@/lib/hearings/list-model";
import {
  ANNOUNCEMENT_DELAY_MS,
  announcementOf,
  clampPage,
  deriveList,
  filterItems,
  HEARINGS_PAGE_SIZE,
  hasActiveFilter,
  hasBothSources,
  initialListState,
  type ListAction,
  type ListState,
  listReducer,
  matchesStatus,
  nextSort,
  pageCount,
  parseSourceParam,
  sortAnnouncement,
  sortItems,
  statusCounts,
  typeOptions,
  withSourceParam,
} from "@/lib/hearings/list-state";
import {
  buildDateSearchTerms,
  buildDaySearchTerms,
  buildItemSearchIndex,
  matchesSearch,
  normalizeSearchValue,
} from "@/lib/hearings/search-terms";
import type { HearingListItem, HearingStatus } from "@/lib/hearings/types";
import { useListState } from "@/lib/hearings/use-list-state";
import { hearingRow } from "@/lib/recording/hearing-rows";
import type { HearingSummary, JobStatus } from "@/lib/recording/types";
import type { TranscriptionMetadata } from "@/src/api/generated/models/TranscriptionMetadata";

const NOW = new Date("2026-12-09T12:00:00Z");

let counter = 0;
function item(over: Partial<HearingListItem> = {}): HearingListItem {
  counter += 1;
  const source = over.source ?? "dictation";
  return {
    key: `${source}:${counter}`,
    source,
    id: String(counter),
    reference: `REF ${counter}`,
    hearingTypes: [],
    date: "2026-12-09",
    dateLabel: "Wed 9 Dec 2026",
    updatedAt: "2026-12-09T10:00:00Z",
    recording: { state: "none" },
    notes: { words: null, present: true },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "sheet" },
    can: { rename: true, download: false, markIssued: true, delete: true },
    ...over,
  };
}

const state = (over: Partial<ListState> = {}): ListState => ({
  ...initialListState(),
  ...over,
});

const refs = (items: readonly HearingListItem[]) =>
  items.map((i) => i.reference);

afterEach(() => vi.useRealTimers());

// ─── dictation and recording fixtures through the real adapter ───────────────

const meta = (
  over: Partial<TranscriptionMetadata> = {}
): TranscriptionMetadata => ({
  id: "d1",
  title: "PA/01234/2026",
  created_datetime: "2026-12-09T09:30:00Z",
  updated_datetime: "2026-12-09T10:00:00Z",
  is_showable_in_ui: true,
  tags: [],
  document_blob_path: null,
  ...over,
});

const dayOf = (n: number, over: Record<string, unknown> = {}) => ({
  jobId: `job-${n}`,
  dayNumber: n,
  hearingDate: `2026-12-0${n}`,
  audioFileName: `day${n}.mp3`,
  status: "COMPLETED" as JobStatus,
  progressPercent: 100,
  uploadedAt: `2026-12-0${n}T18:00:00Z`,
  ...over,
});

function recording(
  days: ReturnType<typeof dayOf>[],
  over: Partial<HearingSummary> = {}
) {
  const summary = {
    id: "h1",
    caseReference: "EA/09999/2026",
    tribunal: "IAC",
    status: "completed",
    dayCount: days.length,
    daysComplete: days.length,
    daysFailed: 0,
    days,
    ...over,
  } as HearingSummary;
  return recordingItem({ row: hearingRow(summary), updatedAt: null });
}

// ─── search ───────────────────────────────────────────────────────────────────

describe("search terms copied from the live Decisions table (P-1)", () => {
  // Pinned lists: what `buildDateSearchTerms` in
  // components/meetings-table/data-table.tsx returns for the same moments
  // when the browser is on London time (generated from that function).
  const WINTER = [
    "14/01/2026",
    "14/1/2026",
    "14-01-2026",
    "14-1-2026",
    "14.01.2026",
    "14.1.2026",
    "2026-01-14",
    "14/01/26",
    "14/1/26",
    "Wednesday",
    "Wed",
    "Wednesday 14 January 2026",
    "Wednesday 14 Jan 2026",
    "14 January 2026",
    "14 Jan 2026",
    "January 2026",
    "Jan 2026",
    "January",
    "Jan",
    "14th January 2026",
    "14th Jan 2026",
    "Jan 14, 2026",
    "Wednesday, January 14th, 2026",
    "Jan 14, 2026, 9:30:00 AM",
    "9:30 AM",
    "09:30",
    "9:30 AM",
  ];
  const SUMMER = [
    "16/07/2026",
    "16/7/2026",
    "16-07-2026",
    "16-7-2026",
    "16.07.2026",
    "16.7.2026",
    "2026-07-16",
    "16/07/26",
    "16/7/26",
    "Thursday",
    "Thu",
    "Thursday 16 July 2026",
    "Thursday 16 Jul 2026",
    "16 July 2026",
    "16 Jul 2026",
    "July 2026",
    "Jul 2026",
    "July",
    "Jul",
    "16th July 2026",
    "16th Jul 2026",
    "Jul 16, 2026",
    "Thursday, July 16th, 2026",
    "Jul 16, 2026, 12:30:00 AM",
    "12:30 AM",
    "00:30",
    "12:30 AM",
  ];
  const LONG_AGO = new Date("2027-06-01T12:00:00Z");

  it("equals the live list for a moment in winter time", () => {
    expect(
      buildDateSearchTerms(new Date("2026-01-14T09:30:00Z"), LONG_AGO)
    ).toEqual(WINTER);
  });

  it("equals the live list for a moment in summer time, by London's day and clock", () => {
    // 23:30 UTC on the 15th is 00:30 BST on the 16th, a Thursday.
    expect(
      buildDateSearchTerms(new Date("2026-07-15T23:30:00Z"), LONG_AGO)
    ).toEqual(SUMMER);
  });

  it("adds today or yesterday by London's day, not the browser's", () => {
    const moment = new Date("2026-07-15T23:30:00Z"); // London: 16 July
    // 22:30 UTC on the 16th is 23:30 BST on the 16th: same London day.
    expect(
      buildDateSearchTerms(moment, new Date("2026-07-16T22:30:00Z")).at(-1)
    ).toBe("today");
    // 23:30 UTC on the 16th is 00:30 BST on the 17th: a day later.
    expect(
      buildDateSearchTerms(moment, new Date("2026-07-16T23:30:00Z")).at(-1)
    ).toBe("yesterday");
    expect(buildDateSearchTerms(moment, LONG_AGO)).not.toContain("today");
    expect(buildDateSearchTerms(moment, LONG_AGO)).not.toContain("yesterday");
  });

  it("gives a day with no time the same terms without the time ones", () => {
    const terms = buildDaySearchTerms("2026-01-14", LONG_AGO);
    expect(terms).toEqual(WINTER.slice(0, 23));
    expect(terms).not.toContain("09:30");
    expect(buildDaySearchTerms("nonsense", LONG_AGO)).toEqual([]);
  });

  it("normalises as the live table does", () => {
    expect(normalizeSearchValue("  PA/01234/2026 ")).toBe("pa 01234 2026");
    expect(normalizeSearchValue("Smith, v. Jones!")).toBe("smith v jones");
  });
});

describe("what the search matches", () => {
  const dictation = dictationItem(
    meta({ title: "Smith v SSHD", tags: ["Bail", "Done"] }),
    NOW
  );
  const multiDay = recording([dayOf(1), dayOf(2)]);
  const search = (row: HearingListItem, q: string, now = NOW) =>
    matchesSearch(row, q, now);

  it("matches everything for an empty or blank query", () => {
    expect(search(dictation, "")).toBe(true);
    expect(search(dictation, "   ")).toBe(true);
  });

  it("matches the reference, case-insensitively, as a substring", () => {
    expect(search(dictation, "smith")).toBe(true);
    expect(search(dictation, "SSHD")).toBe(true);
    expect(search(dictation, "jones")).toBe(false);
  });

  it("matches the hearing type, but not the Done tag (P-10)", () => {
    expect(search(dictation, "bail")).toBe(true);
    expect(search(dictation, "done")).toBe(false);
  });

  it("matches party only when the data has one (D12)", () => {
    const withParty = item({ party: "R. Haddou" });
    expect(search(withParty, "haddou")).toBe(true);
    expect(search(item({ party: null }), "haddou")).toBe(false);
  });

  it("matches the date label as shown", () => {
    expect(search(item({ dateLabel: "Thu 19 Nov 2026" }), "19 nov")).toBe(true);
  });

  it("matches 1/2/2026-style, long and weekday date terms", () => {
    const feb = dictationItem(
      meta({ created_datetime: "2026-02-01T10:00:00Z" }),
      NOW
    );
    for (const q of [
      "01/02/2026",
      "1/2/2026",
      "01-02-2026",
      "2026-02-01",
      "1 February 2026",
      "Sunday",
      "sun",
      "feb",
      "1st Feb 2026",
      "10:00",
    ]) {
      expect(search(feb, q), q).toBe(true);
    }
    expect(search(feb, "02/01/2026")).toBe(false);
    expect(search(feb, "Monday")).toBe(false);
  });

  it("matches 'today' and 'yesterday' by London's day", () => {
    // 23:30 UTC on 9 Dec is 23:30 GMT in winter: the same day in London.
    const late = dictationItem(
      meta({ created_datetime: "2026-12-09T23:30:00Z" }),
      NOW
    );
    expect(search(late, "today")).toBe(true);
    expect(search(late, "yesterday")).toBe(false);
    expect(search(late, "yesterday", new Date("2026-12-10T12:00:00Z"))).toBe(
      true
    );
    // In summer 23:30 UTC is already the next London day.
    const bst = dictationItem(
      meta({ created_datetime: "2026-07-09T23:30:00Z" }),
      new Date("2026-07-10T12:00:00Z")
    );
    expect(search(bst, "today", new Date("2026-07-10T12:00:00Z"))).toBe(true);
  });

  it("matches a recording's date terms from its hearing day, with no time terms", () => {
    expect(search(multiDay, "02/12/2026")).toBe(true);
    expect(search(multiDay, "Wednesday")).toBe(true);
    expect(search(multiDay, "09:30")).toBe(false);
  });

  it("matches a recording's audio file names, of the row and of each day (P-2)", () => {
    expect(search(multiDay, "day1.mp3")).toBe(true);
    expect(search(multiDay, "day2")).toBe(true);
    expect(search(multiDay, "day3")).toBe(false);
    const single = recording([
      dayOf(1, { audioFileName: "PA_05217_hearing.mp3" }),
    ]);
    expect(search(single, "pa_05217")).toBe(true);
  });

  it("tries the punctuation-stripped query as well as the raw one", () => {
    const row = item({ reference: "PA/01234/2026" });
    expect(search(row, "pa/01234")).toBe(true);
    // Raw "pa 01234" is not in the text, the stripped form of the reference is.
    expect(search(row, "pa 01234")).toBe(true);
    expect(search(row, "pa-01234")).toBe(true);
    expect(search(row, "pa/09999")).toBe(false);
  });

  it("does not treat a query of only punctuation as matching every row", () => {
    expect(search(item({ reference: "ABC" }), "!!")).toBe(false);
    expect(search(item({ reference: "A!!B" }), "!!")).toBe(true);
  });

  it("lists the reference once and again when normalising changes it", () => {
    const index = buildItemSearchIndex(item({ reference: "A/B" }), NOW);
    expect(index).toContain("a/b");
    expect(index).toContain("a b");
  });
});

// ─── filters ──────────────────────────────────────────────────────────────────

describe("status filter and counts", () => {
  const statuses: HearingStatus[] = [
    "draft",
    "transcribing",
    "review",
    "drafting",
    "ready",
    "issued",
    "attention",
  ];
  const all = statuses.map((status) => item({ status, reference: status }));

  it.each([
    ["all", statuses],
    ["active", ["draft", "transcribing", "review", "drafting", "attention"]],
    ["ready", ["ready"]],
    ["issued", ["issued"]],
  ] as const)("%s keeps %j", (filter, kept) => {
    const out = filterItems(all, state({ status: filter }), NOW);
    expect(refs(out)).toEqual(kept);
    for (const s of statuses) {
      expect(matchesStatus(s, filter)).toBe(kept.includes(s as never));
    }
  });

  it("includes Needs attention in In progress", () => {
    expect(matchesStatus("attention", "active")).toBe(true);
  });

  it("counts over all items, not the filtered set", () => {
    const counts = statusCounts(all);
    expect(counts).toEqual({ all: 7, active: 5, ready: 1, issued: 1 });
    const derived = deriveList(
      all,
      state({ status: "issued", q: "issued" }),
      NOW
    );
    expect(derived.counts).toEqual(counts);
    expect(derived.total).toBe(1);
  });
});

describe("hearing type, source and their controls", () => {
  const rows = [
    item({ reference: "a", hearingTypes: ["Bail", "Asylum"] }),
    item({ reference: "b", hearingTypes: ["Bail"] }),
    item({ reference: "c", hearingTypes: [] }),
    item({ reference: "d", source: "recording" }),
  ];

  it("lists the distinct types, sorted, and hides the control without any", () => {
    expect(typeOptions(rows)).toEqual(["Asylum", "Bail"]);
    expect(deriveList(rows, state(), NOW).showTypeFilter).toBe(true);
    const none = [item(), item({ source: "recording" })];
    expect(typeOptions(none)).toEqual([]);
    expect(deriveList(none, state(), NOW).showTypeFilter).toBe(false);
  });

  it("filters to one type, and '' is every type", () => {
    expect(refs(filterItems(rows, state({ type: "Bail" }), NOW))).toEqual([
      "a",
      "b",
    ]);
    expect(refs(filterItems(rows, state({ type: "Asylum" }), NOW))).toEqual([
      "a",
    ]);
    expect(filterItems(rows, state({ type: "" }), NOW)).toHaveLength(4);
  });

  it("filters by source", () => {
    expect(
      refs(filterItems(rows, state({ source: "recording" }), NOW))
    ).toEqual(["d"]);
    expect(filterItems(rows, state({ source: "dictation" }), NOW)).toHaveLength(
      3
    );
    expect(filterItems(rows, state({ source: "all" }), NOW)).toHaveLength(4);
  });

  it("offers the Source select only while both sources have rows", () => {
    expect(hasBothSources(rows)).toBe(true);
    expect(hasBothSources(rows.slice(0, 3))).toBe(false);
    expect(hasBothSources(rows.slice(3))).toBe(false);
    expect(hasBothSources([])).toBe(false);
    expect(deriveList(rows, state(), NOW).showSourceFilter).toBe(true);
  });

  it("reads ?type= for the initial source and writes it back keeping other parameters", () => {
    expect(parseSourceParam("recording")).toBe("recording");
    expect(parseSourceParam("dictation")).toBe("dictation");
    expect(parseSourceParam("hearing")).toBe("all");
    expect(parseSourceParam(null)).toBe("all");
    expect(parseSourceParam(undefined)).toBe("all");
    expect(initialListState(parseSourceParam("recording")).source).toBe(
      "recording"
    );
    expect(withSourceParam("", "recording")).toBe("?type=recording");
    expect(withSourceParam("?type=dictation&x=1", "recording")).toBe(
      "?type=recording&x=1"
    );
    expect(withSourceParam("?type=dictation&x=1", "all")).toBe("?x=1");
    expect(withSourceParam("?type=dictation", "all")).toBe("");
  });
});

describe("combined filters", () => {
  const rows = [
    item({ reference: "one", status: "issued", hearingTypes: ["Bail"] }),
    item({ reference: "two", status: "draft", hearingTypes: ["Bail"] }),
    item({
      reference: "three",
      status: "draft",
      hearingTypes: ["Asylum"],
      source: "recording",
      date: "2026-12-01",
    }),
    item({ reference: "four", status: "attention", source: "recording" }),
  ];

  it.each([
    [{}, ["one", "two", "three", "four"]],
    [{ status: "active" }, ["two", "three", "four"]],
    [{ status: "active", type: "Bail" }, ["two"]],
    [{ status: "active", source: "recording" }, ["three", "four"]],
    [{ status: "active", source: "recording", date: "today" }, ["four"]],
    [{ status: "active", source: "recording", date: "week" }, ["four"]],
    [{ date: "pick", pick: "2026-12-01" }, ["three"]],
    [{ type: "Bail", source: "recording" }, []],
    [{ q: "three", status: "active", source: "recording" }, ["three"]],
    [{ q: "ONE", status: "issued", type: "Bail", date: "today" }, ["one"]],
  ] as [Partial<ListState>, string[]][])("%j gives %j", (over, expected) => {
    const out = filterItems(rows, state(over), NOW);
    // Order is the sort's business; compare as sets.
    expect(refs(out).sort()).toEqual([...expected].sort());
  });

  it("says whether any filter is active (sort and page are not filters)", () => {
    expect(hasActiveFilter(state())).toBe(false);
    expect(hasActiveFilter(state({ sort: "ref", dir: "asc", page: 3 }))).toBe(
      false
    );
    expect(hasActiveFilter(state({ q: "  " }))).toBe(false);
    for (const over of [
      { status: "issued" },
      { q: "x" },
      { type: "Bail" },
      { source: "recording" },
      { date: "today" },
      { date: "pick" },
    ] as Partial<ListState>[]) {
      expect(hasActiveFilter(state(over)), JSON.stringify(over)).toBe(true);
    }
  });
});

describe("date chips", () => {
  const at = (date: string | null) => item({ date, reference: String(date) });

  it("keeps every item, dated or not, for Any date", () => {
    const rows = [at("2020-01-01"), at(null)];
    expect(filterItems(rows, state({ date: "all" }), NOW)).toHaveLength(2);
  });

  it("excludes items with no date from every other chip", () => {
    const rows = [at("2026-12-09"), at(null)];
    expect(refs(filterItems(rows, state({ date: "today" }), NOW))).toEqual([
      "2026-12-09",
    ]);
    expect(refs(filterItems(rows, state({ date: "week" }), NOW))).toEqual([
      "2026-12-09",
    ]);
    expect(
      refs(filterItems(rows, state({ date: "pick", pick: "2026-12-09" }), NOW))
    ).toEqual(["2026-12-09"]);
  });

  it("Pick a date with nothing picked filters nothing", () => {
    const rows = [at("2026-12-09"), at("2026-01-01"), at(null)];
    expect(
      filterItems(rows, state({ date: "pick", pick: "" }), NOW)
    ).toHaveLength(3);
  });

  it("Today is London's today: a UTC evening in summer is already tomorrow in London", () => {
    const rows = [at("2026-07-10"), at("2026-07-09")];
    // 23:30 UTC on 9 July is 00:30 BST on 10 July.
    const now = new Date("2026-07-09T23:30:00Z");
    expect(refs(filterItems(rows, state({ date: "today" }), now))).toEqual([
      "2026-07-10",
    ]);
    // The same instant in winter is still the 9th.
    const winter = [at("2026-12-10"), at("2026-12-09")];
    expect(
      refs(
        filterItems(
          winter,
          state({ date: "today" }),
          new Date("2026-12-09T23:30:00Z")
        )
      )
    ).toEqual(["2026-12-09"]);
  });

  describe("Last 7 days is today and the six days before, at midnight London", () => {
    const days = [
      "2026-03-22",
      "2026-03-23",
      "2026-03-24",
      "2026-03-29",
      "2026-03-30",
      "2026-03-31",
    ];
    const rows = days.map(at);
    const week = (now: string) =>
      refs(filterItems(rows, state({ date: "week" }), new Date(now)));

    it("just before midnight GMT on 29 March (the day clocks go forward)", () => {
      // 23:59 GMT on 28 March: window 22 to 28 March.
      expect(week("2026-03-28T23:59:00Z")).toEqual([
        "2026-03-22",
        "2026-03-23",
        "2026-03-24",
      ]);
    });

    it("on the day clocks go forward the window is 23 to 29 March", () => {
      // 22:59 UTC is 23:59 BST on the 29th.
      expect(week("2026-03-29T22:59:00Z")).toEqual([
        "2026-03-23",
        "2026-03-24",
        "2026-03-29",
      ]);
    });

    it("at midnight BST on 30 March the window moves to 24 to 30 March", () => {
      expect(week("2026-03-29T23:00:00Z")).toEqual([
        "2026-03-24",
        "2026-03-29",
        "2026-03-30",
      ]);
      expect(week("2026-03-30T12:00:00Z")).toEqual([
        "2026-03-24",
        "2026-03-29",
        "2026-03-30",
      ]);
    });

    it("also holds when the clocks go back (25 October)", () => {
      const autumn = [
        "2026-10-18",
        "2026-10-19",
        "2026-10-25",
        "2026-10-26",
      ].map(at);
      const run = (now: string) =>
        refs(filterItems(autumn, state({ date: "week" }), new Date(now)));
      // 00:30 BST on 25 Oct is 23:30 UTC on the 24th: window 19 to 25 Oct.
      expect(run("2026-10-24T23:30:00Z")).toEqual(["2026-10-19", "2026-10-25"]);
      // 23:30 GMT on the 25th: window 19 to 25 Oct.
      expect(run("2026-10-25T23:30:00Z")).toEqual(["2026-10-19", "2026-10-25"]);
      // Midnight GMT on the 26th: window 20 to 26 Oct.
      expect(run("2026-10-26T00:00:00Z")).toEqual(["2026-10-25", "2026-10-26"]);
    });
  });
});

// ─── sort ─────────────────────────────────────────────────────────────────────

describe("sort", () => {
  it("sorts references by numeric-aware localeCompare", () => {
    const rows = [
      item({ reference: "HU/10/2026" }),
      item({ reference: "HU/9/2026" }),
      item({ reference: "AA/1" }),
    ];
    expect(refs(sortItems(rows, "ref", "asc"))).toEqual([
      "AA/1",
      "HU/9/2026",
      "HU/10/2026",
    ]);
    expect(refs(sortItems(rows, "ref", "desc"))).toEqual([
      "HU/10/2026",
      "HU/9/2026",
      "AA/1",
    ]);
  });

  it("breaks reference ties by newest date, then key", () => {
    const rows = [
      item({ key: "dictation:b", reference: "same", date: "2026-01-01" }),
      item({ key: "dictation:a", reference: "same", date: "2026-02-01" }),
      item({ key: "dictation:c", reference: "same", date: "2026-02-01" }),
    ];
    expect(sortItems(rows, "ref", "asc").map((r) => r.key)).toEqual([
      "dictation:a",
      "dictation:c",
      "dictation:b",
    ]);
  });

  it("sorts by date, then updatedAt, and flips both with the direction", () => {
    const rows = [
      item({ reference: "old", date: "2026-01-01" }),
      item({
        reference: "new-early",
        date: "2026-02-01",
        updatedAt: "2026-02-01T08:00:00Z",
      }),
      item({
        reference: "new-late",
        date: "2026-02-01",
        updatedAt: "2026-02-01T18:00:00Z",
      }),
    ];
    expect(refs(sortItems(rows, "date", "desc"))).toEqual([
      "new-late",
      "new-early",
      "old",
    ]);
    expect(refs(sortItems(rows, "date", "asc"))).toEqual([
      "old",
      "new-early",
      "new-late",
    ]);
  });

  it("puts rows without a date last when newest first, and a missing updatedAt as oldest", () => {
    const rows = [
      item({ reference: "none", date: null }),
      item({ reference: "dated", date: "2026-02-01", updatedAt: null }),
      item({
        reference: "dated-updated",
        date: "2026-02-01",
        updatedAt: "2026-02-01T08:00:00Z",
      }),
    ];
    expect(refs(sortItems(rows, "date", "desc"))).toEqual([
      "dated-updated",
      "dated",
      "none",
    ]);
  });

  it("sorts by status in vocabulary order, not alphabetical, then newest date first", () => {
    const rows = [
      item({ reference: "attention", status: "attention", date: "2026-01-01" }),
      item({ reference: "issued", status: "issued", date: "2026-01-01" }),
      item({ reference: "draft-old", status: "draft", date: "2026-01-01" }),
      item({ reference: "draft-new", status: "draft", date: "2026-03-01" }),
      item({
        reference: "transcribing",
        status: "transcribing",
        date: "2026-01-01",
      }),
    ];
    expect(refs(sortItems(rows, "status", "asc"))).toEqual([
      "draft-new",
      "draft-old",
      "transcribing",
      "issued",
      "attention",
    ]);
    // The direction flips the ranks; ties inside a status stay newest first.
    expect(refs(sortItems(rows, "status", "desc"))).toEqual([
      "attention",
      "issued",
      "transcribing",
      "draft-new",
      "draft-old",
    ]);
  });

  it("does not change the input", () => {
    const rows = [item({ reference: "b" }), item({ reference: "a" })];
    sortItems(rows, "ref", "asc");
    expect(refs(rows)).toEqual(["b", "a"]);
  });

  it("follows the prototype for direction: same column flips only from desc, a new column starts at desc", () => {
    const start = { sort: "date", dir: "desc" } as const;
    expect(nextSort(start, "date")).toEqual({ sort: "date", dir: "asc" });
    expect(nextSort({ sort: "date", dir: "asc" }, "date")).toEqual({
      sort: "date",
      dir: "desc",
    });
    expect(nextSort(start, "ref")).toEqual({ sort: "ref", dir: "desc" });
    expect(nextSort({ sort: "date", dir: "asc" }, "status")).toEqual({
      sort: "status",
      dir: "desc",
    });
  });

  it("starts newest first by date", () => {
    expect(initialListState()).toMatchObject({
      sort: "date",
      dir: "desc",
      page: 1,
    });
  });
});

// ─── pages ────────────────────────────────────────────────────────────────────

describe("pagination", () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      item({
        reference: `r${String(i).padStart(2, "0")}`,
        date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      })
    );

  it("shows five a page, newest first", () => {
    expect(HEARINGS_PAGE_SIZE).toBe(5);
    const d = deriveList(many(12), state(), NOW);
    expect(d.pages).toBe(3);
    expect(refs(d.pageItems)).toEqual(["r11", "r10", "r09", "r08", "r07"]);
    expect(d.total).toBe(12);
    expect(d.overall).toBe(12);
  });

  it("shows the last, shorter page", () => {
    const d = deriveList(many(12), state({ page: 3 }), NOW);
    expect(refs(d.pageItems)).toEqual(["r01", "r00"]);
  });

  it("has one page when there are no rows", () => {
    expect(pageCount(0)).toBe(1);
    expect(deriveList([], state(), NOW)).toMatchObject({
      page: 1,
      pages: 1,
      total: 0,
      pageItems: [],
    });
  });

  it("clamps a page past the end, and below the start, when the results shrink", () => {
    const d = deriveList(many(12), state({ page: 3, q: "r0" }), NOW);
    expect(d.total).toBe(10);
    expect(d.pages).toBe(2);
    expect(d.page).toBe(2);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(-4, 3)).toBe(1);
    expect(clampPage(9, 3)).toBe(3);
    expect(clampPage(2.7, 3)).toBe(2);
    expect(clampPage(Number.NaN, 3)).toBe(1);
  });

  it("goes back to page 1 on every filter and search change, and keeps the page on sort", () => {
    const on3 = state({ page: 3 });
    const changes: ListAction[] = [
      { type: "status", value: "active" },
      { type: "query", value: "x" },
      { type: "hearingType", value: "Bail" },
      { type: "source", value: "recording" },
      { type: "date", value: "today" },
      { type: "pick", value: "2026-12-01" },
    ];
    for (const change of changes) {
      expect(listReducer(on3, change).page, change.type).toBe(1);
    }
    expect(listReducer(on3, { type: "reset" })).toBe(on3); // nothing to reset
    expect(
      listReducer(state({ page: 3, q: "x" }), { type: "reset" }).page
    ).toBe(1);
    expect(listReducer(on3, { type: "sort", key: "ref" }).page).toBe(3);
    expect(listReducer(on3, { type: "page", page: 2 }).page).toBe(2);
    expect(listReducer(on3, { type: "page", page: 0 }).page).toBe(1);
  });

  it("does not reset the page when a filter is set to the value it has", () => {
    const s = state({ page: 3, status: "active" });
    expect(listReducer(s, { type: "status", value: "active" })).toBe(s);
  });
});

// ─── selection ────────────────────────────────────────────────────────────────

describe("selection", () => {
  const rows = Array.from({ length: 8 }, (_, i) =>
    item({
      reference: `r${i}`,
      date: `2026-11-0${i + 1}`,
      hearingTypes: i % 2 ? ["Bail"] : [],
    })
  );
  const keys = (n: number) => rows.slice(0, n).map((r) => r.key);
  const withSelection = (selected: string[], over: Partial<ListState> = {}) =>
    state({ selected: new Set(selected), ...over });

  const filterActions: [string, ListAction][] = [
    ["status", { type: "status", value: "active" }],
    ["type", { type: "hearingType", value: "Bail" }],
    ["source", { type: "source", value: "recording" }],
    ["date", { type: "date", value: "today" }],
    ["pick", { type: "pick", value: "2026-11-01" }],
    ["search", { type: "query", value: "r1" }],
    ["reset", { type: "reset" }],
  ];

  it.each(filterActions)("is cleared by a change to %s", (name, action) => {
    // Give "reset" something to reset.
    const base = withSelection(keys(3), { q: "x", status: "issued" });
    const next = listReducer(base, action);
    expect(next.selected.size, name).toBe(0);
  });

  it("is cleared by search, which the prototype forgets (SD-hearings-3)", () => {
    const next = listReducer(withSelection(keys(3)), {
      type: "query",
      value: "r1",
    });
    expect(next.selected.size).toBe(0);
  });

  it("is kept when a filter is set to the value it already has", () => {
    const s = withSelection(keys(2), { status: "active" });
    expect(
      listReducer(s, { type: "status", value: "active" }).selected.size
    ).toBe(2);
  });

  it("is kept across sorts and page changes", () => {
    const s = withSelection(keys(3));
    expect(listReducer(s, { type: "sort", key: "ref" }).selected.size).toBe(3);
    expect(listReducer(s, { type: "page", page: 2 }).selected.size).toBe(3);
  });

  it("toggles a row on and off, or sets it explicitly", () => {
    const on = listReducer(state(), { type: "toggle", key: "a" });
    expect([...on.selected]).toEqual(["a"]);
    expect(listReducer(on, { type: "toggle", key: "a" }).selected.size).toBe(0);
    expect(
      listReducer(on, { type: "toggle", key: "a", checked: true }).selected.size
    ).toBe(1);
    expect(
      listReducer(on, { type: "toggle", key: "b", checked: false }).selected
        .size
    ).toBe(1);
  });

  it("Select all takes the current page only, and leaves other pages' rows as they were", () => {
    const d = deriveList(rows, state({ page: 2 }), NOW);
    const pageKeys = d.pageItems.map((r) => r.key);
    expect(pageKeys).toHaveLength(3);
    const before = withSelection([rows[7].key], { page: 2 });
    const next = listReducer(before, {
      type: "selectPage",
      keys: pageKeys,
      checked: true,
    });
    expect(next.selected.size).toBe(4);
    const cleared = listReducer(next, {
      type: "selectPage",
      keys: pageKeys,
      checked: false,
    });
    expect([...cleared.selected]).toEqual([rows[7].key]);
  });

  it("reports the header checkbox as none, some or all of the page", () => {
    const page1 = deriveList(rows, state(), NOW).pageItems.map((r) => r.key);
    expect(deriveList(rows, state(), NOW).pageSelection).toBe("none");
    expect(deriveList(rows, withSelection([page1[0]]), NOW).pageSelection).toBe(
      "some"
    );
    expect(deriveList(rows, withSelection(page1), NOW).pageSelection).toBe(
      "all"
    );
    // Selected on another page does not count for this one.
    const other = deriveList(rows, state({ page: 2 }), NOW).pageItems.map(
      (r) => r.key
    );
    expect(deriveList(rows, withSelection(other), NOW).pageSelection).toBe(
      "none"
    );
    expect(deriveList([], state(), NOW).pageSelection).toBe("none");
  });

  it("drops a row from the selection when it leaves the data, and clears it on demand", () => {
    const s = withSelection([rows[0].key, "dictation:gone"]);
    expect([...deriveList(rows, s, NOW).selected]).toEqual([rows[0].key]);
    expect(
      listReducer(s, { type: "deselect", keys: [rows[0].key] }).selected.size
    ).toBe(1);
    expect(listReducer(s, { type: "clearSelection" }).selected.size).toBe(0);
    const empty = state();
    expect(listReducer(empty, { type: "clearSelection" })).toBe(empty);
  });
});

// ─── announcement ─────────────────────────────────────────────────────────────

describe("announcement text", () => {
  it("says how many are shown and whether filtered", () => {
    expect(announcementOf(1, false)).toBe("1 hearing shown");
    expect(announcementOf(0, true)).toBe("0 hearings shown, filtered");
    expect(announcementOf(12, true)).toBe("12 hearings shown, filtered");
  });

  it("counts every match, not the page", () => {
    const rows = Array.from({ length: 7 }, () => item());
    expect(deriveList(rows, state(), NOW).announcement).toBe(
      "7 hearings shown"
    );
    expect(deriveList(rows, state({ q: "ref" }), NOW).announcement).toBe(
      "7 hearings shown, filtered"
    );
  });
});

// ─── the hook ─────────────────────────────────────────────────────────────────

describe("useListState", () => {
  beforeEach(() => vi.useFakeTimers());

  const rows = Array.from({ length: 12 }, (_, i) =>
    item({
      reference: `case ${i}`,
      date: `2026-12-0${(i % 9) + 1}`,
      source: i < 6 ? "dictation" : "recording",
    })
  );

  it("starts from the source in the URL", () => {
    const { result } = renderHook(() =>
      useListState(rows, { initialSource: "recording", now: NOW })
    );
    expect(result.current.state.source).toBe("recording");
    expect(result.current.total).toBe(6);
  });

  it("filters, resets, clears the selection and goes back to page 1", () => {
    const { result } = renderHook(() => useListState(rows, { now: NOW }));
    expect(result.current.pageItems).toHaveLength(5);
    act(() => result.current.setPage(2));
    expect(result.current.page).toBe(2);
    act(() => result.current.selectPage(true));
    expect(result.current.selected.size).toBe(5);
    act(() => result.current.setQuery("case 1"));
    expect(result.current.page).toBe(1);
    expect(result.current.selected.size).toBe(0);
    expect(result.current.filtered).toBe(true);
    act(() => result.current.resetFilters());
    expect(result.current.filtered).toBe(false);
    expect(result.current.total).toBe(12);
  });

  it("selects the current page and then a row on another page, keeping both", () => {
    const { result } = renderHook(() => useListState(rows, { now: NOW }));
    act(() => result.current.selectPage(true));
    act(() => result.current.setPage(3));
    act(() => result.current.toggleSelected(result.current.pageItems[0].key));
    expect(result.current.selected.size).toBe(6);
    act(() => result.current.clearSelection());
    expect(result.current.selected.size).toBe(0);
  });

  it("toggles the sort as the prototype does", () => {
    const { result } = renderHook(() => useListState(rows, { now: NOW }));
    act(() => result.current.toggleSort("date"));
    expect(result.current.state).toMatchObject({ sort: "date", dir: "asc" });
    act(() => result.current.toggleSort("status"));
    expect(result.current.state).toMatchObject({ sort: "status", dir: "desc" });
  });

  it("announces once, 500 ms after the last change, not on every keystroke", () => {
    const { result } = renderHook(() => useListState(rows, { now: NOW }));
    expect(result.current.announcement).toBe("12 hearings shown");

    act(() => result.current.setQuery("case 1"));
    act(() => vi.advanceTimersByTime(300));
    act(() => result.current.setQuery("case 10"));
    // The results changed twice; nothing has been announced yet.
    expect(result.current.total).toBe(1);
    expect(result.current.announcement).toBe("12 hearings shown");

    act(() => vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS - 1));
    expect(result.current.announcement).toBe("12 hearings shown");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.announcement).toBe("1 hearing shown, filtered");
  });

  it("announces every distinct value only once as it settles", () => {
    const seen: string[] = [];
    const { result } = renderHook(() => {
      const api = useListState(rows, { now: NOW });
      if (seen.at(-1) !== api.announcement) seen.push(api.announcement);
      return api;
    });
    act(() => result.current.setQuery("case 1"));
    act(() => result.current.setQuery("case 10"));
    act(() => vi.advanceTimersByTime(ANNOUNCEMENT_DELAY_MS));
    expect(seen).toEqual(["12 hearings shown", "1 hearing shown, filtered"]);
  });

  it("reads the clock again when the items change when no `now` is given", () => {
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    const today = item({ reference: "today", date: "2026-12-09" });
    const { result, rerender } = renderHook(({ list }) => useListState(list), {
      initialProps: { list: [today] },
    });
    act(() => result.current.setDate("today"));
    expect(result.current.total).toBe(1);
    vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
    rerender({
      list: [today, item({ reference: "other", date: "2026-12-09" })],
    });
    expect(result.current.total).toBe(0);
  });
});

describe("sortAnnouncement", () => {
  it("says the column as its header reads and the direction in words", () => {
    expect(sortAnnouncement("date", "desc", "Case reference")).toBe(
      "Sorted by date, descending"
    );
    expect(sortAnnouncement("status", "asc", "Case reference")).toBe(
      "Sorted by status, ascending"
    );
    expect(sortAnnouncement("ref", "asc", "Case reference")).toBe(
      "Sorted by case reference, ascending"
    );
    expect(sortAnnouncement("ref", "desc", "Title")).toBe(
      "Sorted by title, descending"
    );
  });
});
