// DIAAT-460: what the recording page refuses before sending any of a file.
// An archive is caught by its name, its declared type or its first bytes, so
// a ZIP renamed .mp3 is refused in a second rather than after a gigabyte; a
// file /api/upload would refuse for its name, type or size is refused by the
// route's own rules; a recording is refused for its length only where the
// API's own check of the file's header would refuse it
// (stt/recording_limits.py in transcribe-api).

import { describeRecordingLimit } from "@/lib/flags/runtime-flags";
import {
  AUDIO_UPLOAD_TYPES,
  checkUploadType,
  extensionOf,
  isUploadFilename,
} from "@/lib/recording/upload-contract";
import {
  ARCHIVE,
  EMPTY,
  NOT_AUDIO,
  SEVERAL_FILES,
  tooLong,
  UNUSABLE_NAME,
  type UploadFailure,
} from "@/lib/recording/upload-failure";

const ARCHIVE_EXTENSIONS = new Set([
  ".zip",
  ".7z",
  ".rar",
  ".tar",
  ".gz",
  ".tgz",
]);

const ARCHIVE_TYPES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/x-7z-compressed",
  "application/vnd.rar",
  "application/x-rar-compressed",
  "application/x-tar",
  "application/gzip",
  "application/x-gzip",
]);

const ARCHIVE_SIGNATURES: readonly (readonly number[])[] = [
  [0x50, 0x4b, 0x03, 0x04], // ZIP
  [0x50, 0x4b, 0x05, 0x06], // an empty ZIP
  [0x52, 0x61, 0x72, 0x21], // RAR
  [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], // 7-Zip
  [0x1f, 0x8b], // gzip
];

// As transcribe-api's HEADER_TOLERANCE_SECONDS and ESTIMATE_MARGIN: a browser,
// like ffprobe, may only estimate an MP3's length from its size.
const TOLERANCE_SECONDS = 2;
const ESTIMATE_MARGIN = 1.25;

function namedAsArchive(file: File): boolean {
  const type = file.type.split(";")[0].trim().toLowerCase();
  return (
    ARCHIVE_EXTENSIONS.has(extensionOf(file.name)) || ARCHIVE_TYPES.has(type)
  );
}

/** Why the file picker refused what was chosen: several files, an archive, or any other file that is not audio. */
export function refusalOfRejected(
  rejections: readonly { file: File; errors: readonly { code: string }[] }[]
): UploadFailure {
  if (
    rejections.length > 1 ||
    rejections.some(({ errors }) =>
      errors.some(({ code }) => code === "too-many-files")
    )
  ) {
    return SEVERAL_FILES;
  }
  return rejections.length === 1 && namedAsArchive(rejections[0].file)
    ? ARCHIVE
    : NOT_AUDIO;
}

/** The file's first bytes, or null if the browser cannot read it (moved, changed or removed since it was chosen). */
export async function firstBytes(file: Blob): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await file.slice(0, 8).arrayBuffer());
  } catch {
    return null;
  }
}

/** Whether a file starts as an archive does, whatever its name. */
export function startsAsArchive(head: Uint8Array): boolean {
  return ARCHIVE_SIGNATURES.some((signature) =>
    signature.every((byte, index) => head[index] === byte)
  );
}

/** The refusal /api/upload would answer for the file's name, type or size, as words the page can show: an archive's own where its name or type says it is one. */
export function refusalOfChosen(file: File): UploadFailure | null {
  if (!isUploadFilename(file.name)) return UNUSABLE_NAME;
  if (namedAsArchive(file)) return ARCHIVE;
  if (!checkUploadType(file.name, file.type, AUDIO_UPLOAD_TYPES).ok) {
    return NOT_AUDIO;
  }
  return file.size === 0 ? EMPTY : null;
}

/** The refusal of a recording longer than `limitSeconds`, or null where its length or the limit is unknown, or it may be within it. */
export function lengthRefusal(
  filename: string,
  seconds: number | undefined,
  limitSeconds: number | null
): UploadFailure | null {
  if (seconds === undefined || limitSeconds === null) return null;
  const bound =
    extensionOf(filename) === ".mp3"
      ? Math.max(
          limitSeconds * ESTIMATE_MARGIN,
          limitSeconds + TOLERANCE_SECONDS
        )
      : limitSeconds + TOLERANCE_SECONDS;
  if (seconds <= bound) return null;
  const length = describeRecordingLimit(seconds);
  const limit = describeRecordingLimit(limitSeconds);
  return tooLong(
    `The recording is ${length === limit ? `a little over ${limit}` : length} long. ` +
      `Recordings can be at most ${limit}. Split it into parts shorter than ${limit} and upload each part.`
  );
}
