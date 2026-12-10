/**
 * Product analytics (OBS-3: replaces PostHog and Google Tag Manager).
 *
 * `track()` keeps its call-site API, but every event now goes to the first-party
 * telemetry relay (`lib/telemetry-relay`), mapped to a registered event with
 * only controlled attributes (transcribe-api `runtime/telemetry_schema.py`, product events):
 * no names, comments, file names, blob paths or URLs with IDs.
 *
 * Analytics events are sent only with analytics consent (the cookie banner's
 * preference), checked here and again by the relay. Failure events are
 * operational and always sent. No analytics cookies or identifiers are set.
 *
 * Dictation events (speech sessions, autosave, submission) are not tracked here:
 * they are operational and come from `lib/dictation-session` (OBS-4).
 */

import { hasAnalyticsConsent } from "@/lib/analytics-consent";
import {
  type RelayAttributeValue,
  type RelayEvent,
  telemetryRelay,
} from "@/lib/telemetry-relay";

type RecordingMode = "mic" | "screen" | "upload";

export type EventPropertiesMap = {
  $pageview: { $current_url: string };
  transcription_started: {
    file_type: string;
    source: "upload" | "recording" | "backup_retry";
    retry_attempt?: number;
    blob_path?: string;
  };
  opened_existing_transcript: {
    transcriptId: string;
  };
  deleted_transcript: {
    transcriptId: string;
  };
  renamed_transcript: {
    transcriptId: string;
  };
  marked_transcript_done: {
    transcriptId: string;
  };
  unmarked_transcript_done: {
    transcriptId: string;
  };
  file_upload_selected: {
    file_type: string;
    file_size_bytes: number;
  };
  file_upload_validation_failed: {
    // From "archive": a hearing recording refused by the page (DIAAT-460).
    reason:
      | "unsupported_mime_type"
      | "file_too_large"
      | "archive"
      | "several_files"
      | "too_long"
      | "empty"
      | "unreadable"
      | "unusable_name";
    file_type: string;
    file_size_bytes: number;
  };
  error_report_copied: {
    request_id: string | null;
  };
  error_report_downloaded: {
    request_id: string | null;
  };
  start_new_recording_clicked: {
    mode: RecordingMode;
  };
};

export type AnalyticsEventName = keyof EventPropertiesMap;

interface MappedEvent {
  name: string;
  attributes?: Record<string, RelayAttributeValue | null | undefined>;
  durationMs?: number;
  /** Failure events say something is broken: sent without analytics consent. */
  operational?: boolean;
}

const UUID_OR_ID = /^([0-9a-f]{8}-[0-9a-f-]{27,}|[0-9a-f]{16,}|\d+)$/i;

/** A path with its IDs replaced, e.g. `/transcriptions/:id`; no query or fragment. */
export function normaliseRoute(url: string): string {
  let path: string;
  try {
    path = new URL(url, "https://placeholder.invalid").pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  const route = path
    .split("/")
    .map((segment) =>
      UUID_OR_ID.test(segment) ? ":id" : segment.toLowerCase()
    )
    .join("/")
    .replace(/[^a-z0-9/_:.-]/g, "")
    .slice(0, 100);
  return route.startsWith("/") ? route : `/${route}`;
}

/** The MIME type without parameters (`video/webm;codecs=vp9` -> `video/webm`). */
export function fileType(mime: string | undefined): string {
  const type = (mime ?? "").split(";")[0].trim().toLowerCase();
  return /^[a-z]+\/[a-z0-9.+-]{1,60}$/.test(type) ? type : "unknown";
}

// Every mapped event has `name` first (the backend contract test reads them).
const MAPPINGS: {
  [E in AnalyticsEventName]: (props: EventPropertiesMap[E]) => MappedEvent;
} = {
  $pageview: (p) => ({
    name: "page.viewed",
    attributes: { "page.route": normaliseRoute(p.$current_url) },
  }),
  transcription_started: (p) => ({
    name: "upload.transcription_started",
    attributes: {
      "upload.source": p.source,
      "file.type": fileType(p.file_type),
      "upload.retry_attempt": p.retry_attempt,
    },
  }),
  // No transcription ID: browser-sent IDs are unverifiable claims, and the
  // contract allows none on these events.
  opened_existing_transcript: () => ({ name: "transcript.opened" }),
  deleted_transcript: () => ({ name: "transcript.deleted" }),
  renamed_transcript: () => ({ name: "transcript.renamed" }),
  marked_transcript_done: () => ({ name: "transcript.marked_done" }),
  unmarked_transcript_done: () => ({ name: "transcript.unmarked_done" }),
  file_upload_selected: (p) => ({
    name: "upload.file_selected",
    attributes: {
      "file.type": fileType(p.file_type),
      "file.size_bytes": p.file_size_bytes,
    },
  }),
  // Not upload.validation_failed: that is the server's validation stage.
  file_upload_validation_failed: (p) => ({
    name: "upload.file_rejected",
    attributes: {
      "hmcts.error.code": `upload.${p.reason}`,
      "file.type": fileType(p.file_type),
      "file.size_bytes": p.file_size_bytes,
    },
    operational: true,
  }),
  error_report_copied: (p) => ({
    name: "support.error_report_copied",
    attributes: { "hmcts.request.id": p.request_id },
  }),
  error_report_downloaded: (p) => ({
    name: "support.error_report_downloaded",
    attributes: { "hmcts.request.id": p.request_id },
  }),
  start_new_recording_clicked: (p) => ({
    name: "recording.new_clicked",
    attributes: { "dictation.mode": p.mode },
  }),
};

export function track<E extends AnalyticsEventName>(
  eventName: E,
  properties: EventPropertiesMap[E]
): void {
  try {
    const mapping = MAPPINGS[eventName] as
      | ((props: EventPropertiesMap[E]) => MappedEvent)
      | undefined;
    if (!mapping) return;
    const mapped = mapping(properties);
    if (!mapped.operational && !hasAnalyticsConsent()) return;
    const event: RelayEvent = {
      name: mapped.name,
      attributes: mapped.attributes,
      durationMs: mapped.durationMs,
    };
    telemetryRelay.emit(event);
  } catch {
    // Analytics must never break the app.
  }
}
