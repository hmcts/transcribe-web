export type JobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

export interface Word {
  text: string;
  startTime: number;
  endTime: number;
  confidence: number;
}

// An active replacement for a contiguous run of the *original* words.
// Indices always refer to positions in `words` (never renumbered), so
// multiple non-overlapping corrections can coexist while everything
// outside the corrected ranges still renders with its original per-word
// confidence/timing.
export interface WordCorrection {
  startWordIndex: number;
  endWordIndex: number; // inclusive
  text: string;
}

// One alternate whole-phrase reading Azure returned for a recognised
// phrase (an entry in its nBest array). Azure exposes alternatives only at
// the phrase level, never per word (DIAAT-232 spike) — so each candidate is
// a complete re-reading of the phrase, not a single-word swap. `text` is the
// display form (British-spelling-normalised); `confidence` is this reading's
// own score (0-1) and is sometimes absent on non-top candidates; `lexical`
// is the raw, unformatted recognition form when present.
export interface NBestCandidate {
  text: string;
  confidence?: number;
  lexical?: string;
}

// The nBest alternatives for one recognised phrase, persisted by DIAAT-232.
// `candidates[0]` is the reading already shown as the segment text (Azure's
// top choice) and is authoritative for ordering — never re-sort candidates.
// The optional inclusive [startWordIndex, endWordIndex] locates which words
// of this entry the group covers, in the same lexical `words` index space as
// WordCorrection; it is undefined when speaker-turn merging lost the word
// alignment (the candidates are still kept — see the DIAAT-232 spike).
export interface PhraseAlternatives {
  startWordIndex?: number;
  endWordIndex?: number;
  candidates: NBestCandidate[];
}

// One logged change to a segment's text — part of an append-only audit
// trail. A "rollback" is just another entry (kind "rollback") rather than
// a destructive edit, so the full history always stays visible. An
// "accept_all" entry means a clerk confirmed the segment's text is correct
// as transcribed without editing it — previousText/newText are identical.
export interface CorrectionEntry {
  timestamp: string;
  kind: "segment" | "word_range" | "rollback" | "accept_all";
  // Whole-segment text before/after — always present, needed to restore
  // state on a "roll back to before this" action.
  previousText: string;
  newText: string;
  startWordIndex?: number;
  endWordIndex?: number;
  // Just the phrase that changed — set only for kind "word_range", so the
  // UI can show e.g. "quick" -> "slow" instead of the whole segment text.
  previousPhrase?: string;
  newPhrase?: string;
}

// One time an automated announcement was heard (DIAAT-458). `known` is false
// for wording the API does not recognise as an announcement, which is there
// because a person marked it.
export interface AnnouncementLine {
  text: string;
  startTime: number;
  endTime: number;
  known: boolean;
}

export interface TranscriptSegment {
  id: string;
  speaker: string;
  speakerColor: string;
  text: string;
  // Set once a clerk edits the whole segment via freeform text. The
  // original `text` (what Speech Batch actually produced) is preserved so
  // a real word error rate can be computed against it. Takes precedence
  // over wordCorrections when set.
  correctedText?: string;
  // Active, non-overlapping replacements for specific runs of the original
  // words — lets the UI keep showing per-word confidence/playback-sync
  // highlighting for everything the clerk hasn't touched.
  wordCorrections?: WordCorrection[];
  correctionHistory?: CorrectionEntry[];
  startTime: number;
  duration: number;
  confidence?: number;
  flaggedForReview?: boolean;
  // Per-word timing/confidence for the original text — undefined if Azure
  // didn't return word-level detail for this phrase.
  words?: Word[];
  // Azure's nBest alternate readings for the phrase(s) in this entry
  // (DIAAT-232). One group per original phrase; used to explain why a
  // low-confidence word was flagged and, in DIAAT-234, to offer alternate
  // readings. Undefined when Azure returned only the top reading.
  alternatives?: PhraseAlternatives[];
  // Set once a clerk clicks "accept" to confirm this segment's text is
  // correct as transcribed, without editing it. Clears the segment from
  // "needs review" but — unlike correctedText/wordCorrections — never
  // affects the word-error-rate calculation, since nothing was corrected.
  accepted?: boolean;
  // DIAAT-458: "announcement" for an automated announcement (the message a
  // conferencing platform repeats while people wait). It has no words or
  // alternatives: `repeats` lists each time it was heard and `repeatCount` is
  // how many times. "speech" for a section a person has said is speech.
  // Absent otherwise, and from an API before it or with it switched off.
  kind?: "announcement" | "speech";
  repeatCount?: number;
  repeats?: AnnouncementLine[];
}

export interface LowConfidenceSegment {
  speaker: string;
  speakerColor: string;
  confidence: number;
  startTime: number;
  // The recording day the item is in (DIAAT-428); absent from an older API.
  jobId?: string;
}

