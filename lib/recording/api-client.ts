import "server-only";
import { refusalCodeIn } from "@/lib/access/refusals";
import { JURISDICTION_HEADER, ROLE_HEADER } from "@/lib/jurisdiction-session";
import type { BackendAuthContext } from "./auth-utils";
import { multipartFileBody, type UploadFile } from "./multipart";
import { automaticCaseReference } from "./recording-name";
import { colorForSpeaker } from "./speaker-color";
import type {
  AnnouncementLine,
  CorrectionEntry,
  DayPlace,
  Hearing,
  HearingDay,
  HearingStatus,
  HearingSummary,
  JobStage,
  JobStageProgress,
  JobStatus,
  LowConfidenceSegment,
  PhraseAlternatives,
  TranscriptAccuracy,
  TranscriptionJob,
  TranscriptSegment,
  Word,
  WordCorrection,
} from "./types";

export { colorForSpeaker } from "./speaker-color";

// Server-only client for the transcription_svc backend. Never import this
// from a "use client" component — it reads the backend API key, which must
// not reach the browser bundle. Route handlers under app/api/** are the
// bridge between client components and this module.

interface BackendWordInfo {
  text: string;
  start_time: number;
  end_time: number;
  confidence: number;
}

interface BackendWordCorrection {
  start_word_index: number;
  end_word_index: number;
  text: string;
}

interface BackendCorrectionEntry {
  timestamp: string;
  kind: string;
  previous_text: string;
  new_text: string;
  start_word_index?: number | null;
  end_word_index?: number | null;
  previous_phrase?: string | null;
  new_phrase?: string | null;
}

interface BackendNBestCandidate {
  text: string;
  confidence?: number | null;
  lexical?: string | null;
}

interface BackendPhraseAlternatives {
  start_word_index?: number | null;
  end_word_index?: number | null;
  candidates: BackendNBestCandidate[];
}

interface BackendDialogueEntry {
  id: string;
  speaker: string;
  text: string;
  start_time: number;
  end_time: number;
  confidence?: number | null;
  corrected_text?: string | null;
  word_corrections?: BackendWordCorrection[] | null;
  correction_history?: BackendCorrectionEntry[] | null;
  words?: BackendWordInfo[] | null;
  alternatives?: BackendPhraseAlternatives[] | null;
  accepted?: boolean;
  // DIAAT-458. Absent from an API before it.
  kind?: string | null;
  repeat_count?: number | null;
  repeats?: BackendAnnouncementLine[] | null;
}

interface BackendAnnouncementLine {
  text: string;
  start_time: number;
  end_time: number;
  known?: boolean;
}

interface BackendAccuracy {
  confidence_score: number;
  words_transcribed: number;
  low_confidence_count: number;
  confidence_threshold: number;
  has_corrections: boolean;
  word_error_rate: number | null;
  corrected_percent: number | null;
  has_baseline: boolean;
  baseline_word_error_rate: number | null;
}

interface BackendNeedsReviewItem {
  speaker: string;
  start_time: number;
  confidence: number;
  job_id?: string | null;
}

// DIAAT-435. Optional: an API before it has none.
interface BackendJobProgress {
  stage: string;
  parts_total: number | null;
  parts_done: number;
  submitted_at: string | null;
}

interface BackendJob {
  job_id: string;
  status: string;
  created_at: string;
  progress?: BackendJobProgress | null;
  updated_at: string | null;
  dialogue_entries: BackendDialogueEntry[] | null;
  accuracy: BackendAccuracy | null;
  needs_review: BackendNeedsReviewItem[] | null;
  error_message: string | null;
  metadata: Record<string, unknown>;
  audio_duration_seconds: number | null;
  transcription_duration_seconds: number | null;
  model_identifier: string | null;
  model_display_name: string | null;
  hearing_id?: string | null;
  hearing_date?: string | null;
  recording_started_at?: string | null;
  recording_file_index?: number | null;
  idempotency_key?: string | null;
}

interface BackendJobList {
  jobs: BackendJob[];
  total: number;
  limit: number;
  offset: number;
}

interface BackendHearingFields {
  hearing_id: string;
  created_at: string | null;
  updated_at: string | null;
  case_reference: string | null;
  tribunal: string | null;
  status: string;
  day_count: number;
  days_complete: number;
  days_failed: number;
}

