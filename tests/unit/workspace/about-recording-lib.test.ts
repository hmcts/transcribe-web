import { describe, expect, it } from "vitest";
import {
  awaitsTranscript,
  changeCount,
  drawerDay,
  passageCount,
  speakersOf,
} from "@/lib/workspace/about-recording";
import { hearingOf } from "../../recording/unit/hearing-fixtures";
import { dayJob } from "./drawers-harness";

// DIAAT-557 (workspace-8): what the drawers work out from the hearing the workspace holds.

describe("drawerDay", () => {
  const hearing = hearingOf([
    dayJob("day-1", { segments: undefined }),
    dayJob("day-2"),
  ]);

  it("is the day the player is on", () => {
    expect(drawerDay(hearing, "day-1")?.id).toBe("day-1");
  });

  it("falls back to the first day with a transcript, then to the first day", () => {
    expect(drawerDay(hearing, undefined)?.id).toBe("day-2");
    expect(drawerDay(hearing, "deleted-day")?.id).toBe("day-2");
    const none = hearingOf([dayJob("a", { segments: undefined })]);
    expect(drawerDay(none, undefined)?.id).toBe("a");
  });
});

describe("speakersOf and passageCount", () => {
  it("lists each speaker once, in the order they first speak, leaving announcements out", () => {
    const [day] = hearingOf([
      dayJob("d", {
        segments: [
          {
            id: "1",
            speaker: "Judge",
            speakerColor: "#111",
            text: "a",
            startTime: 0,
            duration: 1,
          },
          {
            id: "2",
            speaker: "Appellant",
            speakerColor: "#222",
            text: "b",
            startTime: 1,
            duration: 1,
          },
          {
            id: "3",
            speaker: "Judge",
            speakerColor: "#111",
            text: "c",
            startTime: 2,
            duration: 1,
          },
          {
            id: "4",
            speaker: "Unknown speaker",
            speakerColor: "#333",
            text: "",
            startTime: 3,
            duration: 1,
            kind: "announcement",
            repeatCount: 2,
            repeats: [],
          },
        ],
      }),
    ]).days;
    expect(speakersOf(day)).toEqual([
      { name: "Judge", color: "#111", segmentId: "1" },
      { name: "Appellant", color: "#222", segmentId: "2" },
    ]);
    expect(passageCount(day)).toBe(3);
  });

  it("is empty for a day with no transcript", () => {
    const [day] = hearingOf([dayJob("d", { segments: undefined })]).days;
    expect(speakersOf(day)).toEqual([]);
    expect(passageCount(day)).toBe(0);
  });
});

describe("changeCount and awaitsTranscript", () => {
  it("counts the changes of the days that have a transcript", () => {
    const hearing = hearingOf([
      dayJob("a"),
      dayJob("b", { segments: undefined }),
      dayJob("c"),
    ]);
    expect(changeCount(hearing.days)).toBe(2);
  });

  it("knows a day still to be read in full", () => {
    const [day] = hearingOf([dayJob("a", { segments: undefined })]).days;
    expect(awaitsTranscript(day, new Set())).toBe(true);
    // Read, and found empty: not waiting.
    expect(awaitsTranscript(day, new Set(["a"]))).toBe(false);
    const [pending] = hearingOf([
      dayJob("p", { status: "PROCESSING", segments: undefined }),
    ]).days;
    expect(awaitsTranscript(pending, new Set())).toBe(false);
  });
});
