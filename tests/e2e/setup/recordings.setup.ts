import { writeFileSync } from "node:fs";
import { test as setup } from "@playwright/test";
import {
  NEEDS_PREVIEW_SIGN_IN,
  previewSignInOffered,
} from "../support/preview-user";
import {
  RECORDINGS,
  RECORDINGS_FILE,
  recordingFileName,
  uploadRecording,
  waitForTranscript,
} from "../support/recordings";

setup(
  "upload a recording for each spec and wait for their transcripts",
  async ({ request }) => {
    setup.skip(!previewSignInOffered(), NEEDS_PREVIEW_SIGN_IN);
    setup.setTimeout(5 * 60_000);

    const ids = Object.fromEntries(
      await Promise.all(
        RECORDINGS.map(
          async (name) =>
            [
              name,
              await uploadRecording(request, recordingFileName(name)),
            ] as const
        )
      )
    );
    await Promise.all(
      Object.values(ids).map((id) => waitForTranscript(request, id))
    );
    writeFileSync(RECORDINGS_FILE, `${JSON.stringify(ids, null, 2)}\n`);
  }
);
