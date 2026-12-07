import { describe, expect, it } from "vitest";
import {
  counted,
  countUnit,
  dayLabel,
  dayName,
  dayReference,
  daysAndRecordings,
  deleteName,
  type NamedDay,
  spokenDayLabel,
  startTime,
} from "@/lib/recording/recording-label";

function named(overrides: Partial<NamedDay> = {}): NamedDay {
  return { dayNumber: 2, hearingDate: "2026-12-01", ...overrides };
}

describe("dayName and dayReference", () => {
  it("is the day alone when its date has one recording", () => {
    const day = named({
      hearingDayNumber: 2,
      recordingNumber: 1,
      recordingsOnDay: 1,
    });
    expect(dayName(day)).toBe("Day 2");
    expect(dayReference(day)).toBe("day 2");
  });

  it("numbers the recording when its date has several", () => {
    const day = named({
      dayNumber: 3,
      hearingDayNumber: 1,
      recordingNumber: 2,
      recordingsOnDay: 2,
    });
    expect(dayName(day)).toBe("Day 1, recording 2");
    expect(dayReference(day)).toBe("day 1, recording 2");
  });

  it("is the recording's place among all, from an API that places none", () => {
    expect(dayName(named({ dayNumber: 3 }))).toBe("Day 3");
  });
});

describe("startTime", () => {
  it("is the time in London, with no date when it is the day's", () => {
    expect(
      startTime(named({ recordingStartedAt: "2026-12-01T14:05:30+00:00" }))
    ).toBe("14:05");
    expect(
      startTime(
        named({
          hearingDate: "2026-07-01",
          recordingStartedAt: "2026-07-01T09:30:00+00:00",
        })
      )
    ).toBe("10:30");
  });

  it("says the date too when the recording started on another", () => {
    expect(
      startTime(
        named({
          hearingDate: "2026-12-02",
          recordingStartedAt: "2026-12-01T14:05:30+00:00",
        })
      )
    ).toBe("1 December 2026, 14:05");
    expect(
      startTime(
        named({
          hearingDate: "2026-07-01",
          recordingStartedAt: "2026-07-01T23:30:00+00:00",
        })
      )
    ).toBe("2 July 2026, 00:30");
  });

  it("is nothing without a time, or with one that is not a time", () => {
    expect(startTime(named())).toBeUndefined();
    expect(
      startTime(named({ recordingStartedAt: "not a time" }))
    ).toBeUndefined();
  });
});

describe("dayLabel", () => {
  it("is the day and its date for a recording that says no more", () => {
    const day = named({
      hearingDayNumber: 2,
      recordingNumber: 1,
      recordingsOnDay: 1,
    });
    expect(dayLabel(day)).toBe("Day 2 · 1 December 2026");
    expect(spokenDayLabel(day)).toBe("Day 2, 1 December 2026");
  });

  it("adds which recording of the date, when it started and which file", () => {
    const day = named({
      hearingDayNumber: 1,
      recordingNumber: 2,
      recordingsOnDay: 2,
      recordingStartedAt: "2026-12-01T14:05:30+00:00",
      recordingFileIndex: 1,
    });
    expect(dayLabel(day)).toBe(
      "Day 1 · 1 December 2026 · Recording 2 of 2 · started 14:05 · file 2"
    );
    expect(spokenDayLabel(day)).toBe(
      "Day 1, 1 December 2026, Recording 2 of 2, started 14:05, file 2"
    );
  });

  it("leaves out the first file of a recording", () => {
    expect(
      dayLabel(
        named({
          hearingDayNumber: 2,
          recordingStartedAt: "2026-12-01T14:05:30+00:00",
          recordingFileIndex: 0,
        })
      )
    ).toBe("Day 2 · 1 December 2026 · started 14:05");
  });
});

describe("counting a hearing's recordings", () => {
  const on = (...dates: string[]) =>
    dates.map((hearingDate) => ({ hearingDate }));

  it("counts days while each date has one recording", () => {
    expect(countUnit(on("2026-12-01", "2026-12-02"))).toBe("day");
    expect(daysAndRecordings(on("2026-12-01", "2026-12-02"))).toBe("2 days");
  });

  it("counts recordings once a date has several", () => {
    const days = on("2026-12-01", "2026-12-01", "2026-12-02");
    expect(countUnit(days)).toBe("recording");
    expect(daysAndRecordings(days)).toBe("2 days, 3 recordings");
    expect(daysAndRecordings(on("2026-12-01", "2026-12-01"))).toBe(
      "1 day, 2 recordings"
    );
  });

  it("says one without an s", () => {
    expect(counted(1, "recording")).toBe("1 recording");
    expect(counted(2, "day")).toBe("2 days");
  });
});

describe("deleteName", () => {
  it("starts with the words its button shows", () => {
    expect(deleteName(named({ hearingDayNumber: 2, recordingsOnDay: 1 }))).toBe(
      "Delete day 2"
    );
    expect(
      deleteName(
        named({ hearingDayNumber: 1, recordingNumber: 2, recordingsOnDay: 2 })
      )
    ).toBe("Delete recording 2 of day 1");
  });
});

describe("startTime across the clock changes", () => {
  it.each([
    ["2026-03-29", "2026-03-29T00:30:00Z", "00:30"],
    ["2026-03-29", "2026-03-29T01:30:00Z", "02:30"],
    ["2026-10-25", "2026-10-25T00:30:00Z", "01:30"],
    ["2026-10-25", "2026-10-25T01:30:00Z", "01:30"],
  ])("on %s, %s is %s in London", (hearingDate, recordingStartedAt, time) => {
    expect(startTime({ hearingDate, recordingStartedAt })).toBe(time);
  });
});
