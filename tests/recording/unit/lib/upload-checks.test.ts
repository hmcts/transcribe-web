import { describe, expect, it } from "vitest";
import {
  firstBytes,
  lengthRefusal,
  refusalOfChosen,
  refusalOfRejected,
  startsAsArchive,
} from "@/lib/recording/upload-checks";
import {
  ARCHIVE,
  EMPTY,
  NOT_AUDIO,
  SEVERAL_FILES,
  UNUSABLE_NAME,
} from "@/lib/recording/upload-failure";

// DIAAT-460: what the recording page refuses before sending any of a file.

const FOUR_HOURS = 4 * 60 * 60;

function rejected(file: File, ...codes: string[]) {
  return { file, errors: codes.map((code) => ({ code, message: code })) };
}

describe("refusalOfRejected", () => {
  it.each([
    ["hearing.zip", "application/zip"],
    ["HEARING.ZIP", ""],
    ["recordings.7z", ""],
    ["recordings.rar", "application/vnd.rar"],
    ["recordings.tar", ""],
    ["recordings.tar.gz", "application/gzip"],
    ["recordings.tgz", ""],
    ["recordings", "application/x-zip-compressed"],
  ])("calls %s (%j) an archive", (name, type) => {
    const file = new File(["x"], name, { type });

    expect(refusalOfRejected([rejected(file, "file-invalid-type")])).toBe(
      ARCHIVE
    );
  });

  it("calls any other file that is not audio by its type", () => {
    const file = new File(["x"], "notes.pdf", { type: "application/pdf" });

    expect(refusalOfRejected([rejected(file, "file-invalid-type")])).toBe(
      NOT_AUDIO
    );
  });

  it("asks for one recording at a time when several are chosen, an archive among them", () => {
    const zip = new File(["x"], "day1.zip", { type: "application/zip" });
    const mp3 = new File(["x"], "day2.mp3", { type: "audio/mpeg" });

    expect(
      refusalOfRejected([
        rejected(zip, "file-invalid-type", "too-many-files"),
        rejected(mp3, "too-many-files"),
      ])
    ).toBe(SEVERAL_FILES);
  });

  it("asks for one at a time for a file refused for being one too many", () => {
    const mp3 = new File(["x"], "day2.mp3", { type: "audio/mpeg" });

    expect(refusalOfRejected([rejected(mp3, "too-many-files")])).toBe(
      SEVERAL_FILES
    );
  });
});

describe("startsAsArchive", () => {
  it.each([
    ["a ZIP", [0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]],
    ["an empty ZIP", [0x50, 0x4b, 0x05, 0x06]],
    ["a RAR", [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]],
    ["a 7-Zip", [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0x00, 0x04]],
    ["a gzip", [0x1f, 0x8b, 0x08, 0x00]],
  ])("knows %s by its first bytes, whatever its name", async (_label, bytes) => {
    const file = new File([new Uint8Array(bytes)], "hearing.mp3", {
      type: "audio/mpeg",
    });

    const head = await firstBytes(file);
    expect(head && startsAsArchive(head)).toBe(true);
  });

  it.each([
    ["an MP3 with an ID3 tag", [0x49, 0x44, 0x33, 0x04, 0x00]],
    ["a WAV", [0x52, 0x49, 0x46, 0x46, 0x24, 0x00]],
    ["an M4A", [0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]],
    ["a file shorter than any signature", [0x50, 0x4b]],
    ["an empty file", []],
  ])("takes %s for what its name says", async (_label, bytes) => {
    const file = new File([new Uint8Array(bytes)], "hearing.mp3", {
      type: "audio/mpeg",
    });

    const head = await firstBytes(file);
    expect(head && startsAsArchive(head)).toBe(false);
  });

  it("reads nothing from a file the browser can no longer read", async () => {
    const unreadable = {
      slice: () => ({
        arrayBuffer: () =>
          Promise.reject(new DOMException("", "NotReadableError")),
      }),
    } as unknown as Blob;

    expect(await firstBytes(unreadable)).toBeNull();
  });
});

