import { readFileSync } from "node:fs";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { STATE_DIR } from "./preview-user";

export const RECORDINGS_FILE = `${STATE_DIR}/recordings.json`;

/** A recording of its own for each spec that needs one, so no spec sees another's edits. */
export const RECORDINGS = [
  "audio-skip-controls",
  "baseline-wer",
  "dashboard",
  "low-confidence-hover",
  "low-confidence-resolve",
  "modification-history",
  "review-panel",
  "segment-accept",
  "segment-edit",
  "speaker-rename",
  "sync-highlight-toggle",
  "transcript",
  "transcript-search",
  "transcript-search-days",
] as const;

export type RecordingName = (typeof RECORDINGS)[number];

/**
 * The dates of the days of a spec's hearing, where it has more than one. The
 * spec's recording is the first day, and the setup adds a recording to its
 * hearing for each other day while the API takes them (hearingDaysFlag). It
 * refuses them with its multi_day_hearings flag off, and the spec skips: the
 * other specs need not wait on a flag they do not use.
 */
export const HEARING_DAYS: Partial<Record<RecordingName, readonly string[]>> = {
  "transcript-search-days": ["2026-11-23", "2026-11-24"],
};

export const RECORDING_SECONDS = 30;

// A preview's Speech stub transcribes every recording to these two segments, whatever
// the audio, each from its own speaker, and flags one word of the first as low confidence.
export const FIRST_SEGMENT_START = "Good morning, this is a";
export const SECOND_SEGMENT =
  "No real audio was sent to Azure Speech for this job.";

export function recordingFileName(name: RecordingName): string {
  return `e2e-${name}.wav`;
}

export function recordingId(name: RecordingName): string {
  const ids = JSON.parse(readFileSync(RECORDINGS_FILE, "utf8")) as Partial<
    Record<RecordingName, string>
  >;
  const id = ids[name];
  if (!id) {
    throw new Error(`No recording "${name}" in ${RECORDINGS_FILE}`);
  }
  return id;
}

// A preview never sends it to Azure Speech, so silence will do.
export function silentWav(seconds: number): Buffer {
  const sampleRate = 8000;
  const dataBytes = sampleRate * seconds * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataBytes, 40);
  return Buffer.concat([header, Buffer.alloc(dataBytes)]);
}

export interface RecordingUpload {
  seconds?: number;
  // Without one, the upload is a new hearing.
  hearingId?: string;
  // YYYY-MM-DD. Without one, the API dates the day today, in London.
  hearingDate?: string;
}

export async function uploadRecording(
  request: APIRequestContext,
  fileName: string,
  { seconds = RECORDING_SECONDS, hearingId, hearingDate }: RecordingUpload = {}
): Promise<string> {
  const audio = silentWav(seconds);
  const response = await request.post("/api/upload", {
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Upload-Filename": fileName,
      "X-Upload-Size": String(audio.length),
      "X-Upload-Content-Type": "audio/wav",
      "X-Audio-Duration-Seconds": String(seconds),
      ...(hearingId && { "X-Hearing-Id": hearingId }),
      ...(hearingDate && { "X-Hearing-Date": hearingDate }),
    },
    data: audio,
  });
  expect(response.status(), await response.text()).toBe(201);
  const { job } = (await response.json()) as { job: { id: string } };
  return job.id;
}

/** The ids of the recordings of a spec's hearing, its own first: a new hearing takes that id too. */
export async function uploadHearing(
  request: APIRequestContext,
  name: RecordingName
): Promise<string[]> {
  const fileName = recordingFileName(name);
  const [firstDate, ...otherDates] = HEARING_DAYS[name] ?? [];
  const hearingId = await uploadRecording(request, fileName, {
    hearingDate: firstDate,
  });
  // Flags it cannot read leave the hearing one day: every journey waits on this
  // setup, and only the two-day search needs the flag.
  if (otherDates.length === 0 || (await hearingDaysFlag(request)) !== true) {
    return [hearingId];
  }
  const others = await Promise.all(
    otherDates.map((hearingDate) =>
      uploadRecording(request, fileName, { hearingId, hearingDate })
    )
  );
  return [hearingId, ...others];
}

export const HEARING_DAYS_OFF =
  "This preview's API has days of a hearing off (its multi_day_hearings flag)";

/**
 * Whether the API takes further days of a hearing, or null if its flags cannot
 * be read. The deployment sets its multi_day_hearings flag, and a system
 * administrator can change it in Admin.
 */
async function hearingDaysFlag(
  request: APIRequestContext
): Promise<boolean | null> {
  const response = await request.get("/api/flags").catch(() => null);
  if (!response?.ok()) return null;
  const flags = (await response.json().catch(() => null)) as {
    multi_day_hearings?: boolean;
  } | null;
  return flags ? flags.multi_day_hearings === true : null;
}

/** For the spec that needs the flag, which fails if the flags cannot be read. */
export async function hearingDaysOn(
  request: APIRequestContext
): Promise<boolean> {
  const on = await hearingDaysFlag(request);
  expect(on, "the API's flags, from GET /api/flags").not.toBeNull();
  return on === true;
}

const TRANSCRIPT_TIMEOUT_MS = 180_000;

export async function waitForTranscript(
  request: APIRequestContext,
  jobId: string
): Promise<void> {
  await expect
    .poll(
      async () => {
        const response = await request.get(`/api/jobs/${jobId}`);
        expect(response.status(), await response.text()).toBe(200);
        const { job } = (await response.json()) as { job: { status: string } };
        if (job.status === "FAILED") {
          throw new Error(`Recording ${jobId} failed to transcribe`);
        }
        return job.status;
      },
      {
        message: `the transcript of recording ${jobId}`,
        timeout: TRANSCRIPT_TIMEOUT_MS,
        intervals: [2_000, 5_000],
      }
    )
    .toBe("COMPLETED");
}

export async function openRecording(
  page: Page,
  name: RecordingName
): Promise<void> {
  const id =
    test.info().retry > 0
      ? await freshRecording(page.request, name)
      : recordingId(name);
  await page.goto(`/recording/jobs/${id}`);
  await expect(
    page.getByRole("heading", { name: "Transcript", exact: true })
  ).toBeVisible();
}

/**
 * A text box the transcript's editors open, not one elsewhere on the page: with
 * multi_day_hearings on, the form to add a day has a date field.
 */
export function transcriptTextbox(page: Page): Locator {
  return page.locator("[data-day-id]").getByRole("textbox");
}

// The setup uploads each spec's recording once, and a failed attempt may have saved
// edits to it, so a retry starts from a recording of its own.
async function freshRecording(
  request: APIRequestContext,
  name: RecordingName
): Promise<string> {
  test.info().setTimeout(test.info().timeout + TRANSCRIPT_TIMEOUT_MS);
  const ids = await uploadHearing(request, name);
  await Promise.all(ids.map((id) => waitForTranscript(request, id)));
  return ids[0];
}