interface BackendDayPlace {
  hearing_day_number?: number | null;
  recording_number?: number | null;
  recordings_on_day?: number | null;
}

interface BackendHearingDay extends BackendJob, BackendDayPlace {
  hearing_id: string;
  hearing_date: string;
  day_number: number;
}

interface BackendHearing extends BackendHearingFields {
  days: BackendHearingDay[];
}

interface BackendHearingDaySummary extends BackendDayPlace {
  job_id: string;
  day_number: number;
  hearing_date: string;
  audio_file_name: string | null;
  status: string;
  created_at: string;
  progress?: BackendJobProgress | null;
  audio_duration_seconds: number | null;
  transcription_duration_seconds: number | null;
  model_identifier: string | null;
  model_display_name: string | null;
  error_message: string | null;
  recording_started_at?: string | null;
  recording_file_index?: number | null;
}

interface BackendHearingSummary extends BackendHearingFields {
  days: BackendHearingDaySummary[];
}

interface BackendHearingList {
  hearings: BackendHearingSummary[];
  total: number;
  limit: number;
  offset: number;
}

interface BackendUpload {
  audio_url: string;
  blob_name: string;
}

export class BackendApiError extends Error {
  constructor(
    message: string,
    public status: number,
    // The id the API logged the failure under, from its error body.
    public requestId?: string,
    // The refusal's machine-readable code (`context_changed`, `user_deactivated`, ...),
    // from `{detail: {code}}`, so a route can pass on the ones the browser must see.
    public code?: string,
    // The API's `detail` when it is a string (see detailOf). Not for the
    // browser as it is: a route passes on only the ones it knows are written
    // for the user (UploadRefusedError).
    public detail?: string
  ) {
    super(message);
    this.name = "BackendApiError";
  }
}

/**
 * DIAAT-460: POST /api/v1/jobs gave no answer, or failed on the API's side,
 * after the recording was stored: its job may have been made all the same,
 * under the upload's reference (its idempotency key).
 */
export class SubmitUnconfirmedError extends Error {
  constructor(cause: unknown) {
    super("Whether the job was created is not known", { cause });
    this.name = "SubmitUnconfirmedError";
  }
}

/**
 * POST /api/v1/uploads refused the audio file because of the file itself
 * (DIAAT-408): 413 for a file over the API's size limit, 422 for one that is
 * not a supported or decodable audio file or is longer than the API allows
 * ("The recording is 4 hours 12 minutes long. Recordings can be at most 4
 * hours."). The API writes each `detail` for the user to read, so the upload
 * route (backendFailed) passes it on. Only the upload step throws this: the
 * same statuses from any other API call keep the route's fixed message.
 */
export class UploadRefusedError extends BackendApiError {
  constructor(cause: BackendApiError, detail: string) {
    super(cause.message, cause.status, cause.requestId, cause.code, detail);
    this.name = "UploadRefusedError";
  }
}

// The API's error bodies are {"detail": ..., "request_id": ...}
// (transcribe-api's runtime/exception_handlers.py).
function requestIdOf(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && "request_id" in parsed) {
      const { request_id } = parsed;
      return typeof request_id === "string" && request_id !== ""
        ? request_id
        : undefined;
    }
  } catch {
    // Not JSON: a proxy's error page, say.
  }
  return undefined;
}

// The API's own message for why it refused a request, when `detail` is a
// string: the ones the upload route writes for the user to read. A
// validation error's `detail` is a list of internal field errors, never one.
function detailOf(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && "detail" in parsed) {
      const { detail } = parsed;
      return typeof detail === "string" && detail.trim() !== ""
        ? detail
        : undefined;
    }
  } catch {
    // Not JSON: a proxy's error page, say.
  }
  return undefined;
}

function refusalCodeOf(body: string): string | undefined {
  try {
    return refusalCodeIn(JSON.parse(body));
  } catch {
    return undefined;
  }
}

function backendUrl(): string {
  return process.env.BACKEND_INTERNAL_URL ?? "http://localhost:8001";
}

