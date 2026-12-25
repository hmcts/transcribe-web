import { type ReactNode, useMemo } from "react";
import {
  useProvideWorkspaceExtras,
  type WorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { ExportTranscriptHost } from "@/components/workspace/transcript/export-transcript";
import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import {
  HearingWorkspaceProvider,
  useWorkspace,
} from "@/components/workspace/workspace-context";
import { WorkspaceDrawers } from "@/components/workspace/workspace-drawers";
import type { Hearing, TranscriptionJob } from "@/lib/recording/types";

/** A day with a transcript, the accuracy figures and the lists the drawers read. */
export function dayJob(
  id: string,
  ...rest: Partial<TranscriptionJob>[]
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    audioDurationSeconds: 3725,
    transcriptionDurationSeconds: 840,
    modelDisplayName: "Base model - en-GB",
    segments: [
      {
        id: `${id}-s1`,
        speaker: "Judge",
        speakerColor: "#1d4ed8",
        text: "Good morning everyone.",
        startTime: 3,
        duration: 5,
        confidence: 0.95,
      },
      {
        id: `${id}-s2`,
        speaker: "Appellant",
        speakerColor: "#b45309",
        text: "Good morning.",
        startTime: 829,
        duration: 4,
        confidence: 0.58,
        correctedText: "Good morning, sir.",
        correctionHistory: [
          {
            kind: "segment",
            timestamp: "2026-11-11T10:00:00Z",
            previousText: "Good morning.",
            newText: "Good morning, sir.",
          },
        ],
      },
    ],
    accuracy: {
      confidenceScore: 78.4,
      wordsTranscribed: 18240,
      lowConfidenceCount: 1,
      confidenceThreshold: 65,
      hasCorrections: false,
      hasBaseline: false,
    },
    lowConfidenceSegments: [
      {
        speaker: "Appellant",
        speakerColor: "#b45309",
        confidence: 0.58,
        startTime: 829,
      },
    ],
    ...Object.assign({}, ...rest),
  };
}

function Extras({ extras }: { extras: WorkspaceExtras }) {
  const value = useMemo(() => extras, [extras]);
  useProvideWorkspaceExtras(value);
  return null;
}

/** Buttons that open the drawers the way the toolbar, the footer line and the menu do. */
function Openers() {
  const workspace = useWorkspace();
  return (
    <>
      <button type="button" onClick={() => workspace?.openAbout?.()}>
        Open about
      </button>
      <button type="button" onClick={() => workspace?.openHistory?.()}>
        Open history
      </button>
    </>
  );
}

/**
 * The shell as the workspace mounts it: the provider, the handle the Transcript tab publishes,
 * the extras, the tab, and the drawers.
 */
export function DrawersInWorkspace({
  hearing,
  extras,
  children,
}: {
  hearing: Hearing;
  extras?: WorkspaceExtras;
  children?: ReactNode;
}) {
  return (
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        {extras ? <Extras extras={extras} /> : null}
        <TranscriptHandleProvider>
          <Openers />
          <TranscriptTab />
          <WorkspaceDrawers />
          <ExportTranscriptHost />
          {children}
        </TranscriptHandleProvider>
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}
