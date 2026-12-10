import { describe, expect, it } from "vitest";
import {
  ALL_DAYS,
  dayOptionLabel,
  hasTranscript,
  isInFlight,
  NO_DAYS,
  placesOf,
  shownDayIds,
  withJob,
  withLoadedTranscripts,
  withNewDay,
  withoutDay,
  withoutTranscript,
  withSummaryDates,
} from "@/lib/recording/hearing-days";
import type {
  Hearing,
  HearingDay,
  HearingSummary,
} from "@/lib/recording/types";

function day(
  id: string,
  dayNumber: number,
  hearingDate: string,
  uploadedAt = `${hearingDate}T09:00:00Z`
): HearingDay {
  return {
    id,
    hearingId: "h",
    dayNumber,
    hearingDate,
    caseReference: "PA/1",
    tribunal: "T",
    audioFileName: `${id}.mp3`,
    uploadedAt,
    status: "COMPLETED",
    segments: [],
  };
}

const HEARING: Hearing = {
  id: "h",
  caseReference: "PA/1",
  tribunal: "T",
  status: "completed",
  days: [day("a", 1, "2026-11-10"), day("b", 2, "2026-11-12")],
};

const order = (hearing: Hearing) =>
  hearing.days.map((d) => [d.id, d.dayNumber, d.hearingDate]);

describe("day states", () => {
  it("is in flight while pending or processing", () => {
    expect(isInFlight({ ...day("a", 1, "x"), status: "PENDING" })).toBe(true);
    expect(isInFlight({ ...day("a", 1, "x"), status: "PROCESSING" })).toBe(
      true
    );
    expect(isInFlight(day("a", 1, "x"))).toBe(false);
  });

  it("has a transcript once completed with segments", () => {
    expect(hasTranscript(day("a", 1, "x"))).toBe(true);
    expect(hasTranscript({ ...day("a", 1, "x"), segments: undefined })).toBe(
      false
    );
    expect(hasTranscript({ ...day("a", 1, "x"), status: "FAILED" })).toBe(
      false
    );
  });
});

describe("withJob", () => {
  it("puts the job in its day's place, keeping the day's number and date", () => {
    const next = withJob(HEARING, {
      ...day("b", 9, "1999-01-01"),
      status: "FAILED",
    });
    expect(order(next)).toEqual(order(HEARING));
    expect(next.days[1].status).toBe("FAILED");
  });
});

describe("withLoadedTranscripts", () => {
  const segment = {
    id: "s1",
    speaker: "Judge",
    speakerColor: "#000000",
    text: "Said on a.",
    startTime: 0,
    duration: 1,
  };
  const accuracy = {
    confidenceScore: 90,
    wordsTranscribed: 3,
    lowConfidenceCount: 0,
    confidenceThreshold: 85,
    hasCorrections: false,
    hasBaseline: false,
  };

  it("keeps the transcript each day already had, in the order read again", () => {
    const loaded: Hearing = {
      ...HEARING,
      days: [
        { ...day("a", 1, "2026-11-10"), segments: [segment], accuracy },
        { ...day("b", 2, "2026-11-12"), segments: undefined },
      ],
    };
    const readAgain: Hearing = {
      ...HEARING,
      days: [
        { ...day("b", 1, "2026-11-01"), segments: undefined },
        { ...day("a", 2, "2026-11-10"), segments: undefined },
        { ...day("c", 3, "2026-11-20"), segments: undefined },
      ],
    };

    const next = withLoadedTranscripts(readAgain, loaded);

    expect(next.days.map((d) => [d.id, d.dayNumber, d.segments])).toEqual([
      ["b", 1, undefined],
      ["a", 2, [segment]],
      ["c", 3, undefined],
    ]);
    expect(next.days[1].accuracy).toEqual(accuracy);
  });

  it("prefers a transcript that came with the hearing", () => {
    const fresh = { ...segment, text: "Corrected." };
    const next = withLoadedTranscripts(
      {
        ...HEARING,
        days: [{ ...day("a", 1, "2026-11-10"), segments: [fresh] }],
      },
      {
        ...HEARING,
        days: [{ ...day("a", 1, "2026-11-10"), segments: [segment] }],
      }
    );
    expect(next.days[0].segments).toEqual([fresh]);
  });
});

describe("withNewDay", () => {
  it("puts the new day in date order and numbers the days again", () => {
    const next = withNewDay(HEARING, {
      ...day("c", 0, "2026-11-11"),
      status: "PENDING",
      segments: undefined,
    });
    expect(order(next)).toEqual([
      ["a", 1, "2026-11-10"],
      ["c", 2, "2026-11-11"],
      ["b", 3, "2026-11-12"],
    ]);
    expect(next.days[1].hearingId).toBe("h");
  });

  it("puts a day of the same date after the ones uploaded before it", () => {
    const next = withNewDay(
      HEARING,
      day("c", 0, "2026-11-10", "2026-11-13T09:00:00Z")
    );
    expect(next.days.map((d) => d.id)).toEqual(["a", "c", "b"]);
  });
});

