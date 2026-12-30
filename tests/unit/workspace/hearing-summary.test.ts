import { afterEach, describe, expect, it, vi } from "vitest";
import type { TranscriptionJob } from "@/lib/recording/types";
import {
  DeleteHearingFailed,
  deleteDescription,
  deleteRecordingHearing,
  deleteTitle,
  NOT_EVERY_RECORDING_DELETED,
} from "@/lib/workspace/delete-hearing";
import { dayCountText, hearingDateText } from "@/lib/workspace/summary";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

const job = (id: string): TranscriptionJob => ({
  id,
  caseReference: "PA/05217/2025",
  tribunal: "First-tier Tribunal",
  audioFileName: `${id}.wav`,
  status: "COMPLETED",
  progressPercent: 100,
  uploadedAt: "2026-01-15T10:00:00Z",
});

describe("the header summary", () => {
  it("gives one date and no day count for one day", () => {
    const h = hearingOf([job("a")], ["2026-11-12"]);
    expect(hearingDateText(h)).toBe("12 November 2026");
    expect(dayCountText(h)).toBeNull();
  });

  it("gives the first and last date and the day count for several days", () => {
    const h = hearingOf(
      [job("a"), job("b"), job("c")],
      ["2026-11-14", "2026-11-12", "2026-11-13"]
    );
    expect(hearingDateText(h)).toBe("12 November 2026 to 14 November 2026");
    expect(dayCountText(h)).toBe("3 days");
  });

  it("counts recordings when two share a date, and gives one date", () => {
    const h = hearingOf([job("a"), job("b")], ["2026-11-12", "2026-11-12"]);
    expect(hearingDateText(h)).toBe("12 November 2026");
    expect(dayCountText(h)).toBe("1 day, 2 recordings");
  });
});

describe("delete hearing words", () => {
  it("names the hearing in the title", () => {
    expect(deleteTitle("PA/05217/2025")).toBe("Delete PA/05217/2025?");
  });

  it("says what is deleted, in the live words, and that it cannot be undone", () => {
    expect(deleteDescription("PA/05217/2025", 1, "day")).toBe(
      "This will permanently delete the audio file and transcript for “PA/05217/2025”. Any notes or decision saved with the hearing are deleted too. This cannot be undone."
    );
    expect(deleteDescription("PA/05217/2025", 3, "day")).toBe(
      "This will permanently delete all 3 days of audio and their transcripts for “PA/05217/2025”. Any notes or decision saved with the hearing are deleted too. This cannot be undone."
    );
    expect(deleteDescription("PA/05217/2025", 2, "recording")).toContain(
      "all 2 recordings of audio"
    );
  });

  it("with hearing records off, says that any saved notes and decision go too, not that there are some", () => {
    const text = deleteDescription("X", 2, "day");
    expect(text).toContain(
      "Any notes or decision saved with the hearing are deleted too."
    );
    expect(text).not.toMatch(/decision draft|Dictations/);
  });
});

describe("delete hearing words with hearing_records on (D4)", () => {
  const on = { hearingRecords: true };

  it("names the audio, transcript, notes and decision draft, the versions, and that dictations are kept", () => {
    expect(deleteDescription("X/1", 1, "day", on)).toBe(
      "This will permanently delete the audio file, transcript, notes and decision draft for “X/1”, and every saved version of the decision. Dictations linked to it are kept. This cannot be undone."
    );
    expect(deleteDescription("X/1", 3, "day", on)).toContain(
      "all 3 days of audio and their transcripts, the notes and decision draft"
    );
  });

  it("names no audio for a hearing with no day", () => {
    const text = deleteDescription("X/1", 0, "day", on);
    expect(text).toContain("the notes and decision draft for “X/1”");
    expect(text).not.toMatch(/audio|transcript/);
  });

  it("names an issued decision when there is one", () => {
    expect(
      deleteDescription("X/1", 1, "day", { ...on, issuedDecision: true })
    ).toContain(
      "Its decision is issued, and the issued decision is permanently deleted too."
    );
    expect(deleteDescription("X/1", 1, "day", on)).not.toContain("issued");
  });

  it("names an issued version kept by a decision made a draft again (DIAAT-542)", () => {
    expect(
      deleteDescription("X/1", 1, "day", { ...on, issuedVersion: true })
    ).toContain(
      "Its decision was issued before, and the issued version is permanently deleted too."
    );
  });
});

describe("deleteRecordingHearing", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("calls DELETE on the hearing's route", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await deleteRecordingHearing("h/1");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/hearings/h%2F1",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("treats 404 as already gone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("{}", { status: 404 }))
    );
    await expect(deleteRecordingHearing("h1")).resolves.toBeUndefined();
  });

  it("uses the route's sentence for a 502, else the fixed one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: "Some day was kept. Try again." }),
          {
            status: 502,
          }
        )
      )
    );
    await expect(deleteRecordingHearing("h1")).rejects.toThrow(
      "Some day was kept. Try again."
    );
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("nope", { status: 500 }))
    );
    await expect(deleteRecordingHearing("h1")).rejects.toThrow(
      NOT_EVERY_RECORDING_DELETED
    );
  });

  it("fails with the fixed sentence when the request itself fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    const error = await deleteRecordingHearing("h1").catch((e) => e);
    expect(error).toBeInstanceOf(DeleteHearingFailed);
    expect(error.message).toBe(NOT_EVERY_RECORDING_DELETED);
  });
});
