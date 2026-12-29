import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatReadableDate,
  isInLastSevenDays,
  isTodayInLondon,
  lastSevenDaysRange,
  londonDayOf,
} from "@/lib/hearings/dates";
import { referenceLabelFor } from "@/lib/hearings/labels";
import {
  buildHearingItems,
  dictationItem,
  type RecordingHearing,
  recordingItem,
  sourcesOf,
} from "@/lib/hearings/list-model";
import {
  normaliseCaseReference,
  sameCaseReference,
} from "@/lib/hearings/normalise";
import {
  addRecordingHref,
  hearingHref,
  hearingsListHref,
} from "@/lib/hearings/routes";
import { HEARING_STATUS_LABEL } from "@/lib/hearings/status";
import { dayStatusNotes, hearingRow } from "@/lib/recording/hearing-rows";
import type { HearingSummary, JobStatus } from "@/lib/recording/types";
import type { TranscriptionMetadata } from "@/src/api/generated/models/TranscriptionMetadata";

const NOW = new Date("2026-12-17T12:00:00Z");

afterEach(() => vi.restoreAllMocks());

const dictation = (
  over: Partial<TranscriptionMetadata> = {}
): TranscriptionMetadata => ({
  id: "d1",
  title: "PA/01234/2026",
  created_datetime: "2026-12-17T09:30:00Z",
  updated_datetime: "2026-12-17T10:00:00Z",
  is_showable_in_ui: true,
  tags: [],
  document_blob_path: null,
  ...over,
});

const day = (
  status: string,
  n: number,
  over: Record<string, unknown> = {}
) => ({
  jobId: `job-${n}`,
  dayNumber: n,
  hearingDate: `2026-12-0${n}`,
  audioFileName: `day${n}.mp3`,
  status: status as JobStatus,
  progressPercent: status === "COMPLETED" ? 100 : 40,
  uploadedAt: `2026-12-0${n}T18:00:00Z`,
  ...over,
});

const summary = (
  days: ReturnType<typeof day>[],
  over: Partial<HearingSummary> = {}
): HearingSummary => ({
  id: "h1",
  caseReference: "PA/01234/2026",
  tribunal: "IAC",
  status: "completed" as HearingSummary["status"],
  dayCount: days.length,
  daysComplete: days.filter((d) => d.status === "COMPLETED").length,
  daysFailed: days.filter((d) => d.status === "FAILED").length,
  days,
  ...over,
});

const recording = (
  hearing: HearingSummary,
  updatedAt: string | null = hearing.updatedAt ?? null
): RecordingHearing => ({ row: hearingRow(hearing), updatedAt });

describe("normaliseCaseReference (D5)", () => {
  it.each([
    ["PA/01234/2026", "pa012342026"],
    ["pa_01234_2026", "pa012342026"],
    [" PA 01234 2026 ", "pa012342026"],
    ["PA-01234-2026", "pa012342026"],
    ["PA.01234,2026", "pa012342026"],
    ["", ""],
    ["   ", ""],
    ["/ - _", ""],
  ])("%j becomes %j", (typed, expected) => {
    expect(normaliseCaseReference(typed)).toBe(expected);
  });

  it("treats the four spellings as one reference and another year as another", () => {
    const spellings = [
      "PA/01234/2026",
      "pa_01234_2026",
      " PA 01234 2026 ",
      "PA-01234-2026",
    ];
    for (const a of spellings) {
      for (const b of spellings) expect(sameCaseReference(a, b)).toBe(true);
      expect(sameCaseReference(a, "PA/01234/2025")).toBe(false);
    }
  });

  it("never matches an empty reference, even with another empty one", () => {
    expect(sameCaseReference("", "")).toBe(false);
    expect(sameCaseReference(null, undefined)).toBe(false);
    expect(normaliseCaseReference(null)).toBe("");
  });

  it("keeps full-width characters comparable", () => {
    expect(normaliseCaseReference("ＰＡ／０１２３４")).toBe("pa01234");
  });
});

