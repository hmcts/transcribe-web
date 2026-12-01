import { describe, expect, it } from "vitest";
import {
  audioDurationMessage,
  computeElapsedSeconds,
  computeProcessingProgress,
  estimatedProcessingSeconds,
  estimateStartedAt,
  formatDuration,
  progressMessages,
} from "@/lib/recording/progress";

describe("formatDuration", () => {
  it("formats hours and minutes together", () => {
    expect(formatDuration(9360)).toBe("2h 36m"); // 2h36m = 9360s, matches the ticket's example
  });

  it("omits minutes when there are none", () => {
    expect(formatDuration(7200)).toBe("2h");
  });

  it("formats minutes only when under an hour", () => {
    expect(formatDuration(2700)).toBe("45m");
  });

  it("rounds to the nearest minute", () => {
    expect(formatDuration(89)).toBe("1m"); // 89s = 1.48m, rounds to nearest -> 1m
  });

  it("shows a friendly message for very short durations", () => {
    expect(formatDuration(10)).toBe("less than a minute");
    expect(formatDuration(0)).toBe("less than a minute");
  });

  it("clamps negative durations to zero", () => {
    expect(formatDuration(-100)).toBe("less than a minute");
  });
});

describe("computeElapsedSeconds", () => {
  it("returns the difference in seconds between now and submittedAt", () => {
    const submittedAt = "2026-07-15T09:00:00Z";
    const now = new Date("2026-07-15T09:10:00Z");
    expect(computeElapsedSeconds(submittedAt, now)).toBe(600);
  });

  it("never returns a negative value", () => {
    const submittedAt = "2026-07-15T09:10:00Z";
    const now = new Date("2026-07-15T09:00:00Z");
    expect(computeElapsedSeconds(submittedAt, now)).toBe(0);
  });

  it("returns 0 for an unparsable timestamp", () => {
    expect(computeElapsedSeconds("not-a-date", new Date())).toBe(0);
  });
});

describe("estimatedProcessingSeconds", () => {
  it("estimates from Azure's ~5x real-time processing rate (audio / 5)", () => {
    // 9360s of audio processes ~5x faster than real time -> 1872s.
    expect(estimatedProcessingSeconds(9360)).toBe(1872);
  });

  it("returns undefined when the audio duration is unknown", () => {
    expect(estimatedProcessingSeconds(undefined)).toBeUndefined();
  });

  it("returns undefined for a non-positive duration", () => {
    expect(estimatedProcessingSeconds(0)).toBeUndefined();
    expect(estimatedProcessingSeconds(-5)).toBeUndefined();
  });
});

describe("computeProcessingProgress", () => {
  it("drives bar and countdown from the same model so they always agree (mid-processing)", () => {
    // est = 9360 / 5 = 1872s. Halfway through (elapsed=936) the bar should
    // read ~50% AND the remaining should be ~half of the estimate — the two
    // are derived from one model, so they can never disagree.
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 936,
      audioDurationSeconds: 9360,
    });
    expect(result.barPercent).toBe(50);
    expect(result.remainingSeconds).toBe(936);
    expect(result.overrun).toBe(false);
  });

  it("reports 100% and no countdown only when COMPLETED", () => {
    const result = computeProcessingProgress({
      status: "COMPLETED",
      elapsedSeconds: 5000,
      audioDurationSeconds: 9360,
    });
    expect(result.barPercent).toBe(100);
    expect(result.remainingSeconds).toBeUndefined();
    expect(result.overrun).toBe(false);
  });

  it("renders no bar for a FAILED job (a failed state is shown separately)", () => {
    const result = computeProcessingProgress({
      status: "FAILED",
      elapsedSeconds: 500,
      audioDurationSeconds: 9360,
    });
    expect(result.barPercent).toBeUndefined();
    expect(result.remainingSeconds).toBeUndefined();
    expect(result.overrun).toBe(false);
  });

  it("holds near 99% with an overrun flag once elapsed passes the estimate", () => {
    // est = 60 / 5 = 12s; elapsed of 100s is well past it (e.g. queue wait).
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 100,
      audioDurationSeconds: 60,
    });
    expect(result.barPercent).toBe(99);
    expect(result.remainingSeconds).toBeUndefined();
    expect(result.overrun).toBe(true);
  });

  it("shows an elapsed-only display (no bar/countdown) when the duration is unknown", () => {
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 300,
      audioDurationSeconds: undefined,
    });
    expect(result.barPercent).toBeUndefined();
    expect(result.remainingSeconds).toBeUndefined();
    expect(result.overrun).toBe(false);
  });

  it("treats PENDING like PROCESSING for the model", () => {
    const result = computeProcessingProgress({
      status: "PENDING",
      elapsedSeconds: 936,
      audioDurationSeconds: 9360,
    });
    expect(result.barPercent).toBe(50);
    expect(result.remainingSeconds).toBe(936);
    expect(result.overrun).toBe(false);
  });

  it("caps the bar below 100 while still processing (never 100 until COMPLETED)", () => {
    // Almost done but not complete: elapsed just below the estimate.
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 1871,
      audioDurationSeconds: 9360, // est = 1872
    });
    expect(result.barPercent).toBeLessThan(100);
    expect(result.barPercent).toBe(99); // round(1871/1872*100)=100 -> capped to 99
    expect(result.remainingSeconds).toBe(1);
  });

  it("decreases the remaining estimate as elapsed time grows", () => {
    const early = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 100,
      audioDurationSeconds: 9360,
    });
    const later = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 500,
      audioDurationSeconds: 9360,
    });
    expect(later.remainingSeconds).toBeLessThan(
      early.remainingSeconds ?? Number.POSITIVE_INFINITY
    );
    expect(later.barPercent).toBeGreaterThan(early.barPercent ?? 0);
  });
});

