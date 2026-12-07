/**
 * One representative call per analytics event, from real call-site values: the
 * source of tests/fixtures/analytics-events.json (analytics-contract.test.ts) and
 * of the consent-class check (telemetry-contract.test.ts).
 */
import type { AnalyticsEventName, EventPropertiesMap } from "@/lib/analytics";

const TID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

// Typed: adding an event to EventPropertiesMap without a sample fails type-checking.
export const SAMPLES: { [E in AnalyticsEventName]: EventPropertiesMap[E] } = {
  $pageview: { $current_url: `/transcriptions/${TID}` },
  transcription_started: {
    file_type: "video/webm;codecs=vp9,opus",
    source: "backup_retry",
    retry_attempt: 2,
    blob_path: "user-uploads/oid/x.webm",
  },
  opened_existing_transcript: { transcriptId: TID },
  deleted_transcript: { transcriptId: TID },
  renamed_transcript: { transcriptId: TID },
  marked_transcript_done: { transcriptId: TID },
  unmarked_transcript_done: { transcriptId: TID },
  file_upload_selected: { file_type: "", file_size_bytes: 3_000_000_000 },
  file_upload_validation_failed: {
    reason: "file_too_large",
    file_type: "audio/mpeg",
    file_size_bytes: 3_000_000_000,
  },
  error_report_copied: { request_id: "0123456789abcdef0123456789abcdef" },
  error_report_downloaded: { request_id: null },
  start_new_recording_clicked: { mode: "upload" },
};
