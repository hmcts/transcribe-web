import type { MeetingRow } from "@/components/meetings-table/types";
import type { JobStageProgress } from "@/lib/recording/types";

// DIAAT-548a: the one typed boundary the Hearings list, Today and the palette
// consume. Phase 1 builds items from two live sources (dictations and
// recording hearings); Phase 2 (the hearing summary API, D29) swaps the
// adapter without touching components. See docs/hearing-status-mapping.md for
// how `status` is decided.

export type HearingSource = "dictation" | "recording";

// The seven words of the vocabulary (D3), as keys. Labels live in status.ts.
export type HearingStatus =
  | "draft"
  | "transcribing"
  | "review"
  | "drafting"
  | "ready"
  | "issued"
  | "attention";

export type RecordingState = "none" | "processing" | "ready" | "failed";

// Not the same thing as HearingStatus "draft": this is the state of the
// decision document of a hearing.
export type DecisionState = "none" | "draft" | "ready" | "issued";

export interface HearingListItem {
  /** `${source}:${id}`; unique, used for selection. */
  key: string;
  source: HearingSource;
  /** Dictation (transcription) id, or recording hearing id. */
  id: string;
  /** Recording: case reference. Dictation: its title (Phase 1). */
  reference: string;
  /** Dictation: tags that are not "Done". Recording: []. */
  hearingTypes: string[];
  /** null in Phase 1 (not in live list data). */
  templateName?: string | null;
  /** Never set in Phase 1 (no source). Render only what the API gives (D12). */
  party?: string | null;
  /** Recording rows: the audio file names of the hearing and of each day, for search (parity P-2). */
  audioFileNames?: string[];
  /** ISO date (yyyy-mm-dd) the Date column and the date chips use. */
  date: string | null;
  dateLabel: string;
  updatedAt: string | null;
  recording: {
    state: RecordingState;
    progress?: number;
    /**
     * Recording rows in flight: what the Today card needs to say how far the
     * transcription has got (DIAAT-552b). That is the job in flight (the day
     * in progress for a hearing of several days).
     */
    job?: {
      uploadedAt: string;
      audioDurationSeconds?: number;
      progress?: JobStageProgress;
    };
    days?: number;
    daysComplete?: number;
    daysFailed?: number;
    /** null = not known (Phase 1). */
    reviewCount?: number | null;
    /**
     * A transcript that is ready whose passage count the summary API does not have yet (its
     * `passages_to_check` is null: the count is worked out after the transcript is ready, and
     * may not be done in time). Set by the summary adapter only; Phase 1 never knows a count and
     * never sets it. The UI says "Checking passages" and never a count.
     */
    passagesPending?: boolean;
  };
  /** words null = not known. */
  notes: { words: number | null; present: boolean };
  decision: {
    state: DecisionState;
    missing?: number | null;
    hasDocument: boolean;
    /**
     * Where the state comes from (summary API only): "decision" is a decision of its own that can
     * be continued, "dictation" is only the state of a submitted dictation (no draft to resume).
     */
    source?: "decision" | "dictation" | null;
    /**
     * A version of its decision was issued, also when it is a draft again after "Make a new version"
     * (DIAAT-542): the hearing can't be deleted.
     */
    hasIssuedVersion?: boolean;
  };
  /**
   * What a screen reader calls this hearing where the reference alone would not tell two apart
   * (see names.ts): the reference with the date when it is the placeholder or is shared. Never
   * shown. Set once for the whole list by `useHearingList`; read with `accessibleNameOf`.
   */
  accessibleName?: string;
  /** Always computed by lib/hearings/status.ts, never set by hand. */
  status: HearingStatus;
  /** For example "1 day failed", or the recording's error text. */
  failureNote?: string | null;
  /** Recording rows of several days: "2 of 3 days complete" while some are (parity P-2). */
  progressNote?: string | null;
  /** Dictation rows only: the live row the preview sheet needs. */
  meeting?: MeetingRow;
  open: { kind: "href"; href: string } | { kind: "sheet" };
  /**
   * A hearing entity with no recording day (made by New hearing): the recording route
   * `DELETE /api/hearings/{id}` does not know it, so Delete goes to `DELETE /api/hearing-records/{id}`
   * (D4). Unset for every other row.
   */
  deleteVia?: "hearing-record";
  can: {
    rename: boolean;
    download: boolean;
    markIssued: boolean;
    delete: boolean;
  };
}