describe("the two sources as separate rows (D20)", () => {
  it("maps both sources and never merges equal references", () => {
    const items = buildHearingItems({
      dictations: [dictation()],
      recordings: [recording(summary([day("COMPLETED", 1)]))],
      now: NOW,
    });
    expect(items.map((item) => item.key)).toEqual([
      "dictation:d1",
      "recording:h1",
    ]);
    expect(items[0].reference).toBe(items[1].reference);
    expect(items.map((item) => item.source)).toEqual([
      "dictation",
      "recording",
    ]);
  });

  it("lists a dictation with no recording and a recording with no dictation", () => {
    expect(
      buildHearingItems({ dictations: [dictation()], recordings: [], now: NOW })
    ).toHaveLength(1);
    expect(
      buildHearingItems({
        dictations: [],
        recordings: [recording(summary([day("COMPLETED", 1)]))],
        now: NOW,
      })
    ).toHaveLength(1);
  });

  it("drops dictations that are not showable", () => {
    const items = buildHearingItems({
      dictations: [dictation({ id: "hidden", is_showable_in_ui: false })],
      recordings: [],
      now: NOW,
    });
    expect(items).toEqual([]);
  });

  it("gives the same id in both sources two different keys", () => {
    const items = buildHearingItems({
      dictations: [dictation({ id: "x" })],
      recordings: [recording(summary([day("COMPLETED", 1)], { id: "x" }))],
      now: NOW,
    });
    expect(new Set(items.map((item) => item.key)).size).toBe(2);
  });
});

describe("a dictation row", () => {
  it("takes its reference from the title, or the live default title", () => {
    expect(
      dictationItem(dictation({ title: "  Smith v SSHD " }), NOW).reference
    ).toBe("Smith v SSHD");
    expect(dictationItem(dictation({ title: "   " }), NOW).reference).toBe(
      "Untitled Meeting"
    );
  });

  it("is Draft, or Issued with the Done tag, which is not a hearing type (P-10)", () => {
    const open = dictationItem(dictation({ tags: ["Bail"] }), NOW);
    expect(open.status).toBe("draft");
    expect(open.hearingTypes).toEqual(["Bail"]);
    expect(open.decision.state).toBe("none");
    const done = dictationItem(dictation({ tags: ["Bail", "Done"] }), NOW);
    expect(done.status).toBe("issued");
    expect(HEARING_STATUS_LABEL[done.status]).toBe("Issued");
    expect(done.hearingTypes).toEqual(["Bail"]);
    expect(done.decision.state).toBe("issued");
    expect(done.meeting?.isDone).toBe(true);
  });

  it("opens as a sheet and can be renamed, issued and deleted, downloaded only with a document", () => {
    const without = dictationItem(dictation(), NOW);
    expect(without.open).toEqual({ kind: "sheet" });
    expect(without.can).toEqual({
      rename: true,
      download: false,
      markIssued: true,
      delete: true,
    });
    expect(without.decision.hasDocument).toBe(false);
    const withDoc = dictationItem(
      dictation({ document_blob_path: "docs/a.docx" }),
      NOW
    );
    expect(withDoc.can.download).toBe(true);
    expect(withDoc.decision.hasDocument).toBe(true);
    expect(withDoc.status).toBe("draft");
  });

  it("has the notes of a dictation and no recording", () => {
    const item = dictationItem(dictation(), NOW);
    expect(item.recording.state).toBe("none");
    expect(item.notes).toEqual({ words: null, present: true });
  });

  it("dates by the London day of its creation and the live label", () => {
    // 23:30 UTC on 16 December is 23:30 in London in winter; 00:30 on the 17th in summer.
    expect(
      dictationItem(
        dictation({ created_datetime: "2026-07-01T23:30:00Z" }),
        NOW
      ).date
    ).toBe("2026-07-02");
    const item = dictationItem(dictation(), NOW);
    expect(item.date).toBe("2026-12-17");
    expect(item.dateLabel).toMatch(/^Today at /);
    expect(item.updatedAt).toBe("2026-12-17T10:00:00Z");
    expect(
      dictationItem(dictation({ updated_datetime: null }), NOW).updatedAt
    ).toBe("2026-12-17T09:30:00Z");
  });

  it("is not blank when the date is missing", () => {
    const item = dictationItem(dictation({ created_datetime: null }), NOW);
    expect(item.date).toBeNull();
    expect(item.dateLabel).toBe("Unknown date");
    expect(item.meeting?.createdTimestamp).toBe(0);
  });
});