// Raw fetch against the backend — returns the Response as-is regardless of
// status, so a caller that needs to forward non-2xx statuses verbatim (e.g.
// audio range requests, where 206/404/416 all need to reach the browser
// with their real status and headers intact) can do so without them being
// turned into a thrown error first. Most callers want backendFetch()
// instead, which throws on non-2xx for the common "this should always
// succeed" case.
//
// Route handlers and server components pass the context from
// lib/recording/auth-utils.ts. With a session, its bearer token is sent; the
// backend authenticates from that token alone. Without one, no Authorization
// header is sent and the backend answers 401 (or, in local development, uses
// its mock identity).
async function rawBackendFetch(
  path: string,
  init: RequestInit | undefined,
  auth: BackendAuthContext | null
): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  // Never let a caller-supplied header stand in for the session's token.
  delete headers.Authorization;
  delete headers.authorization;
  if (auth?.bearerToken) {
    headers.Authorization = `Bearer ${auth.bearerToken}`;
  }
  // DIAAT-334: the tab's jurisdiction; the API refuses another's material.
  if (auth?.jurisdiction) {
    headers[JURISDICTION_HEADER] = auth.jurisdiction;
  }
  if (auth?.role) {
    headers[ROLE_HEADER] = auth.role;
  }
  return fetch(`${backendUrl()}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}

async function backendFetch(
  path: string,
  init: RequestInit | undefined,
  auth: BackendAuthContext | null
): Promise<Response> {
  const response = await rawBackendFetch(path, init, auth);

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new BackendApiError(
      `Backend request to ${path} failed: ${response.status} ${body}`,
      response.status,
      requestIdOf(body),
      refusalCodeOf(body),
      detailOf(body)
    );
  }

  return response;
}

const STATUS_MAP: Record<string, JobStatus> = {
  pending: "PENDING",
  submitted: "PROCESSING",
  running: "PROCESSING",
  succeeded: "COMPLETED",
  failed: "FAILED",
};

// The backend doesn't report fractional batch progress, so processing jobs
// show a fixed stage-based estimate rather than a precise percentage.
const PROGRESS_BY_STATUS: Record<string, number> = {
  pending: 0,
  submitted: 25,
  running: 60,
  succeeded: 100,
  failed: 100,
};

const JOB_STAGES: readonly JobStage[] = [
  "queued",
  "preparing",
  "transcribing",
  "assembling",
  "completed",
  "failed",
];

function toJobProgress(
  progress: BackendJobProgress | null | undefined
): JobStageProgress | undefined {
  if (!progress || !JOB_STAGES.includes(progress.stage as JobStage)) {
    return undefined;
  }
  return {
    stage: progress.stage as JobStage,
    partsTotal: progress.parts_total ?? undefined,
    partsDone: progress.parts_done,
    submittedAt: progress.submitted_at ?? undefined,
  };
}

function toWords(
  words: BackendWordInfo[] | null | undefined
): Word[] | undefined {
  if (!words || words.length === 0) return undefined;
  return words.map((w) => ({
    text: w.text,
    startTime: w.start_time,
    endTime: w.end_time,
    confidence: w.confidence,
  }));
}

function toWordCorrections(
  corrections: BackendWordCorrection[] | null | undefined
): WordCorrection[] | undefined {
  if (!corrections || corrections.length === 0) return undefined;
  return corrections.map((c) => ({
    startWordIndex: c.start_word_index,
    endWordIndex: c.end_word_index,
    text: c.text,
  }));
}

function toCorrectionHistory(
  history: BackendCorrectionEntry[] | null | undefined
): CorrectionEntry[] | undefined {
  if (!history || history.length === 0) return undefined;
  return history.map((h) => ({
    timestamp: h.timestamp,
    kind: h.kind as CorrectionEntry["kind"],
    previousText: h.previous_text,
    newText: h.new_text,
    startWordIndex: h.start_word_index ?? undefined,
    endWordIndex: h.end_word_index ?? undefined,
    previousPhrase: h.previous_phrase ?? undefined,
    newPhrase: h.new_phrase ?? undefined,
  }));
}

function toAlternatives(
  alternatives: BackendPhraseAlternatives[] | null | undefined
): PhraseAlternatives[] | undefined {
  if (!alternatives || alternatives.length === 0) return undefined;
  return alternatives.map((group) => ({
    startWordIndex: group.start_word_index ?? undefined,
    endWordIndex: group.end_word_index ?? undefined,
    // Candidate order is Azure-authoritative (index 0 = top reading) — map
    // it through verbatim without re-sorting. `confidence` is genuinely
    // optional on non-top candidates, so preserve its absence as undefined
    // rather than coercing it to 0 (which would read as "0% confidence").
    candidates: group.candidates.map((c) => ({
      text: c.text,
      confidence: c.confidence ?? undefined,
      lexical: c.lexical ?? undefined,
    })),
  }));
}

function toSegmentKind(
  kind: string | null | undefined
): TranscriptSegment["kind"] {
  return kind === "announcement" || kind === "speech" ? kind : undefined;
}

function toAnnouncementLines(
  lines: BackendAnnouncementLine[] | null | undefined
): AnnouncementLine[] | undefined {
  if (!lines || lines.length === 0) return undefined;
  return lines.map((line) => ({
    text: line.text,
    startTime: line.start_time,
    endTime: line.end_time,
    known: line.known ?? true,
  }));
}

function toSegments(
  entries: BackendDialogueEntry[] | null
): TranscriptSegment[] | undefined {
  if (!entries || entries.length === 0) return undefined;
  return entries.map((entry) => ({
    id: entry.id,
    // The backend already labels speakers (e.g. "Speaker 1") via
    // add_speaker_labels — prefixing again here produced "Speaker Speaker 1".
    speaker: entry.speaker,
    speakerColor: colorForSpeaker(entry.speaker),
    text: entry.text,
    correctedText: entry.corrected_text ?? undefined,
    wordCorrections: toWordCorrections(entry.word_corrections),
    correctionHistory: toCorrectionHistory(entry.correction_history),
    startTime: entry.start_time,
    duration: Math.max(0, entry.end_time - entry.start_time),
    confidence: entry.confidence ?? undefined,
    words: toWords(entry.words),
    alternatives: toAlternatives(entry.alternatives),
    accepted: entry.accepted ?? false,
    kind: toSegmentKind(entry.kind),
    repeatCount: entry.repeat_count ?? undefined,
    repeats: toAnnouncementLines(entry.repeats),
  }));
}

function toAccuracy(
  accuracy: BackendAccuracy | null
): TranscriptAccuracy | undefined {
  if (!accuracy) return undefined;
  return {
    confidenceScore: accuracy.confidence_score,
    wordsTranscribed: accuracy.words_transcribed,
    lowConfidenceCount: accuracy.low_confidence_count,
    confidenceThreshold: accuracy.confidence_threshold,
    hasCorrections: accuracy.has_corrections,
    wordErrorRate: accuracy.word_error_rate ?? undefined,
    correctedPercent: accuracy.corrected_percent ?? undefined,
    hasBaseline: accuracy.has_baseline,
    baselineWordErrorRate: accuracy.baseline_word_error_rate ?? undefined,
  };
}

function toLowConfidenceSegments(
  items: BackendNeedsReviewItem[] | null
): LowConfidenceSegment[] | undefined {
  if (!items || items.length === 0) return undefined;
  return items.map((item) => ({
    speaker: item.speaker,
    speakerColor: colorForSpeaker(item.speaker),
    confidence: item.confidence,
    startTime: item.start_time,
    jobId: item.job_id ?? undefined,
  }));
}

function toTranscriptionJob(job: BackendJob): TranscriptionJob {
  const status = STATUS_MAP[job.status] ?? "PENDING";
  const meta = job.metadata ?? {};

  return {
    id: job.job_id,
    caseReference:
      typeof meta.case_reference === "string"
        ? meta.case_reference
        : job.job_id,
    tribunal: typeof meta.tribunal === "string" ? meta.tribunal : "",
    audioFileName:
      typeof meta.audio_file_name === "string" ? meta.audio_file_name : "audio",
    uploadedAt: job.created_at,
    completedAt:
      status === "COMPLETED" || status === "FAILED"
        ? (job.updated_at ?? undefined)
        : undefined,
    status,
    progressPercent: PROGRESS_BY_STATUS[job.status] ?? 0,
    progress: toJobProgress(job.progress),
    errorMessage: job.error_message ?? undefined,
    segments: toSegments(job.dialogue_entries),
    accuracy: toAccuracy(job.accuracy),
    lowConfidenceSegments: toLowConfidenceSegments(job.needs_review),
    audioDurationSeconds: job.audio_duration_seconds ?? undefined,
    transcriptionDurationSeconds:
      job.transcription_duration_seconds ?? undefined,
    modelIdentifier: job.model_identifier ?? undefined,
    modelDisplayName: job.model_display_name ?? undefined,
    hearingId: job.hearing_id ?? undefined,
    hearingDate: job.hearing_date ?? undefined,
    recordingStartedAt: job.recording_started_at ?? undefined,
    recordingFileIndex: job.recording_file_index ?? undefined,
    idempotencyKey: job.idempotency_key ?? undefined,
  };
}

function toDayPlace(day: BackendDayPlace): DayPlace {
  return {
    hearingDayNumber: day.hearing_day_number ?? undefined,
    recordingNumber: day.recording_number ?? undefined,
    recordingsOnDay: day.recordings_on_day ?? undefined,
  };
}

const HEARING_STATUSES: readonly HearingStatus[] = [
  "processing",
  "completed",
  "failed",
  "partial",
];

function toHearingStatus(status: string): HearingStatus {
  return HEARING_STATUSES.includes(status as HearingStatus)
    ? (status as HearingStatus)
    : "processing";
}

function toHearingDay(day: BackendHearingDay): HearingDay {
  return {
    ...toTranscriptionJob(day),
    ...toDayPlace(day),
    hearingId: day.hearing_id,
    hearingDate: day.hearing_date,
    dayNumber: day.day_number,
  };
}

function toHearing(hearing: BackendHearing): Hearing {
  const days = hearing.days.map(toHearingDay);
  return {
    id: hearing.hearing_id,
    caseReference:
      hearing.case_reference ?? days[0]?.caseReference ?? hearing.hearing_id,
    tribunal: hearing.tribunal ?? days[0]?.tribunal ?? "",
    status: toHearingStatus(hearing.status),
    days,
  };
}

function toHearingSummary(hearing: BackendHearingSummary): HearingSummary {
  return {
    id: hearing.hearing_id,
    caseReference: hearing.case_reference ?? hearing.hearing_id,
    tribunal: hearing.tribunal ?? "",
    status: toHearingStatus(hearing.status),
    createdAt: hearing.created_at ?? undefined,
    updatedAt: hearing.updated_at ?? undefined,
    dayCount: hearing.day_count,
    daysComplete: hearing.days_complete,
    daysFailed: hearing.days_failed,
    days: hearing.days.map((day) => ({
      jobId: day.job_id,
      dayNumber: day.day_number,
      hearingDate: day.hearing_date,
      audioFileName: day.audio_file_name ?? "audio",
      status: STATUS_MAP[day.status] ?? "PENDING",
      progressPercent: PROGRESS_BY_STATUS[day.status] ?? 0,
      progress: toJobProgress(day.progress),
      uploadedAt: day.created_at,
      audioDurationSeconds: day.audio_duration_seconds ?? undefined,
      transcriptionDurationSeconds:
        day.transcription_duration_seconds ?? undefined,
      modelIdentifier: day.model_identifier ?? undefined,
      modelDisplayName: day.model_display_name ?? undefined,
      errorMessage: day.error_message ?? undefined,
      recordingStartedAt: day.recording_started_at ?? undefined,
      recordingFileIndex: day.recording_file_index ?? undefined,
      ...toDayPlace(day),
    })),
  };
}

export async function listJobs(
  params:
    | {
        status?: string;
        limit?: number;
        offset?: number;
        // DIAAT-460: only the job submitted with this key (an upload's reference).
        idempotencyKey?: string;
      }
    | undefined,
  auth: BackendAuthContext | null
): Promise<{
  jobs: TranscriptionJob[];
  total: number;
  limit: number;
  offset: number;
}> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.offset !== undefined) query.set("offset", String(params.offset));
  if (params?.idempotencyKey !== undefined)
    query.set("idempotency_key", params.idempotencyKey);
  const qs = query.toString();
  const response = await backendFetch(
    `/api/v1/jobs${qs ? `?${qs}` : ""}`,
    undefined,
    auth
  );
  const body: BackendJobList = await response.json();
  return {
    jobs: body.jobs.map(toTranscriptionJob),
    total: body.total,
    limit: body.limit,
    offset: body.offset,
  };
}

export async function getJob(
  jobId: string,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob | null> {
  try {
    const response = await backendFetch(
      `/api/v1/jobs/${jobId}`,
      undefined,
      auth
    );
    const body: BackendJob = await response.json();
    return toTranscriptionJob(body);
  } catch (err) {
    // 404: no job with that id. 422: the backend validates job_id as a UUID
    // path param and rejects anything else before it can even look it up —
    // from the caller's perspective that's just as much "not found".
    if (
      err instanceof BackendApiError &&
      (err.status === 404 || err.status === 422)
    ) {
      return null;
    }
    throw err;
  }
}

export async function deleteJob(
  jobId: string,
  auth: BackendAuthContext | null
): Promise<void> {
  // 204 No Content — backendFetch throws BackendApiError on any non-2xx, so a
  // clean return here means the job (transcript + audio) was deleted.
  await backendFetch(`/api/v1/jobs/${jobId}`, { method: "DELETE" }, auth);
}

/**
 * One entry of a recording's audit history (DIAAT-395): who did what, in which
 * role, and how it ended. The API sends no transcript text.
 */
export interface JobHistoryEntry {
  id: string;
  timestamp: string;
  action: string;
  actor_label: string;
  actor_role: string | null;
  outcome: string;
  // DIAAT-428: in a hearing's history, the recording day the row is about.
  job_id?: string | null;
}

export interface JobHistoryPage {
  items: JobHistoryEntry[];
  total: number;
}

/**
 * `GET /api/v1/jobs/{id}/history` (recording.audit.read, the recording's owner
 * only; anyone else gets the answer for a recording they cannot see, a 404).
 * Passed through as the API sent it.
 */
export async function getJobHistory(
  jobId: string,
  params: { page?: number; pageSize?: number } | undefined,
  auth: BackendAuthContext | null
): Promise<JobHistoryPage> {
  const response = await backendFetch(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/history${historyQuery(params)}`,
    undefined,
    auth
  );
  const body: JobHistoryPage = await response.json();
  return { items: body.items ?? [], total: body.total ?? 0 };
}

