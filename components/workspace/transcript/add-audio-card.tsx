"use client";

import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import type { TranscriptionJob } from "@/lib/recording/types";
import { toast } from "@/lib/toast";

/**
 * "Add audio to this hearing" (DIAAT-428, 557; prototype 2550): a card under the transcript.
 * The upload form stays in the card, as on the old page (the live `AddAudioPanel`): the file, the
 * date of the hearing and "Add to this hearing", sent through /api/upload like any upload, so no
 * page change is needed. The heading keeps the id `add-audio-heading`, which the header menu's
 * "Add a recording (another day)" moves focus to. Shown only with `multi_day_hearings`.
 */
export function AddAudioCard({
  hearingId,
  onAdded,
  onBusyChange,
}: {
  hearingId: string;
  onAdded: (job: TranscriptionJob) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const added = (job: TranscriptionJob, file: File) => {
    toast.success(`"${file.name}" added to this hearing`);
    onAdded(job);
  };

  return (
    <section
      className="mt-8 rounded-lg border border-border p-5"
      aria-labelledby="add-audio-heading"
      data-slot="add-audio-card"
    >
      <h2 id="add-audio-heading" className="text-base font-semibold">
        Add audio to this hearing
      </h2>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        Another day, or a second recording of a day. It is transcribed on its
        own and shown under its date.
      </p>
      <div className="max-w-xl">
        <AudioUpload
          hearingId={hearingId}
          onUploaded={added}
          onBusyChange={onBusyChange}
          askHearingDate
          submitLabel="Add to this hearing"
        />
      </div>
    </section>
  );
}