describe("a recording row", () => {
  it("opens the workspace's Transcript tab with hearing_workspace on, the old page otherwise", () => {
    const hearing = recording(summary([day("COMPLETED", 1)]));
    expect(recordingItem(hearing, true).open).toEqual({
      kind: "href",
      href: "/hearing/h1/transcript",
    });
    expect(recordingItem(hearing, false).open).toEqual({
      kind: "href",
      href: "/recording/jobs/h1",
    });
    const built = buildHearingItems({
      dictations: [],
      recordings: [hearing],
      now: new Date("2026-12-01T12:00:00Z"),
      workspaceOn: true,
    });
    expect(built[0].open).toEqual({
      kind: "href",
      href: "/hearing/h1/transcript",
    });
  });

  it("one day completed is Draft, opens the live job page and can only be deleted", () => {
    const item = recordingItem(recording(summary([day("COMPLETED", 1)])));
    expect(item).toMatchObject({
      key: "recording:h1",
      source: "recording",
      reference: "PA/01234/2026",
      hearingTypes: [],
      status: "draft",
      date: "2026-12-01",
      dateLabel: "1 Dec 2026",
      open: { kind: "href", href: "/recording/jobs/h1" },
      can: { rename: false, download: false, markIssued: false, delete: true },
      recording: { state: "ready" },
      notes: { words: null, present: false },
      decision: { state: "none", hasDocument: false },
    });
  });

  it.each([
    ["PENDING", "transcribing", "processing"],
    ["PROCESSING", "transcribing", "processing"],
    ["COMPLETED", "draft", "ready"],
    ["FAILED", "attention", "failed"],
    ["SOMETHING_NEW", "transcribing", "processing"],
  ])("one day %s shows %s with recording state %s", (status, shown, state) => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const item = recordingItem(
      recording(
        summary([
          day(
            status,
            1,
            status === "FAILED" ? { errorMessage: "Audio unreadable" } : {}
          ),
        ])
      )
    );
    expect(item.status).toBe(shown);
    expect(item.recording.state).toBe(state);
    expect(item.failureNote).toBe(
      status === "FAILED" ? "Audio unreadable" : null
    );
  });

  it("shows progress only while transcribing", () => {
    expect(
      recordingItem(recording(summary([day("PROCESSING", 1)]))).recording
        .progress
    ).toBe(40);
    expect(
      recordingItem(recording(summary([day("COMPLETED", 1)]))).recording
    ).not.toHaveProperty("progress");
  });

  describe("several days (2.4 rows 7 to 9)", () => {
    it("all complete is Draft, with the days counted and a date range", () => {
      const item = recordingItem(
        recording(
          summary([
            day("COMPLETED", 1),
            day("COMPLETED", 2),
            day("COMPLETED", 3),
          ])
        )
      );
      expect(item.status).toBe("draft");
      expect(item.recording).toMatchObject({
        state: "ready",
        days: 3,
        daysComplete: 3,
        daysFailed: 0,
      });
      expect(item.date).toBe("2026-12-03");
      expect(item.dateLabel).toBe("1 to 3 Dec 2026");
    });

    it("one still running is Transcribing, with the in-flight day's progress", () => {
      const item = recordingItem(
        recording(
          summary([
            day("COMPLETED", 1),
            day("PROCESSING", 2, { progressPercent: 65 }),
          ])
        )
      );
      expect(item.status).toBe("transcribing");
      expect(item.recording).toMatchObject({
        state: "processing",
        progress: 65,
        days: 2,
        daysComplete: 1,
      });
    });

    it("a partial hearing (a failed day, the rest done) needs attention and says how many failed", () => {
      const hearing = summary(
        [day("COMPLETED", 1), day("FAILED", 2), day("COMPLETED", 3)],
        { status: "partial" as HearingSummary["status"] }
      );
      const item = recordingItem(recording(hearing));
      expect(item.status).toBe("attention");
      expect(item.recording).toMatchObject({
        state: "failed",
        daysFailed: 1,
        daysComplete: 2,
      });
      // The note is the live one, word for word.
      const live = dayStatusNotes(hearingRow(hearing)).find(
        (n) => n.tone === "error"
      );
      expect(item.failureNote).toBe(live?.text);
      expect(item.failureNote).toBe("1 day failed");
    });

    it('a hearing with some days complete carries the live "N of M days complete" note (P-2)', () => {
      const hearing = summary(
        [day("COMPLETED", 1), day("PROCESSING", 2), day("PENDING", 3)],
        { status: "processing" as HearingSummary["status"] }
      );
      const item = recordingItem(recording(hearing));
      const live = dayStatusNotes(hearingRow(hearing)).find(
        (n) => n.tone === "neutral"
      );
      expect(item.progressNote).toBe(live?.text);
      expect(item.progressNote).toBe("1 of 3 days complete");
      expect(
        recordingItem(recording(summary([day("COMPLETED", 1)]))).progressNote
      ).toBeNull();
    });

    it("a failed day beside one still running needs attention: the failure wins", () => {
      const item = recordingItem(
        recording(summary([day("FAILED", 1), day("PROCESSING", 2)]))
      );
      expect(item.status).toBe("attention");
      expect(item.recording.state).toBe("failed");
    });

    it("every day failed needs attention", () => {
      const item = recordingItem(
        recording(
          summary([day("FAILED", 1), day("FAILED", 2)], {
            status: "failed" as HearingSummary["status"],
          })
        )
      );
      expect(item.status).toBe("attention");
      expect(item.failureNote).toBe("2 days failed");
    });
  });

  it("uses the hearing's own updatedAt, else the latest upload", () => {
    const hearing = summary([day("COMPLETED", 1), day("COMPLETED", 2)]);
    expect(
      recordingItem(recording(hearing, "2026-12-10T08:00:00Z")).updatedAt
    ).toBe("2026-12-10T08:00:00Z");
    expect(recordingItem(recording(hearing, null)).updatedAt).toBe(
      "2026-12-02T18:00:00Z"
    );
  });

  it("falls back to the London day of the upload when a day has no usable date", () => {
    const item = recordingItem(
      recording(summary([day("COMPLETED", 1, { hearingDate: "" })]))
    );
    expect(item.date).toBe("2026-12-01");
    expect(item.dateLabel).toBe("1 Dec 2026");
  });

  it("every status it shows is one of the seven words", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const status of [
      "PENDING",
      "PROCESSING",
      "COMPLETED",
      "FAILED",
      "??",
    ]) {
      const item = recordingItem(recording(summary([day(status, 1)])));
      expect(HEARING_STATUS_LABEL[item.status]).toBeTruthy();
    }
  });
});

