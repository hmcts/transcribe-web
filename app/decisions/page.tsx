"use client";

import { useRouter } from "next/navigation";
import React from "react";
import BackupRecovery from "@/components/audio/upload/backup-recovery";
import BackupUploader from "@/components/audio/upload/backup-uploader";
import MeetingsList from "@/components/meetings-list";
import StartNewRecordingButton from "@/components/ui/start-new-recording-button";
import { useDictationHref } from "@/hooks/use-hearing-href";
import { usePageTitle } from "@/hooks/use-page-title";
import { track } from "@/lib/analytics";
import type { AudioBackup } from "@/lib/indexeddb-backup";
import { useDictationEnabled } from "@/providers/runtime-flags";
import { useTranscripts } from "@/providers/transcripts";

// The redirect to Hearings (DIAAT-548, D18) is in layout.tsx, ahead of the
// legacy gates, so none of this page's state exists while redirecting (AC-X15).
export default function DecisionsPage() {
  return <DecisionsContent />;
}

function DecisionsContent() {
  usePageTitle("Decisions");
  const { isLoading, transcriptsMetadata } = useTranscripts();
  const router = useRouter();
  // The workspace's draft with `hearing_workspace` on, else `/record?mode=mic` (DIAAT-556).
  const dictationHref = useDictationHref();
  // With dictation switched off the API refuses the list and re-uploads.
  const dictationEnabled = useDictationEnabled();
  const [retryingBackup, setRetryingBackup] =
    React.useState<AudioBackup | null>(null);

  if (retryingBackup) {
    return (
      <BackupUploader
        backup={retryingBackup}
        onClose={() => setRetryingBackup(null)}
        onUploadSuccess={() => setRetryingBackup(null)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto max-w-5xl px-4 py-4">
          <h1 className="text-xl font-bold text-foreground">Decisions</h1>
        </div>
      </header>

      {dictationEnabled && (
        <div className="mx-auto max-w-5xl space-y-10 px-4 py-8">
          <section>
            <StartNewRecordingButton
              onClick={() => {
                track("start_new_recording_clicked", { mode: "mic" });
                router.push(dictationHref);
              }}
              size="large"
              fullWidth={false}
              className="w-full md:w-auto"
            />
          </section>

          <section className="rounded-xl border border-border bg-card p-4 shadow-xl">
            <MeetingsList
              isLoading={isLoading}
              meetings={transcriptsMetadata}
            />
          </section>

          <BackupRecovery onRetryUpload={setRetryingBackup} />
        </div>
      )}
    </div>
  );
}
