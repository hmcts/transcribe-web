import { describe, expect, it } from "vitest";
import {
  automaticCaseReference,
  caseNumberNamedIn,
  caseReferenceFromName,
  dateNamedIn,
  startedAtNamedIn,
} from "@/lib/recording/recording-name";

// DIAAT-459: the same made-up names as the API's test_recording_names.py.

describe("startedAtNamedIn", () => {
  it.each([
    [
      "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
      "2026-12-01T14:05:30.000Z",
    ],
    [
      "audiostream0000/ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
      "2026-12-01T14:05:30.000Z",
    ],
    [
      "ABC1-1234567-2024_2026-12-01-14.05.30.000-UTC_2.mp3",
      "2026-12-01T14:05:30.000Z",
    ],
    [
      "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-utc_0.M4A",
      "2026-12-01T14:05:30.000Z",
    ],
    [
      "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0",
      "2026-12-01T14:05:30.000Z",
    ],
    [
      "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0 (1).mp4",
      "2026-12-01T14:05:30.000Z",
    ],
    [
      "C:\\Users\\judge\\ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_1.mp4",
      "2026-12-01T14:05:30.000Z",
    ],
    ["_2026-12-01-14.05.30.999-UTC_0.ogg", "2026-12-01T14:05:30.999Z"],
  ])("reads %s", (name, started) => {
    expect(startedAtNamedIn(name)?.toISOString()).toBe(started);
  });

  it.each([
    "clean.wav",
    "PA_50123_2024_hearing.mp3",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-BST_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-GMT_0.mp4",
    "ABC1-000-1234567-2024_0001-01-01-00.00.00.000-UTC_0.mp4",
    "ABC1-000-1234567-2024_0050-06-01-10.00.00.000-UTC_0.mp4",
    "ABC1-000-1234567-2024_1999-12-31-23.59.59.999-UTC_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_\u0663.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30-UTC_0.mp4",
    "ABC1-000-1234567-2024_2026-02-30-14.05.30.000-UTC_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-24.05.30.000-UTC_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.60.30.000-UTC_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.61.000-UTC_0.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_1234.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0_copy.mp4",
    "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4\n",
    `${"x".repeat(1000)}_2026-12-01-14.05.30.000-UTC_0.mp4`,
    "",
  ])("finds nothing in %j", (name) => {
    expect(startedAtNamedIn(name)).toBeNull();
  });
});

describe("dateNamedIn", () => {
  it("is the London date the recording started", () => {
    expect(
      dateNamedIn("ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4")
    ).toBe("2026-12-01");
    expect(
      dateNamedIn("ABC1-000-1234567-2024_2026-07-01-23.30.00.000-UTC_0.mp4")
    ).toBe("2026-07-02");
  });

  it("is null for a name that says nothing", () => {
    expect(dateNamedIn("day2.mp3")).toBeNull();
  });
});

describe("caseNumberNamedIn", () => {
  it.each([
    [
      "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
      "1234567/2024",
    ],
    ["ABC1-1234567-2024_2026-12-01-14.05.30.000-UTC_2.mp3", "1234567/2024"],
    ["ABC1-0001-1234-2024_2026-12-01-14.05.30.000-UTC_0.mp4", "1234/2024"],
    ["ABC1-000-12345_2026-12-01-14.05.30.000-UTC_0.mp4", "12345"],
    ["ABC1-000-AB-12345_2026-12-01-14.05.30.000-UTC_0.mp4", "AB-12345"],
    ["ABC1-XY-12345-2024_2026-12-01-14.05.30.000-UTC_0.mp4", "XY-12345-2024"],
    ["ABC1-000-1234_2026-12-01-14.05.30.000-UTC_0.mp4", "1234"],
    ["ABC1-000-1234567-1999_2026-12-01-14.05.30.000-UTC_0.mp4", "1234567/1999"],
    ["ABC1-000-12345-1850_2026-12-01-14.05.30.000-UTC_0.mp4", "12345-1850"],
    [
      "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0 (1).mp4",
      "1234567/2024",
    ],
    [
      "C:\\Users\\judge\\Downloads\\ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_1.mp4",
      "1234567/2024",
    ],
  ])("reads %s as %s", (name, number) => {
    expect(caseNumberNamedIn(name)).toBe(number);
  });

  it.each([
    "any case at all_2026-12-01-14.05.30.000-UTC_12.wav",
    "_2026-12-01-14.05.30.999-UTC_0.ogg",
    "ABC1_2026-12-01-14.05.30.000-UTC_0.mp4",
    "ABC1-_2026-12-01-14.05.30.000-UTC_0.mp4",
    `${"x".repeat(900)}_2026-12-01-14.05.30.000-UTC_0.mp4`,
    "ABC1-000-1234567-2024_2026-02-30-14.05.30.000-UTC_0.mp4",
    "ABC1-000-1234567-2024.mp4",
    "PA_50123_2024_hearing.mp3",
    `${"x".repeat(1000)}_2026-12-01-14.05.30.000-UTC_0.mp4`,
    "Smith-v-Home Office_2026-12-01-14.05.30.000-UTC_0.mp4",
    "ABC1-000-1234567-2024 copy_2026-12-01-14.05.30.000-UTC_0.mp4",
    "ABC1-000-Müller-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
    "ABC1-000-1234567\u00a02024_2026-12-01-14.05.30.000-UTC_0.mp4",
  ])("finds none in %s", (name) => {
    expect(caseNumberNamedIn(name)).toBeNull();
  });
});

describe("caseReferenceFromName", () => {
  it.each([
    [
      "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4",
      "1234567/2024",
    ],
    [
      "any case at all_2026-12-01-14.05.30.000-UTC_12.wav",
      "any case at all/2026-12-01-14.05.30.000-UTC/12",
    ],
    ["PA_50123_2024_hearing.mp3", "PA/50123/2024/hearing"],
    [
      "Smith-v-Home Office_2026-12-01-14.05.30.000-UTC_0.mp4",
      "Smith-v-Home Office/2026-12-01-14.05.30.000-UTC/0",
    ],
    ["two.dots.wav", "two.dots"],
    ["clean", "clean"],
  ])("fills %s in as %s", (name, caseReference) => {
    expect(caseReferenceFromName(name)).toBe(caseReference);
  });
});

describe("automaticCaseReference", () => {
  it("is the name less what follows its last dot, each _ a /, as the API reads it", () => {
    expect(
      automaticCaseReference(
        "ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0"
      )
    ).toBe("ABC1-000-1234567-2024/2026-12-01-14.05.30");
  });
});