describe("audioDurationMessage", () => {
  it("formats the ticket's example message", () => {
    expect(audioDurationMessage(9360)).toBe("Transcribing 2h 36m of audio");
  });

  it("returns undefined when duration is unknown", () => {
    expect(audioDurationMessage(undefined)).toBeUndefined();
  });

  it("returns undefined for a non-positive duration", () => {
    expect(audioDurationMessage(0)).toBeUndefined();
    expect(audioDurationMessage(-5)).toBeUndefined();
  });
});

describe("computeProcessingProgress with the API's progress (DIAAT-435)", () => {
  it("shows no time-based bar while a job is queued", () => {
    const result = computeProcessingProgress({
      status: "PENDING",
      elapsedSeconds: 936,
      audioDurationSeconds: 9360,
      progress: { stage: "queued", partsDone: 0 },
    });
    expect(result).toEqual({
      barPercent: undefined,
      remainingSeconds: undefined,
      overrun: false,
    });
  });

  it("shows no time-based bar while the audio is prepared", () => {
    const result = computeProcessingProgress({
      status: "PENDING",
      elapsedSeconds: 5000,
      audioDurationSeconds: 9360,
      progress: { stage: "preparing", partsTotal: 3, partsDone: 0 },
    });
    expect(result).toEqual({
      barPercent: undefined,
      remainingSeconds: undefined,
      overrun: false,
    });
  });

  it("estimates a single part from the 5x model, as before", () => {
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 936,
      audioDurationSeconds: 9360,
      progress: { stage: "transcribing", partsTotal: 1, partsDone: 0 },
    });
    expect(result).toEqual({
      barPercent: 50,
      remainingSeconds: 936,
      overrun: false,
    });
  });

  it("keeps the overrun for a single part past its estimate", () => {
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 2000,
      audioDurationSeconds: 9360,
      progress: { stage: "transcribing", partsTotal: 1, partsDone: 0 },
    });
    expect(result).toEqual({
      barPercent: 99,
      remainingSeconds: undefined,
      overrun: true,
    });
  });

  it("estimates parts transcribed in parallel from one part's length", () => {
    // 18000s in 3 parts: each is 6000s of audio, estimated at 1200s.
    // Half way through the parts: (0 + 3 * 0.5) / 3 = 50%.
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 600,
      audioDurationSeconds: 18000,
      progress: { stage: "transcribing", partsTotal: 3, partsDone: 0 },
    });
    expect(result).toEqual({
      barPercent: 50,
      remainingSeconds: 600,
      overrun: false,
    });
  });

  it("counts the parts done in full and the rest by elapsed time", () => {
    // (1 + 2 * 0.5) / 3 = 67%.
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 600,
      audioDurationSeconds: 18000,
      progress: { stage: "transcribing", partsTotal: 3, partsDone: 1 },
    });
    expect(result.barPercent).toBe(67);
    expect(result.remainingSeconds).toBe(600);
  });

  it("still advances the bar when a part completes after the estimate", () => {
    const progressAt = (partsDone: number) =>
      computeProcessingProgress({
        status: "PROCESSING",
        elapsedSeconds: 5000,
        audioDurationSeconds: 18000,
        progress: { stage: "transcribing", partsTotal: 3, partsDone },
      });
    const none = progressAt(0);
    const two = progressAt(2);
    expect(none.overrun).toBe(true);
    expect(none.remainingSeconds).toBeUndefined();
    expect(two.overrun).toBe(true);
    expect(two.barPercent).toBeGreaterThan(none.barPercent ?? 100);
    expect(two.barPercent).toBeLessThan(100);
  });

  it("never moves back as the parts pass their estimate", () => {
    const progressAt = (elapsedSeconds: number) =>
      computeProcessingProgress({
        status: "PROCESSING",
        elapsedSeconds,
        audioDurationSeconds: 18000,
        progress: { stage: "transcribing", partsTotal: 3, partsDone: 0 },
      }).barPercent ?? 0;
    // One part is estimated at 1200s.
    expect(progressAt(1199)).toBeLessThanOrEqual(progressAt(1200));
    expect(progressAt(1199)).toBe(95);
  });

  it("never reaches 100 while a part is left", () => {
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 100000,
      audioDurationSeconds: 18000,
      progress: { stage: "transcribing", partsTotal: 50, partsDone: 49 },
    });
    expect(result.barPercent).toBe(99);
  });

  it("shows the parts done when the length is unknown", () => {
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 600,
      audioDurationSeconds: undefined,
      progress: { stage: "transcribing", partsTotal: 4, partsDone: 1 },
    });
    expect(result).toEqual({
      barPercent: 25,
      remainingSeconds: undefined,
      overrun: false,
    });
  });

  it("holds at 99% while the transcript is assembled", () => {
    const result = computeProcessingProgress({
      status: "PROCESSING",
      elapsedSeconds: 100000,
      audioDurationSeconds: 18000,
      progress: { stage: "assembling", partsTotal: 3, partsDone: 3 },
    });
    expect(result).toEqual({
      barPercent: 99,
      remainingSeconds: undefined,
      overrun: false,
    });
  });

  it("is complete and failed as the status says", () => {
    expect(
      computeProcessingProgress({
        status: "COMPLETED",
        elapsedSeconds: 0,
        progress: { stage: "completed", partsTotal: 3, partsDone: 3 },
      }).barPercent
    ).toBe(100);
    expect(
      computeProcessingProgress({
        status: "FAILED",
        elapsedSeconds: 0,
        progress: { stage: "failed", partsTotal: 3, partsDone: 1 },
      }).barPercent
    ).toBeUndefined();
  });
});