function historyQuery(
  params: { page?: number; pageSize?: number } | undefined
) {
  const query = new URLSearchParams();
  if (params?.page !== undefined) query.set("page", String(params.page));
  if (params?.pageSize !== undefined) {
    query.set("page_size", String(params.pageSize));
  }
  const qs = query.toString();
  return qs ? `?${qs}` : "";
}

export async function listHearings(
  params: { limit?: number; offset?: number } | undefined,
  auth: BackendAuthContext | null
): Promise<{
  hearings: HearingSummary[];
  total: number;
  limit: number;
  offset: number;
}> {
  const query = new URLSearchParams();
  if (params?.limit !== undefined) query.set("limit", String(params.limit));
  if (params?.offset !== undefined) query.set("offset", String(params.offset));
  const qs = query.toString();
  const response = await backendFetch(
    `/api/v1/hearings${qs ? `?${qs}` : ""}`,
    undefined,
    auth
  );
  const body: BackendHearingList = await response.json();
  return {
    hearings: body.hearings.map(toHearingSummary),
    total: body.total,
    limit: body.limit,
    offset: body.offset,
  };
}

/**
 * The hearing with every day's transcript (with `transcripts: false`, none),
 * or null if there is none to see (as getJob).
 */
export async function getHearing(
  hearingId: string,
  auth: BackendAuthContext | null,
  { transcripts = true }: { transcripts?: boolean } = {}
): Promise<Hearing | null> {
  try {
    const response = await backendFetch(
      `/api/v1/hearings/${encodeURIComponent(hearingId)}${transcripts ? "" : "?transcripts=false"}`,
      undefined,
      auth
    );
    const body: BackendHearing = await response.json();
    return toHearing(body);
  } catch (err) {
    if (
      err instanceof BackendApiError &&
      (err.status === 404 || err.status === 422)
    ) {
      return null;
    }
    throw err;
  }
}