describe("sourcesOf (2.3.3)", () => {
  const base = {
    canDictate: true,
    dictationEnabled: true,
    canOwnRecordings: true,
    hasHearingRecordings: true,
    recordingFailed: false,
  };

  it("lists both when both are in use", () => {
    expect(sourcesOf(base)).toEqual({ dictation: "ok", recording: "ok" });
  });

  it("dictation switched off is 'off'; recordings still list", () => {
    expect(sourcesOf({ ...base, dictationEnabled: false })).toEqual({
      dictation: "off",
      recording: "ok",
    });
  });

  it("a jurisdiction without recordings is 'off' for recordings", () => {
    expect(sourcesOf({ ...base, hasHearingRecordings: false })).toEqual({
      dictation: "ok",
      recording: "off",
    });
  });

  it("a role without the permission has 'unused', with no notice to give", () => {
    expect(
      sourcesOf({ ...base, canDictate: false, dictationEnabled: false })
    ).toEqual({ dictation: "unused", recording: "ok" });
    expect(
      sourcesOf({
        ...base,
        canOwnRecordings: false,
        hasHearingRecordings: false,
      })
    ).toEqual({ dictation: "ok", recording: "unused" });
  });

  it("a failed recordings fetch is 'error' and leaves dictation ok", () => {
    expect(sourcesOf({ ...base, recordingFailed: true })).toEqual({
      dictation: "ok",
      recording: "error",
    });
    expect(sourcesOf({ ...base, dictationFailed: true })).toEqual({
      dictation: "error",
      recording: "ok",
    });
  });
});