describe("withoutDay", () => {
  it("numbers the days left again", () => {
    expect(order(withoutDay(HEARING, "a"))).toEqual([["b", 1, "2026-11-12"]]);
  });
});

describe("withoutTranscript", () => {
  it("lets one day's transcript go, as if it had not been loaded", () => {
    const loaded: Hearing = {
      ...HEARING,
      days: HEARING.days.map((d) => ({
        ...d,
        accuracy: {
          confidenceScore: 90,
          wordsTranscribed: 0,
          lowConfidenceCount: 0,
          confidenceThreshold: 85,
          hasCorrections: false,
          hasBaseline: false,
        },
        lowConfidenceSegments: [],
      })),
    };

    const next = withoutTranscript(loaded, "a");

    expect(next.days[0]).toEqual({
      ...loaded.days[0],
      segments: undefined,
      accuracy: undefined,
      lowConfidenceSegments: undefined,
    });
    expect(hasTranscript(next.days[0])).toBe(false);
    expect(next.days[1]).toBe(loaded.days[1]);
  });
});

describe("withSummaryDates", () => {
  const summary = (days: [string, number, string][]): HearingSummary => ({
    id: "h",
    caseReference: "PA/1",
    tribunal: "T",
    status: "completed",
    dayCount: days.length,
    daysComplete: days.length,
    daysFailed: 0,
    days: days.map(([jobId, dayNumber, hearingDate]) => ({
      jobId,
      dayNumber,
      hearingDate,
      audioFileName: "x",
      status: "COMPLETED",
      progressPercent: 100,
      uploadedAt: "2026-11-10T09:00:00Z",
    })),
  });

  it("takes the API's order and dates, keeping each day's transcript", () => {
    const next = withSummaryDates(
      HEARING,
      summary([
        ["b", 1, "2026-11-01"],
        ["a", 2, "2026-11-10"],
      ])
    );
    expect(next && order(next)).toEqual([
      ["b", 1, "2026-11-01"],
      ["a", 2, "2026-11-10"],
    ]);
    expect(next?.days[0].segments).toEqual([]);
  });

  it("is null when the API has a day the page has not loaded", () => {
    expect(
      withSummaryDates(
        HEARING,
        summary([
          ["a", 1, "2026-11-10"],
          ["b", 2, "2026-11-12"],
          ["c", 3, "2026-11-13"],
        ])
      )
    ).toBeNull();
  });
});

describe("dayOptionLabel", () => {
  it("names the day as its heading does: number, date and file", () => {
    expect(dayOptionLabel(day("b", 2, "2026-11-11"))).toBe(
      "Day 2, 11 November 2026 (b.mp3)"
    );
  });
});

describe("shownDayIds", () => {
  const days = [day("a", 1, "2026-11-10"), day("b", 2, "2026-11-11")];

  it("shows every day for All", () => {
    expect([...shownDayIds(days, ALL_DAYS)]).toEqual(["a", "b"]);
  });

  it("shows no day for None", () => {
    expect(shownDayIds(days, NO_DAYS).size).toBe(0);
  });

  it("shows only the chosen day", () => {
    expect([...shownDayIds(days, "b")]).toEqual(["b"]);
  });

  it("shows every day again once the chosen day has gone", () => {
    expect([...shownDayIds(days, "deleted")]).toEqual(["a", "b"]);
  });
});