describe("estimateStartedAt", () => {
  it("counts a job being transcribed from when it was submitted", () => {
    expect(
      estimateStartedAt("2026-07-15T09:00:00Z", {
        stage: "transcribing",
        partsTotal: 1,
        partsDone: 0,
        submittedAt: "2026-07-15T09:20:00Z",
      })
    ).toBe("2026-07-15T09:20:00Z");
  });

  it("falls back to the upload without a submission time or progress", () => {
    expect(
      estimateStartedAt("2026-07-15T09:00:00Z", {
        stage: "transcribing",
        partsTotal: 1,
        partsDone: 0,
      })
    ).toBe("2026-07-15T09:00:00Z");
    expect(estimateStartedAt("2026-07-15T09:00:00Z", undefined)).toBe(
      "2026-07-15T09:00:00Z"
    );
  });
});

describe("progressMessages", () => {
  it("is the audio duration message without the API's progress", () => {
    expect(progressMessages(9360, undefined)).toEqual([
      "Transcribing 2h 36m of audio",
    ]);
    expect(progressMessages(undefined, undefined)).toEqual([]);
  });

  it("says what each stage is doing", () => {
    expect(progressMessages(9360, { stage: "queued", partsDone: 0 })).toEqual([
      "Waiting to start",
    ]);
    expect(
      progressMessages(9360, { stage: "preparing", partsDone: 0 })
    ).toEqual(["Preparing audio…"]);
    expect(
      progressMessages(9360, {
        stage: "assembling",
        partsTotal: 3,
        partsDone: 3,
      })
    ).toEqual(["Finishing…"]);
  });

  it("keeps the audio duration message for a single part", () => {
    expect(
      progressMessages(9360, {
        stage: "transcribing",
        partsTotal: 1,
        partsDone: 0,
      })
    ).toEqual(["Transcribing 2h 36m of audio"]);
  });

  it("counts the parts of a split recording", () => {
    expect(
      progressMessages(18000, {
        stage: "transcribing",
        partsTotal: 3,
        partsDone: 1,
      })
    ).toEqual(["Transcribing 5h of audio", "1 of 3 parts transcribed"]);
    expect(
      progressMessages(undefined, {
        stage: "transcribing",
        partsTotal: 3,
        partsDone: 0,
      })
    ).toEqual(["0 of 3 parts transcribed"]);
  });
});