// /api/upload's own rules (lib/recording/raw-upload.ts), so that the page
// never sends a file only to be told it cannot be added.
describe("refusalOfChosen", () => {
  const chosen = (name: string, type: string, bytes = 1) =>
    new File([new Uint8Array(bytes)], name, { type });

  it.each([
    ["hearing.mp3", "audio/mpeg"],
    ["hearing.MP3", ""],
    ["hearing.m4a", "audio/x-m4a"],
    ["hearing.mp4", "video/mp4"],
    ["hearing.wav", "audio/wav"],
    ["hearing.ogg", "audio/ogg"],
    ["hearing.flac", "audio/flac"],
  ])("takes %s declared %j", (name, type) => {
    expect(refusalOfChosen(chosen(name, type))).toBeNull();
  });

  it.each([
    ["hearing.opus", "audio/ogg"],
    ["hearing.webm", "audio/webm"],
    ["hearing.mp3", "audio/wav"],
    ["hearing", "audio/mpeg"],
  ])("refuses %s declared %j as not audio it takes", (name, type) => {
    expect(refusalOfChosen(chosen(name, type))).toBe(NOT_AUDIO);
  });

  it.each([
    ["a backslash", "day\\2.mp3"],
    ["a control character", "day\u00072.mp3"],
    ["over 255 characters", `${"a".repeat(252)}.mp3`],
  ])("refuses a name with %s, which the route cannot take", (_label, name) => {
    expect(refusalOfChosen(chosen(name, "audio/mpeg"))).toBe(UNUSABLE_NAME);
  });

  it("refuses an empty file", () => {
    expect(refusalOfChosen(chosen("hearing.mp3", "audio/mpeg", 0))).toBe(EMPTY);
  });

  it.each([
    ["hearing.mp3", "application/zip"],
    ["hearing.zip", "audio/mpeg"],
  ])("refuses %s declared %j as an archive, in an archive's words", (name, type) => {
    expect(refusalOfChosen(chosen(name, type))).toBe(ARCHIVE);
  });
});

// As transcribe-api's check of the file's header (stt/recording_limits.py):
// 2 seconds over the limit, and an MP3's estimate a quarter over, are let by.
describe("lengthRefusal", () => {
  it("takes a recording within the limit, or one whose length or limit is unknown", () => {
    expect(lengthRefusal("hearing.wav", FOUR_HOURS, FOUR_HOURS)).toBeNull();
    expect(lengthRefusal("hearing.wav", undefined, FOUR_HOURS)).toBeNull();
    expect(lengthRefusal("hearing.wav", 3 * FOUR_HOURS, null)).toBeNull();
  });

  it("takes a recording 2 seconds over the limit, and refuses one more", () => {
    expect(lengthRefusal("hearing.wav", FOUR_HOURS + 2, FOUR_HOURS)).toBeNull();
    expect(
      lengthRefusal("hearing.wav", FOUR_HOURS + 2.5, FOUR_HOURS)?.kind
    ).toBe("too_long");
  });

  it("takes an MP3 a quarter over the limit, whose length a browser may only estimate", () => {
    expect(
      lengthRefusal("hearing.MP3", FOUR_HOURS * 1.25, FOUR_HOURS)
    ).toBeNull();
    expect(
      lengthRefusal("hearing.mp3", FOUR_HOURS * 1.25 + 1, FOUR_HOURS)?.kind
    ).toBe("too_long");
  });

  it("takes an MP3 2 seconds over a limit too short for a quarter to be more", () => {
    expect(lengthRefusal("note.mp3", 6, 4)).toBeNull();
    expect(lengthRefusal("note.mp3", 6.5, 4)?.kind).toBe("too_long");
  });

  it("says how long the recording is, what the limit is, and to split it", () => {
    expect(lengthRefusal("hearing.wav", 5.5 * 60 * 60, FOUR_HOURS)).toEqual({
      kind: "too_long",
      title: "This file can't be uploaded",
      message:
        "The recording is 5 hours 30 minutes long. Recordings can be at most 4 hours. Split it into parts shorter than 4 hours and upload each part.",
      retry: false,
      showReference: false,
    });
  });

  it("says a little over the limit for a length that rounds down to it", () => {
    expect(
      lengthRefusal("hearing.wav", FOUR_HOURS + 30, FOUR_HOURS)?.message
    ).toBe(
      "The recording is a little over 4 hours long. Recordings can be at most 4 hours. Split it into parts shorter than 4 hours and upload each part."
    );
  });
});