export interface TranscriptAccuracy {
  // Azure's own confidence score (0-100) — not a verified accuracy
  // measurement, since there's no human reference transcript yet.
  confidenceScore: number;
  wordsTranscribed: number;
  lowConfidenceCount: number;
  confidenceThreshold: number;
  // True once at least one segment has been corrected by a clerk — only
  // then does a real, reference-backed word error rate exist.
  hasCorrections: boolean;
  wordErrorRate?: number;
  correctedPercent?: number;
  // True once a clerk has uploaded an independent reference transcript
  // (e.g. a court reporter's transcript). Unlike wordErrorRate above, this
  // WER is measured against the *entire* auto-generated transcription and
  // is unaffected by any corrections made in this app.
  hasBaseline: boolean;
  baselineWordErrorRate?: number;
}

// DIAAT-435: how far the API says a job has got. partsTotal is 1 for a
// recording transcribed in one piece, and unknown until the API has measured
// it; submittedAt is when it went to Azure Speech.
export type JobStage =
  | "queued"
  | "preparing"
  | "transcribing"
  | "assembling"
  | "completed"
  | "failed";

export interface JobStageProgress {
  stage: JobStage;
  partsTotal?: number;
  partsDone: number;
  submittedAt?: string;
}

export interface TranscriptionJob {
  id: string;
  caseReference: string;
  tribunal: string;
  audioFileName: string;
  uploadedAt: string;
  completedAt?: string;
  status: JobStatus;
  progressPercent?: number;
  // Absent from an API before DIAAT-435.
  progress?: JobStageProgress;
  errorMessage?: string;
  segments?: TranscriptSegment[];
  accuracy?: TranscriptAccuracy;
  lowConfidenceSegments?: LowConfidenceSegment[];
  // Job-level "who made changes" attribution shown in the modification-history
  // table. Currently always undefined — the API-key caller concept was removed
  // when JWT auth was added (DIAAT-20). A future ticket should populate this
  // from the job owner's Azure AD display name or email.
  caller?: string;
  // Run metadata (DIAAT-227) — surfaced on the dashboard via the file name,
  // on hover/click, without needing to open the transcript. audioDuration is
  // known as soon as the file is submitted; the other two are only known
  // once the job has actually completed.
  audioDurationSeconds?: number;
  transcriptionDurationSeconds?: number;
  // Raw Azure model.self URL / fallback label. Kept as the fallback the
  // popover shows when a resolved friendly name isn't available.
  modelIdentifier?: string;
  // Human-readable model name resolved server-side (DIAAT-243), e.g.
  // "Base model — en-GB". Preferred over modelIdentifier in the UI;
  // undefined for historical jobs or when resolution failed.
  modelDisplayName?: string;
  // DIAAT-428: the hearing this recording is a day of, and that day.
  hearingId?: string;
  hearingDate?: string;
  // DIAAT-459: only for a name in the recorders' shape; the file index counts
  // from 0.
  recordingStartedAt?: string;
  recordingFileIndex?: number;
  // DIAAT-460: the key it was submitted with; absent from an older API.
  idempotencyKey?: string;
}

// DIAAT-428: a hearing is what a Judge sees as one recording. Its days are
// recordings of their own (a job each), ordered by hearing date, then upload
// time, each transcribed separately.
export type HearingStatus = "processing" | "completed" | "failed" | "partial";

// DIAAT-459: a day of the hearing is a date. dayNumber is the recording's place
// among all the hearing's recordings; the rest place it by its date. Absent
// from an older API, when each recording is a day of its own.
export interface DayPlace {
  hearingDayNumber?: number;
  recordingNumber?: number;
  recordingsOnDay?: number;
}

export interface HearingDay extends TranscriptionJob, DayPlace {
  hearingId: string;
  // The day the recording was made, YYYY-MM-DD, as the Judge gave it.
  hearingDate: string;
  dayNumber: number;
}

export interface Hearing {
  id: string;
  caseReference: string;
  tribunal: string;
  status: HearingStatus;
  days: HearingDay[];
}

// One day of a hearing in the lists: no transcript.
export interface HearingDaySummary extends DayPlace {
  jobId: string;
  dayNumber: number;
  hearingDate: string;
  audioFileName: string;
  status: JobStatus;
  progressPercent: number;
  progress?: JobStageProgress;
  uploadedAt: string;
  audioDurationSeconds?: number;
  transcriptionDurationSeconds?: number;
  modelIdentifier?: string;
  modelDisplayName?: string;
  errorMessage?: string;
  recordingStartedAt?: string;
  recordingFileIndex?: number;
}

export interface HearingSummary {
  id: string;
  caseReference: string;
  tribunal: string;
  status: HearingStatus;
  createdAt?: string;
  updatedAt?: string;
  dayCount: number;
  daysComplete: number;
  daysFailed: number;
  days: HearingDaySummary[];
}
