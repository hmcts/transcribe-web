import { writeFileSync } from "node:fs";
import { test as setup } from "@playwright/test";
import {
  NEEDS_PREVIEW_SIGN_IN,
  previewSignInOffered,
} from "../support/preview-user";
import {
  RECORDINGS,
  RECORDINGS_FILE,
  uploadHearing,
  waitForTranscript,
} from "../support/recordings";

setup(
  "upload a recording for each spec and wait for their transcripts",
  async ({ request }) => {
    setup.skip(!previewSignInOffered(), NEEDS_PREVIEW_SIGN_IN);
    setup.setTimeout(5 * 60_000);

    const hearings = await Promise.all(
      RECORDINGS.map((name) => uploadHearing(request, name))
    );
    await Promise.all(
      hearings.flat().map((id) => waitForTranscript(request, id))
    );
    const ids = Object.fromEntries(
      RECORDINGS.map((name, index) => [name, hearings[index][0]])
    );
    writeFileSync(RECORDINGS_FILE, `${JSON.stringify(ids, null, 2)}\n`);
  }
);