// DIAAT-459: a day of the hearing is a date, and the recordings of a date are
// in the order they started.
describe("days by date", () => {
  const started = (iso: string, fileIndex = 0) => ({
    recordingStartedAt: iso,
    recordingFileIndex: fileIndex,
  });
  const places = (hearing: Hearing) =>
    hearing.days.map((d) => [
      d.id,
      d.dayNumber,
      d.hearingDayNumber,
      d.recordingNumber,
      d.recordingsOnDay,
    ]);

  it("places each day by its date in the order given", () => {
    expect(
      placesOf([
        { hearingDate: "2026-12-01" },
        { hearingDate: "2026-12-01" },
        { hearingDate: "2026-12-02" },
      ])
    ).toEqual([
      { hearingDayNumber: 1, recordingNumber: 1, recordingsOnDay: 2 },
      { hearingDayNumber: 1, recordingNumber: 2, recordingsOnDay: 2 },
      { hearingDayNumber: 2, recordingNumber: 1, recordingsOnDay: 1 },
    ]);
    expect(placesOf([])).toEqual([]);
  });

  const ONE_PLACE = {
    hearingDayNumber: 1,
    recordingNumber: 1,
    recordingsOnDay: 1,
  };

  it("puts a recording added in the order the recordings of its date started", () => {
    const afternoon = {
      ...day("pm", 1, "2026-12-01", "2026-12-02T09:00:00Z"),
      ...started("2026-12-01T14:05:30Z"),
      ...ONE_PLACE,
    };
    const hearing: Hearing = { ...HEARING, days: [afternoon] };
    const morning = {
      ...day("am", 0, "2026-12-01", "2026-12-02T10:00:00Z"),
      ...started("2026-12-01T10:02:11Z"),
    };

    expect(places(withNewDay(hearing, morning))).toEqual([
      ["am", 1, 1, 1, 2],
      ["pm", 2, 1, 2, 2],
    ]);
  });

  it("puts the files of one recording in their order, and an unnamed one by its upload", () => {
    const second = {
      ...day("file-2", 1, "2026-12-01", "2026-12-02T09:00:00Z"),
      ...started("2026-12-01T10:00:00Z", 1),
    };
    const first = {
      ...day("file-1", 2, "2026-12-01", "2026-12-02T10:00:00Z"),
      ...started("2026-12-01T10:00:00Z", 0),
    };
    const unnamed = day("plain", 3, "2026-12-01", "2026-12-01T12:00:00Z");
    const hearing: Hearing = { ...HEARING, days: [second] };

    const next = withNewDay(withNewDay(hearing, unnamed), first);
    expect(next.days.map((d) => d.id)).toEqual(["file-1", "file-2", "plain"]);
  });

  it("places the days left again once one is deleted", () => {
    const hearing: Hearing = {
      ...HEARING,
      days: [
        { ...day("a", 1, "2026-12-01"), ...ONE_PLACE, recordingsOnDay: 2 },
        {
          ...day("b", 2, "2026-12-01"),
          ...ONE_PLACE,
          recordingNumber: 2,
          recordingsOnDay: 2,
        },
        { ...day("c", 3, "2026-12-02"), ...ONE_PLACE, hearingDayNumber: 2 },
      ],
    };
    expect(places(withoutDay(hearing, "a"))).toEqual([
      ["b", 1, 1, 1, 1],
      ["c", 2, 2, 1, 1],
    ]);
  });

  it("places nothing by date for an API that does not", () => {
    const hearing: Hearing = {
      ...HEARING,
      days: [day("a", 1, "2026-12-01"), day("b", 2, "2026-12-02")],
    };
    const added = withNewDay(
      hearing,
      day("c", 0, "2026-12-01", "2026-12-03T09:00:00Z")
    );
    expect(places(added)).toEqual([
      ["a", 1, undefined, undefined, undefined],
      ["c", 2, undefined, undefined, undefined],
      ["b", 3, undefined, undefined, undefined],
    ]);
    expect(places(withoutDay(added, "a"))[0]).toEqual([
      "c",
      1,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("keeps what a day's name said when its job is read from an API that sends nothing", () => {
    const placed = {
      ...day("a", 1, "2026-12-01"),
      ...started("2026-12-01T14:05:30Z", 1),
    };
    const next = withJob(
      { ...HEARING, days: [placed] },
      day("a", 1, "2026-12-01")
    );
    expect([
      next.days[0].recordingStartedAt,
      next.days[0].recordingFileIndex,
    ]).toEqual(["2026-12-01T14:05:30Z", 1]);
  });

  it("keeps a day's place when its job is read again", () => {
    const placed = {
      ...day("a", 1, "2026-12-01"),
      hearingDayNumber: 1,
      recordingNumber: 2,
      recordingsOnDay: 2,
    };
    const next = withJob({ ...HEARING, days: [placed] }, day("a", 9, "x"));
    expect(places(next)).toEqual([["a", 1, 1, 2, 2]]);
  });

  it("takes each day's place from the API's summary after a date change", () => {
    const summary: HearingSummary = {
      id: "h",
      caseReference: "PA/1",
      tribunal: "T",
      status: "completed",
      dayCount: 2,
      daysComplete: 2,
      daysFailed: 0,
      days: [
        {
          jobId: "b",
          dayNumber: 1,
          hearingDate: "2026-11-12",
          hearingDayNumber: 1,
          recordingNumber: 1,
          recordingsOnDay: 2,
          audioFileName: "b.mp3",
          status: "COMPLETED",
          progressPercent: 100,
          uploadedAt: "2026-11-12T09:00:00Z",
        },
        {
          jobId: "a",
          dayNumber: 2,
          hearingDate: "2026-11-12",
          hearingDayNumber: 1,
          recordingNumber: 2,
          recordingsOnDay: 2,
          audioFileName: "a.mp3",
          status: "COMPLETED",
          progressPercent: 100,
          uploadedAt: "2026-11-10T09:00:00Z",
        },
      ],
    };
    const next = withSummaryDates(HEARING, summary);
    expect(next && places(next)).toEqual([
      ["b", 1, 1, 1, 2],
      ["a", 2, 1, 2, 2],
    ]);
  });

  it("names a day in the selector as its heading does", () => {
    expect(
      dayOptionLabel({
        ...day("pm", 2, "2026-12-01"),
        hearingDayNumber: 1,
        recordingNumber: 2,
        recordingsOnDay: 2,
        ...started("2026-12-01T14:05:30Z"),
      })
    ).toBe("Day 1, 1 December 2026, Recording 2 of 2, started 14:05 (pm.mp3)");
  });
});
