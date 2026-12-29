"use client";

import { format } from "date-fns";
import { useCallback, useState } from "react";
import type { IacSectionedTranscript } from "@/components/audio/dictation/types";
import type { MeetingRow } from "@/components/meetings-table/types";
import { track } from "@/lib/analytics";
import { apiClient } from "@/lib/api-client";
import { getTranscriptionJobs } from "@/lib/database";
import { toast } from "@/lib/toast";
import type { DialogueEntry } from "@/src/api/generated";

// DIAAT-548a, parity P-12: opening a dictation as a preview sheet. This is the
// logic of `handleOpenMeeting` and `buildFallbackTranscript` that used to sit
// in components/meetings-list.tsx (same request, same fallback to the latest
// job with dialogue entries, same toast text, same `opened_existing_transcript`
// event), moved here by `hearings-18-transcript-preview-hook`. Both the
// Hearings list and the old Decisions list (`meetings-list.tsx`) use it.
//
// The Hearings list reports a failed load through `lib/toast` (D24: an error
// stays until dismissed) and says it in the sheet. The old list keeps its
// behaviour exactly as it was: it passes `onLoadError` to report through its own
// toast, and the sheet then shows its usual "No saved transcript was found."

interface TranscriptViewerResponse {
  messages: IacSectionedTranscript;
  appellantName?: string | null;
}

/** Said in the toast and in the sheet when the saved transcript could not be read (D24). */
export const TRANSCRIPT_LOAD_FAILED = "Failed to load saved transcript";

export const EMPTY_SECTIONED_TRANSCRIPT: IacSectionedTranscript = {
  background: [],
  evidence: [],
  facts: [],
};

export function buildFallbackTranscript(
  entries: DialogueEntry[]
): IacSectionedTranscript {
  return {
    background: entries.map((entry) => {
      const timestampMs =
        typeof entry.start_time === "number"
          ? Math.round(entry.start_time * 1000)
          : undefined;

      return {
        speaker: entry.speaker,
        text: entry.text,
        timestamp:
          timestampMs && timestampMs > 0
            ? format(new Date(timestampMs), "p")
            : "",
        timestampMs,
      };
    }),
    evidence: [],
    facts: [],
  };
}

export function extractAppellantNameFromTitle(title: string): string | null {
  const [appellantName] = title.split(/\s+v\s+/i);
  return appellantName?.trim() || null;
}

export interface TranscriptSheetProps {
  meeting: MeetingRow | null;
  transcript: IacSectionedTranscript;
  appellantName: string | null;
  isLoading: boolean;
  /** Why the transcript could not be read, shown in the sheet as well as in the toast. */
  loadError: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export interface TranscriptPreviewOptions {
  /**
   * Reports a failed load instead of the default (a `lib/toast` error plus the
   * sheet's `loadError`). With it the sheet's `loadError` stays null. The old
   * Decisions list passes its sonner toast here so that it behaves as before.
   */
  onLoadError?: (message: string) => void;
}

export function useTranscriptPreview(options: TranscriptPreviewOptions = {}): {
  openMeeting: (meeting: MeetingRow) => Promise<void>;
  sheetProps: TranscriptSheetProps;
} {
  const [meetingToPreview, setMeetingToPreview] = useState<MeetingRow | null>(
    null
  );
  const [previewTranscript, setPreviewTranscript] =
    useState<IacSectionedTranscript>(EMPTY_SECTIONED_TRANSCRIPT);
  const [previewAppellantName, setPreviewAppellantName] = useState<
    string | null
  >(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { onLoadError } = options;

  const openMeeting = useCallback(
    async (meeting: MeetingRow) => {
      track("opened_existing_transcript", {
        transcriptId: meeting.id,
      });

      setMeetingToPreview(meeting);
      setPreviewTranscript(EMPTY_SECTIONED_TRANSCRIPT);
      setPreviewAppellantName(extractAppellantNameFromTitle(meeting.title));
      setIsPreviewLoading(true);
      setLoadError(null);

      try {
        const sectionedTranscriptResponse = await apiClient.request<
          IacSectionedTranscript | TranscriptViewerResponse
        >(`/transcriptions/${meeting.id}/sectioned-transcript`);

        if (sectionedTranscriptResponse.data) {
          if ("messages" in sectionedTranscriptResponse.data) {
            setPreviewTranscript(sectionedTranscriptResponse.data.messages);
            setPreviewAppellantName(
              sectionedTranscriptResponse.data.appellantName ??
                extractAppellantNameFromTitle(meeting.title)
            );
          } else {
            setPreviewTranscript(sectionedTranscriptResponse.data);
          }
          return;
        }

        const jobs = await getTranscriptionJobs(meeting.id);
        const latestJob = [...jobs]
          .filter((job) => job.dialogue_entries.length > 0)
          .sort((a, b) => {
            const aTime = a.created_datetime
              ? new Date(a.created_datetime).getTime()
              : 0;
            const bTime = b.created_datetime
              ? new Date(b.created_datetime).getTime()
              : 0;
            return bTime - aTime;
          })[0];

        setPreviewTranscript(
          buildFallbackTranscript(latestJob?.dialogue_entries ?? [])
        );
      } catch (error) {
        console.error("Error loading saved transcript:", error);
        if (onLoadError) {
          onLoadError(TRANSCRIPT_LOAD_FAILED);
        } else {
          // The error toast stays until dismissed; the sheet says it too (D24).
          toast.error(TRANSCRIPT_LOAD_FAILED);
          setLoadError(TRANSCRIPT_LOAD_FAILED);
        }
        setPreviewTranscript(EMPTY_SECTIONED_TRANSCRIPT);
        setPreviewAppellantName(extractAppellantNameFromTitle(meeting.title));
      } finally {
        setIsPreviewLoading(false);
      }
    },
    [onLoadError]
  );

  const onOpenChange = useCallback((open: boolean) => {
    if (!open) {
      setMeetingToPreview(null);
      setPreviewTranscript(EMPTY_SECTIONED_TRANSCRIPT);
      setPreviewAppellantName(null);
      setIsPreviewLoading(false);
      setLoadError(null);
    }
  }, []);

  return {
    openMeeting,
    sheetProps: {
      meeting: meetingToPreview,
      transcript: previewTranscript,
      appellantName: previewAppellantName,
      isLoading: isPreviewLoading,
      loadError,
      open: Boolean(meetingToPreview),
      onOpenChange,
    },
  };
}
