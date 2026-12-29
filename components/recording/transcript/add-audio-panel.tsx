"use client";

import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import type { TranscriptionJob } from "@/lib/recording/types";
import { toast } from "@/lib/toast";

interface AddAudioPanelProps {
  hearingId: string;
  onAdded: (job: TranscriptionJob) => void;
  onBusyChange: (busy: boolean) => void;
}

/**
 * "Add audio to this hearing" (DIAAT-428): a recording of another day of the
 * hearing, transcribed on its own, sent through /api/upload like any upload.
 */
export function AddAudioPanel({
  hearingId,
  onAdded,
  onBusyChange,
}: AddAudioPanelProps) {
  const added = (job: TranscriptionJob, file: File) => {
    toast.success(`"${file.name}" added to this hearing`);
    onAdded(job);
  };

  return (
    <section className="mt-8" aria-labelledby="add-audio-heading">
      <h2 id="add-audio-heading" className="mb-1 text-lg font-semibold">
        Add audio to this hearing
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Another recording of this hearing, from a further day or from a day
        already here. It is transcribed on its own and shown under its date.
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