describe("routes", () => {
  it("builds the add-a-recording addresses of shell-kit", () => {
    expect(addRecordingHref()).toBe("/hearings/add-recording");
    expect(addRecordingHref("abc 1")).toBe(
      "/hearings/add-recording?hearing=abc%201"
    );
  });

  it("sends a recording to its job page and a dictation to the filtered list", () => {
    expect(hearingHref({ source: "recording", id: "h1" })).toBe(
      "/recording/jobs/h1"
    );
    expect(hearingHref({ source: "dictation", id: "d1" })).toBe(
      "/hearings?type=dictation"
    );
    expect(hearingHref({ source: "recording", id: "h1" }, true)).toBe(
      "/hearing/h1/transcript"
    );
    // A dictation has no workspace address of its own here, whatever the flag says.
    expect(hearingHref({ source: "dictation", id: "d1" }, true)).toBe(
      "/hearings?type=dictation"
    );
    expect(hearingsListHref()).toBe("/hearings");
    expect(hearingsListHref("recording")).toBe("/hearings?type=recording");
  });

  it("never sends the Add a recording button back to the list (P-19)", () => {
    expect(addRecordingHref()).not.toBe("/hearings");
  });
});

describe("the reference label (SD-hearings-11)", () => {
  it("is 'Case reference' while the wording is the neutral default", () => {
    expect(referenceLabelFor("Title")).toBe("Case reference");
    expect(referenceLabelFor("  ")).toBe("Case reference");
  });

  it("is the jurisdiction's own wording otherwise", () => {
    expect(referenceLabelFor("Appeal number")).toBe("Appeal number");
  });
});

describe("dates", () => {
  const at = (iso: string) => new Date(iso);

  it("labels a time the way the Decisions list does", () => {
    const now = at("2026-12-17T12:00:00Z");
    expect(formatReadableDate(null, now)).toBe("Unknown date");
    expect(formatReadableDate("not a date", now)).toBe("Unknown date");
    expect(formatReadableDate("2026-12-17T08:00:00", now)).toMatch(
      /^Today at /
    );
    expect(formatReadableDate("2026-12-16T08:00:00", now)).toMatch(
      /^Yesterday at /
    );
    expect(formatReadableDate("2026-12-14T08:00:00", now)).toMatch(
      /^3 days ago at /
    );
    expect(formatReadableDate("2026-11-01T08:00:00", now)).toMatch(
      /^Nov 1, 2026 at /
    );
  });

  it("finds the London day of a moment, not the UTC day", () => {
    expect(londonDayOf("2026-07-01T23:30:00Z")).toBe("2026-07-02");
    expect(londonDayOf("2026-12-01T23:30:00Z")).toBe("2026-12-01");
    expect(londonDayOf(null)).toBeNull();
    expect(londonDayOf("nope")).toBeNull();
  });

  it("computes today and the last seven days in London from the clock it is given", () => {
    expect(isTodayInLondon("2026-12-17", at("2026-12-17T23:59:00Z"))).toBe(
      true
    );
    // 23:30 UTC in July is already tomorrow in London.
    expect(isTodayInLondon("2026-07-02", at("2026-07-01T23:30:00Z"))).toBe(
      true
    );
    expect(isTodayInLondon(null, NOW)).toBe(false);
    expect(lastSevenDaysRange(NOW)).toEqual({
      from: "2026-12-11",
      to: "2026-12-17",
    });
    expect(isInLastSevenDays("2026-12-11", NOW)).toBe(true);
    expect(isInLastSevenDays("2026-12-10", NOW)).toBe(false);
    expect(isInLastSevenDays("2026-12-18", NOW)).toBe(false);
    expect(isInLastSevenDays(null, NOW)).toBe(false);
  });

  it("crosses a month and a year boundary", () => {
    expect(lastSevenDaysRange(at("2027-01-03T12:00:00Z"))).toEqual({
      from: "2026-12-28",
      to: "2027-01-03",
    });
  });
});
