import { describe, expect, it } from "vitest";
import {
  ALL_DAYS,
  dayOptionLabel,
  hasTranscript,
  isInFlight,
  NO_DAYS,
  shownDayIds,
  withJob,
  withLoadedTranscripts,
  withNewDay,
  withoutDay,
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