/** Every day of the hearing, then the hearing. The API answers 502 if a day had to be kept. */
export async function deleteHearing(
  hearingId: string,
  auth: BackendAuthContext | null
): Promise<void> {
  await backendFetch(
    `/api/v1/hearings/${encodeURIComponent(hearingId)}`,
    { method: "DELETE" },
    auth
  );
}

/** Changes the date of one day of a hearing (`hearingDate` is YYYY-MM-DD). */
export async function setHearingDate(
  jobId: string,
  hearingDate: string,
  auth: BackendAuthContext | null
): Promise<HearingSummary> {
  const response = await backendFetch(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/hearing-date`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hearing_date: hearingDate }),
    },
    auth
  );
  const body: BackendHearingSummary = await response.json();
  return toHearingSummary(body);
}

export async function setCaseReference(
  hearingId: string,
  caseReference: string,
  auth: BackendAuthContext | null
): Promise<HearingSummary> {
  const response = await backendFetch(
    `/api/v1/hearings/${encodeURIComponent(hearingId)}/case-reference`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ case_reference: caseReference }),
    },
    auth
  );
  const body: BackendHearingSummary = await response.json();
  return toHearingSummary(body);
}

/** Its body is unread, as the answer streams. Aborting `signal` stops the model too. */
export async function askAboutHearing(
  hearingId: string,
  question: string,
  auth: BackendAuthContext | null,
  signal?: AbortSignal
): Promise<Response> {
  return backendFetch(
    `/api/v1/hearings/${encodeURIComponent(hearingId)}/ask`,
    {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: JSON.stringify({ question }),
      signal,
    },
    auth
  );
}

/** `GET /api/v1/hearings/{id}/history`: as getJobHistory, for every day of the hearing. */
export async function getHearingHistory(
  hearingId: string,
  params: { page?: number; pageSize?: number } | undefined,
  auth: BackendAuthContext | null
): Promise<JobHistoryPage> {
  const response = await backendFetch(
    `/api/v1/hearings/${encodeURIComponent(hearingId)}/history${historyQuery(params)}`,
    undefined,
    auth
  );
  const body: JobHistoryPage = await response.json();
  return { items: body.items ?? [], total: body.total ?? 0 };
}

/**
 * `GET /api/v1/hearings/{id}/transcript-export` (DIAAT-561, backend-7): the Word file, as the API's
 * own Response so the route can send its body, `Content-Type` and `Content-Disposition` on without
 * holding the file. `day` is a job id of the hearing; left out, every day. Throws BackendApiError
 * for any refusal; its `code` is the API's (`no_transcript`, `export_too_large`, `export_timeout`,
 * `transcript_export_off`, or an identity refusal) and `requestId` the error reference.
 */
export async function getHearingTranscriptExport(
  hearingId: string,
  { day }: { day?: string } = {},
  auth: BackendAuthContext | null
): Promise<Response> {
  const query = new URLSearchParams({ format: "docx" });
  if (day !== undefined) query.set("day", day);
  return backendFetch(
    `/api/v1/hearings/${encodeURIComponent(hearingId)}/transcript-export?${query}`,
    undefined,
    auth
  );
}

// Returns the backend's raw Response — including non-2xx ones (404 if the
// job/blob doesn't exist, 416 for an unsatisfiable range, etc.) — so the
// route handler can forward the real status, headers, and body straight to
// the browser rather than every non-2xx collapsing into a generic error.
export async function getJobAudio(
  jobId: string,
  rangeHeader: string | null | undefined,
  auth: BackendAuthContext | null
): Promise<Response> {
  return rawBackendFetch(
    `/api/v1/jobs/${jobId}/audio`,
    { headers: rangeHeader ? { Range: rangeHeader } : undefined },
    auth
  );
}

// POSTs `file` as the multipart `file` part the API's upload endpoints take,
// streamed through as its bytes arrive (lib/recording/multipart.ts).
function postFile(
  path: string,
  file: UploadFile,
  auth: BackendAuthContext | null,
  headers: Record<string, string> = {}
): Promise<Response> {
  const multipart = multipartFileBody("file", file);
  return backendFetch(
    path,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": multipart.contentType,
        "Content-Length": String(multipart.contentLength),
      },
      body: multipart.body,
      // Required by fetch for a streamed request body.
      duplex: "half",
      // Otherwise fetch (undici) clones the request to be able to follow a
      // redirect, teeing the body stream: the unread copy holds every byte
      // sent until the response arrives, i.e. the whole upload. The API
      // does not redirect these requests.
      redirect: "error",
    } as RequestInit,
    auth
  );
}

// DIAAT-460: the API takes a UUID in X-Request-Id as the request's id
// (hmcts-otel's RequestIdMiddleware), so its logs, spans and audit rows carry
// the upload's reference.
function requestIdHeader(
  reference: string | undefined
): Record<string, string> {
  return reference === undefined ? {} : { "X-Request-Id": reference };
}

export async function uploadAudio(
  file: UploadFile,
  auth: BackendAuthContext | null,
  reference?: string
): Promise<BackendUpload> {
  try {
    const response = await postFile(
      "/api/v1/uploads",
      file,
      auth,
      requestIdHeader(reference)
    );
    return await response.json();
  } catch (err) {
    if (
      err instanceof BackendApiError &&
      (err.status === 413 || err.status === 422) &&
      err.detail !== undefined
    ) {
      throw new UploadRefusedError(err, err.detail);
    }
    throw err;
  }
}

export interface SubmitJobMetadata {
  caseReference: string;
  audioFileName: string;
}

/**
 * DIAAT-428: the hearing a recording is a day of. Without `hearingId` the
 * recording is a new one-day hearing; without `hearingDate` the API dates the
 * day today (in London).
 */
export interface HearingDayOptions {
  hearingId?: string;
  hearingDate?: string;
}

export async function submitJob(
  audioUrl: string,
  metadata: SubmitJobMetadata,
  blobName: string | undefined,
  audioDurationSeconds: number | undefined,
  auth: BackendAuthContext | null,
  hearing: HearingDayOptions = {},
  // DIAAT-460: the upload's reference, as the job's idempotency key: a retry
  // of the same upload gets the job the first try made, never a second.
  reference?: string
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    "/api/v1/jobs",
    {
      method: "POST",
      headers: {
        ...requestIdHeader(reference),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        audio_url: audioUrl,
        blob_name: blobName,
        audio_duration_seconds: audioDurationSeconds,
        metadata: {
          case_reference: metadata.caseReference,
          audio_file_name: metadata.audioFileName,
        },
        hearing_id: hearing.hearingId,
        hearing_date: hearing.hearingDate,
        idempotency_key: reference,
      }),
    },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function correctSegment(
  jobId: string,
  segmentId: string,
  correctedText: string,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ corrected_text: correctedText }),
    },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function correctWordRange(
  jobId: string,
  segmentId: string,
  startWordIndex: number,
  endWordIndex: number,
  correctedText: string,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}/words`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        start_word_index: startWordIndex,
        end_word_index: endWordIndex,
        corrected_text: correctedText,
      }),
    },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function rollbackSegment(
  jobId: string,
  segmentId: string,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}/rollback`,
    { method: "POST" },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function acceptSegment(
  jobId: string,
  segmentId: string,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}/accept`,
    { method: "POST" },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function renameSpeaker(
  jobId: string,
  segmentId: string,
  speaker: string,
  applyToAll: boolean,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}/speaker`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ speaker, apply_to_all: applyToAll }),
    },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

// DIAAT-458: with `phraseIndex`, only that one time an announcement section
// was heard becomes speech, and the API divides the section round it.
export async function setSegmentKind(
  jobId: string,
  segmentId: string,
  kind: "announcement" | "speech",
  phraseIndex: number | undefined,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/segments/${encodeURIComponent(segmentId)}/kind`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, phrase_index: phraseIndex ?? null }),
    },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function mergeSegmentWithNext(
  jobId: string,
  segmentId: string,
  nextSegmentId: string,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}/merge-next`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ next_segment_id: nextSegmentId }),
    },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function rollbackToHistoryEntry(
  jobId: string,
  segmentId: string,
  historyIndex: number,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await backendFetch(
    `/api/v1/jobs/${jobId}/segments/${encodeURIComponent(segmentId)}/history/${historyIndex}/rollback`,
    { method: "POST" },
    auth
  );
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function uploadBaselineTranscript(
  jobId: string,
  file: UploadFile,
  auth: BackendAuthContext | null
): Promise<TranscriptionJob> {
  const response = await postFile(`/api/v1/jobs/${jobId}/baseline`, file, auth);
  const body: BackendJob = await response.json();
  return toTranscriptionJob(body);
}

export async function uploadAndSubmit(
  file: UploadFile,
  audioDurationSeconds: number | undefined,
  auth: BackendAuthContext | null,
  hearing: HearingDayOptions = {},
  caseReference?: string,
  reference?: string
): Promise<TranscriptionJob> {
  const { audio_url, blob_name } = await uploadAudio(file, auth, reference);
  const filename = file.filename;
  try {
    return await submitJob(
      audio_url,
      {
        caseReference: caseReference ?? automaticCaseReference(filename),
        audioFileName: filename,
      },
      blob_name,
      audioDurationSeconds,
      auth,
      hearing,
      reference
    );
  } catch (err) {
    const refused = err instanceof BackendApiError && err.status < 500;
    if (refused || reference === undefined) throw err;
    throw new SubmitUnconfirmedError(err);
  }
}
