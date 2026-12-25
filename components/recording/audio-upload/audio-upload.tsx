"use client";

import { Upload } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { type FileRejection, useDropzone } from "react-dropzone";
import {
  UploadMessage,
  type UploadOutcome,
} from "@/components/recording/audio-upload/upload-message";
import {
  type UploadDetailsExtra,
  UploadPageView,
} from "@/components/recording/audio-upload/upload-page-view";
import { Button } from "@/components/ui/button";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { type EventPropertiesMap, track } from "@/lib/analytics";
import { browserFailures } from "@/lib/browser-failures";
import { describeRecordingLimit } from "@/lib/flags/runtime-flags";
import { randomUuid } from "@/lib/random-uuid";
import { readAudioDurationSeconds } from "@/lib/recording/audio-duration";
import { checkCaseReference } from "@/lib/recording/case-reference";
import {
  formatHearingDate,
  isHearingDate,
  todayInLondon,
} from "@/lib/recording/hearing-date";
import {
  caseReferenceFromName,
  dateNamedIn,
} from "@/lib/recording/recording-name";
import type { TranscriptionJob } from "@/lib/recording/types";
import {
  firstBytes,
  lengthRefusal,
  refusalOfChosen,
  refusalOfRejected,
  startsAsArchive,
} from "@/lib/recording/upload-checks";
import {
  ARCHIVE,
  SEVERAL_FILES,
  tooLarge,
  UNAVAILABLE,
  UNREADABLE,
  UNREADABLE_AFTER_NO_ANSWER,
  type UploadFailure,
  type UploadFailureKind,
} from "@/lib/recording/upload-failure";
import { audioTooLargeError } from "@/lib/recording/upload-limits";
import {
  findUploadedJob,
  RecordingUploadError,
  type UploadHearing,
  uploadRecording,
} from "@/lib/recording/upload-recording";
import { useMaxUploadBytes } from "@/lib/recording/use-max-upload-bytes";
import { cn } from "@/lib/recording/utils";
import { toast } from "@/lib/toast";
import {
  useMaxRecordingSeconds,
  useRecordingLimitSeconds,
} from "@/providers/runtime-flags";

/** What a person has chosen and typed so far, for a page that reacts to it (the smart match, DIAAT-560c). */
export interface UploadDetailsChange {
  file: File | null;
  caseReference: string;
  hearingDate: string;
}

interface AudioUploadProps {
  // DIAAT-560b: "inline" is the panel of /recording and "Add a day"; "page" is
  // the Add a recording page. Only the markup differs: every check, the upload
  // reference, the follow-up after a lost answer and the leave guard are shared.
  variant?: "inline" | "page";
  // DIAAT-428: the hearing to add the recording to; none for a new hearing.
  hearingId?: string;
  // Page variant: the case reference to start from when a file is chosen,
  // instead of the one the file's name gives (the hearing's own, when adding a day).
  initialCaseReference?: string;
  // Page variant: the reference of the hearing the recording is added to. When
  // the reference typed is another, the page says that the hearing is not renamed (D41).
  targetReference?: string;
  // Page variant: what the reference is called (the jurisdiction's word).
  referenceLabel?: string;
  // Called whenever the file, the reference or the date changes.
  onDetailsChange?: (details: UploadDetailsChange) => void;
  // Called once the component's own checks have passed, before anything is
  // sent. A message it returns is shown, and nothing is sent (the smart
  // match asks for a choice here).
  beforeSend?: () => string | null;
  // Page variant: shown after the fields, in the form card (the smart-match card).
  // May be a function of the id of the message that says a choice is owed, so
  // the card can describe itself by it (hearings-12).
  detailsExtra?: UploadDetailsExtra;
  // Page variant: changes whenever the choice that `beforeSend` asks for
  // changes, so a message that said one was owed goes (hearings-12).
  choiceVersion?: string;
  // Page variant: where "Cancel" goes.
  cancelHref?: string;
  onUploaded: (job: TranscriptionJob, file: File) => void | Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  // DIAAT-428: ask for the date of the hearing day the recording is of
  // (today unless changed).
  askHearingDate?: boolean;
  // DIAAT-459: ask for the hearing's case reference once a file is chosen,
  // filled in from its name.
  askCaseReference?: boolean;
  submitLabel?: string;
}

const ACCEPTED_TYPES = {
  "audio/mpeg": [".mp3"],
  "audio/wav": [".wav"],
  "audio/mp4": [".mp4", ".m4a"],
  "audio/ogg": [".ogg"],
  "audio/flac": [".flac"],
};

// DIAAT-460: after an upload with no answer, how often and for how long to
// ask whether it arrived anyway. Converting a 4-hour recording in the request
// takes about a minute.
const CHECK_EVERY_MS = 5_000;
const CHECK_FOR_MS = 180_000;

const LEAVE_WHILE_UPLOADING =
  "Your recording is still uploading. If you leave this page now, it may not be added. Leave anyway?";

type RejectedReason =
  EventPropertiesMap["file_upload_validation_failed"]["reason"];

const REJECTED_REASONS: Partial<Record<UploadFailureKind, RejectedReason>> = {
  not_audio: "unsupported_mime_type",
  archive: "archive",
  several_files: "several_files",
  too_large: "file_too_large",
  too_long: "too_long",
  empty: "empty",
  unreadable: "unreadable",
  unusable_name: "unusable_name",
};

type Inspection = { refusal: UploadFailure } | { seconds?: number };

type UploadDetails = Pick<
  UploadHearing,
  "hearingDate" | "caseReference" | "hearingId"
>;

// DIAAT-560b: the hearing too, so that the same details sent to another hearing
// (the smart match lets the choice change) never reuse one upload reference,
// while a retry to the same one keeps its reference and cannot add it twice.
const sameDetails = (a: UploadDetails, b: UploadDetails) =>
  a.hearingDate === b.hearingDate &&
  a.caseReference === b.caseReference &&
  a.hearingId === b.hearingId;

// What the page learns of a chosen file before sending any of it. The length
// is read in the browser because the API learns it only once it has the file,
// and the progress UI needs it up front ("Transcribing 2h 36m of audio");
// readAudioDurationSeconds gives up after a few seconds on a file whose
// length will not load, leaving it to the API.
async function inspect(
  file: File,
  limitSeconds: number | null
): Promise<Inspection> {
  const head = await firstBytes(file);
  if (head === null) return { refusal: UNREADABLE };
  if (startsAsArchive(head)) return { refusal: ARCHIVE };
  const seconds = await readAudioDurationSeconds(file);
  const refusal = lengthRefusal(file.name, seconds, limitSeconds);
  return refusal ? { refusal } : { seconds };
}

// Whether a message may take focus: not from a field the user is typing in,
// nor from anything outside the form, since a message can come minutes after
// the press that led to it.
function focusIsFree(form: HTMLElement | null): boolean {
  const active = document.activeElement;
  if (active === null || active === document.body) return true;
  return (
    form?.contains(active) === true && !(active instanceof HTMLInputElement)
  );
}

export function AudioUpload({
  variant = "inline",
  hearingId,
  initialCaseReference,
  targetReference,
  referenceLabel = "Case reference",
  onDetailsChange,
  beforeSend,
  detailsExtra,
  choiceVersion,
  cancelHref,
  onUploaded,
  onBusyChange,
  askHearingDate = false,
  askCaseReference = false,
  submitLabel = "Transcribe a recording",
}: AudioUploadProps) {
  const page = variant === "page";
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  // Apart, so a file whose name gives no date puts back the date typed.
  const [typedDate, setTypedDate] = useState(todayInLondon);
  const [namedDate, setNamedDate] = useState<string | null>(null);
  const hearingDate = namedDate ?? typedDate;
  const dateNoteId = useId();
  const [caseReference, setCaseReference] = useState("");
  const [caseReferenceError, setCaseReferenceError] = useState<string | null>(
    null
  );
  // A new alert each time, so the message is read out on every refused
  // submit, the same one too.
  const [caseReferenceErrorShown, setCaseReferenceErrorShown] = useState(0);
  // Page variant: a message of its own for each field, shown in the summary too.
  const [dateError, setDateError] = useState<string | null>(null);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  // Counts the submits the page refused, so the summary takes focus on each.
  const [attempt, setAttempt] = useState(0);
  // The length read from the chosen file, for the file row.
  const [fileSeconds, setFileSeconds] = useState<number | undefined>();
  const dateId = useId().replace(/:/g, "");
  const choiceId = useId().replace(/:/g, "");
  const chooserButton = useRef<HTMLButtonElement>(null);
  const caseReferenceInput = useRef<HTMLInputElement>(null);
  const caseReferenceId = useId();
  const caseReferenceHintId = useId();
  // The inline drop zone is one control: named by what it says, described by what it accepts.
  const dropZoneLabelId = useId();
  const dropZoneHintId = useId();
  const caseReferenceErrorId = useId();
  const [uploading, setUploading] = useState(false);
  const [outcome, setOutcome] = useState<UploadOutcome | null>(null);
  // A new message each time, so it is read out and takes focus each time.
  const [outcomeShown, setOutcomeShown] = useState(0);
  const messageHeading = useRef<HTMLHeadingElement>(null);
  const formRoot = useRef<HTMLDivElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const inspection = useRef<Promise<Inspection> | null>(null);
  // DIAAT-460: for this choice of file, a reference for each date and case
  // reference it has been sent with, the same on every try of them, and the
  // last reference whose answer was lost, so may have arrived.
  const sending = useRef<{
    references: {
      details: UploadDetails;
      reference: string;
      attempts: number;
    }[];
    lostReference?: string;
  }>({ references: [] });
  const onUploadedNow = useRef(onUploaded);
  onUploadedNow.current = onUploaded;
  const maxRecording = describeRecordingLimit(useMaxRecordingSeconds());
  const recordingLimitSeconds = useRecordingLimitSeconds();
  const maxUploadBytes = useMaxUploadBytes();

  // Not once the file is cleared after a success, while the list is read again.
  useLeaveGuard(uploading && selectedFile !== null, LEAVE_WHILE_UPLOADING, {
    beforeUnload: true,
    history: false,
  });

  const show = useCallback((next: UploadOutcome | null) => {
    setOutcome(next);
    if (next) setOutcomeShown((shown) => shown + 1);
  }, []);

  useEffect(() => {
    if (outcomeShown > 0 && focusIsFree(formRoot.current)) {
      messageHeading.current?.focus();
    }
  }, [outcomeShown]);

  const choose = useCallback(
    (file: File | null) => {
      setSelectedFile(file);
      setNamedDate(file ? dateNamedIn(file.name) : null);
      setCaseReference(
        file ? initialCaseReference || caseReferenceFromName(file.name) : ""
      );
      setCaseReferenceError(null);
      setDateError(null);
      setChoiceError(null);
      setFileSeconds(undefined);
      inspection.current = null;
      sending.current = { references: [] };
    },
    [initialCaseReference]
  );

  const refuse = useCallback(
    (file: File, failure: UploadFailure, reference?: string) => {
      const reason = REJECTED_REASONS[failure.kind];
      if (reason) {
        track("file_upload_validation_failed", {
          reason,
          file_type: file.type,
          file_size_bytes: file.size,
        });
      }
      choose(null);
      show({ state: "failed", failure, reference });
    },
    [choose, show]
  );

  // A file over the size limit is refused here, before any of it is sent: the
  // browser keeps sending after the server has answered 413, so the user would
  // otherwise wait for the whole upload (minutes for a gigabyte) to be told.
  const sizeRefusal = useCallback(
    (file: File) =>
      maxUploadBytes !== null && file.size > maxUploadBytes
        ? tooLarge(audioTooLargeError(maxUploadBytes))
        : null,
    [maxUploadBytes]
  );

  // Refuses the file once inspected, unless another has been chosen since.
  const inspectChosen = useCallback(
    (file: File) => {
      const inspected = inspect(file, recordingLimitSeconds);
      inspection.current = inspected;
      void inspected.then((result) => {
        if (inspection.current !== inspected) return;
        if ("refusal" in result) refuse(file, result.refusal);
        else setFileSeconds(result.seconds);
      });
      return inspected;
    },
    [recordingLimitSeconds, refuse]
  );

  // Accepted and refused files together: one recording and another file
  // dropped at once are several files, whatever the other one is.
  const onDrop = useCallback(
    (accepted: File[], rejected: FileRejection[]) => {
      const file = accepted[0] ?? rejected[0]?.file;
      if (!file) return;
      if (accepted.length + rejected.length > 1) {
        refuse(file, SEVERAL_FILES);
        return;
      }
      const refusal =
        rejected.length > 0
          ? refusalOfRejected(rejected)
          : (refusalOfChosen(file) ?? sizeRefusal(file));
      if (refusal) {
        refuse(file, refusal);
        return;
      }
      choose(file);
      show(null);
      void inspectChosen(file);
    },
    [sizeRefusal, refuse, choose, show, inspectChosen]
  );

  const { getRootProps, getInputProps, isDragActive, rootRef, open } =
    useDropzone({
      onDrop,
      accept: ACCEPTED_TYPES,
      maxFiles: 1,
      disabled: uploading,
      // The page variant has a real "Choose file" button: the area around it
      // keeps drag and drop only, so that nothing but the button is a control.
      noClick: page,
      noKeyboard: page,
    });

  const failed = (
    err: unknown,
    file: File,
    reference: string,
    attempt: number
  ) => {
    const failure =
      err instanceof RecordingUploadError ? err.failure : UNAVAILABLE;
    const status = err instanceof RecordingUploadError ? err.status : undefined;
    // The reference was used in another jurisdiction: a retry needs its own.
    if (status === 409) {
      sending.current.references = sending.current.references.filter(
        (each) => each.reference !== reference
      );
    }
    // null: a refusal about who the user is, which the access notice shows.
    if (failure === null) return;
    if (failure.kind === "no_answer") sending.current.lostReference = reference;
    browserFailures.transferFailed({
      code:
        failure.kind === "no_answer"
          ? "upload.no_answer"
          : status === undefined
            ? "upload.failed"
            : `http.${status}`,
      status,
      file,
      attempt,
    });
    show(
      failure.kind === "no_answer"
        ? { state: "checking", reference, file }
        : { state: "failed", failure, reference }
    );
  };

  const sendInspected = async (file: File, details: UploadDetails) => {
    // A refusal is shown by inspectChosen.
    const inspected = await (inspection.current ?? inspectChosen(file));
    if ("refusal" in inspected) return;
    // The limit may only have been read after the file was chosen.
    const refusedForLength = lengthRefusal(
      file.name,
      inspected.seconds,
      recordingLimitSeconds
    );
    if (refusedForLength) {
      refuse(file, refusedForLength);
      return;
    }
    // Checked here, not after a failed send: a file that changes once all of
    // it has been sent may still have arrived.
    if ((await firstBytes(file)) === null) {
      const lost = sending.current.lostReference;
      refuse(file, lost ? UNREADABLE_AFTER_NO_ANSWER : UNREADABLE, lost);
      return;
    }
    // By the details chosen, the date too when it is not asked for (a flag can
    // ask for it between tries), never by what was typed: a retry of the same
    // details with a new reference could add the recording twice.
    let entry = sending.current.references.find((each) =>
      sameDetails(each.details, details)
    );
    if (!entry) {
      entry = { details, reference: randomUuid(), attempts: 0 };
      sending.current.references.push(entry);
    }
    entry.attempts += 1;
    const { reference, attempts } = entry;
    let job: TranscriptionJob;
    try {
      job = await uploadRecording(file, {
        hearingId: details.hearingId,
        hearingDate: askHearingDate ? details.hearingDate : undefined,
        caseReference: details.caseReference,
        reference,
        durationSeconds: inspected.seconds,
      });
    } catch (err) {
      failed(err, file, reference, attempts);
      return;
    }
    // Cleared, so the same recording is not sent twice by accident.
    choose(null);
    await onUploadedNow.current(job, file);
  };

  // Busy from the press, so that the file cannot be sent twice while its
  // inspection finishes.
  const send = async (file: File, details: UploadDetails) => {
    setUploading(true);
    onBusyChange?.(true);
    show(null);
    try {
      await sendInspected(file, details);
    } finally {
      setUploading(false);
      onBusyChange?.(false);
    }
  };

  // After an upload with no message to show, focus goes back to the file
  // chooser, ready for the next recording, unless the user has moved it.
  const wasUploading = useRef(false);
  useEffect(() => {
    if (
      wasUploading.current &&
      !uploading &&
      outcome === null &&
      focusIsFree(formRoot.current)
    ) {
      (page ? chooserButton : rootRef).current?.focus();
    }
    wasUploading.current = uploading;
  }, [uploading, outcome, rootRef, page]);

  useEffect(() => {
    if (outcome?.state !== "checking") return;
    const { reference, file } = outcome;
    const deadline = Date.now() + CHECK_FOR_MS;
    // A check still waiting at the deadline is stopped: the page said 3 minutes at most.
    const lookups = new AbortController();
    const stopLookups = setTimeout(() => lookups.abort(), CHECK_FOR_MS);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      let found: TranscriptionJob | null = null;
      let answered = true;
      try {
        found = await findUploadedJob(reference, lookups.signal);
      } catch {
        answered = false;
      }
      // Never another recording: a retry of this one with the same reference
      // makes no second job, so missing it costs nothing.
      if (found && found.audioFileName !== file.name) found = null;
      if (stopped) return;
      if (found) {
        choose(null);
        show({ state: "arrived", job: found });
        await onUploadedNow.current(found, file);
        return;
      }
      // The next check must have CHECK_EVERY_MS to answer before the deadline;
      // past the abort, none is made, whatever the computer's clock says.
      if (
        lookups.signal.aborted ||
        Date.now() + 2 * CHECK_EVERY_MS > deadline
      ) {
        show(
          answered
            ? { state: "not_arrived", reference }
            : { state: "check_failed", reference }
        );
        return;
      }
      timer = setTimeout(check, CHECK_EVERY_MS);
    };
    timer = setTimeout(check, CHECK_EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(stopLookups);
      lookups.abort();
    };
  }, [outcome, choose, show]);

  const handleSubmit = async () => {
    if (!selectedFile) {
      toast.error("Please select a file first.");
      return;
    }
    // The limit may only have been read after the file was chosen.
    const refusedForSize = sizeRefusal(selectedFile);
    if (refusedForSize) {
      refuse(selectedFile, refusedForSize);
      return;
    }
    const checked = askCaseReference ? checkCaseReference(caseReference) : null;
    if (page) {
      // AC-X7: every problem at once, in the summary and beside its field;
      // the summary takes focus and each of its links goes to a field.
      const caseFailure =
        checked && !checked.ok
          ? caseReference.trim() === ""
            ? `Enter the ${referenceLabel.toLowerCase()}`
            : checked.error
          : null;
      const dateFailure =
        askHearingDate && !isHearingDate(hearingDate)
          ? "Enter the date of the hearing"
          : null;
      setCaseReferenceError(caseFailure);
      setDateError(dateFailure);
      setChoiceError(null);
      if (caseFailure || dateFailure) {
        setAttempt((n) => n + 1);
        return;
      }
    } else {
      setCaseReferenceError(checked && !checked.ok ? checked.error : null);
      if (checked && !checked.ok) {
        setCaseReferenceErrorShown((shown) => shown + 1);
        caseReferenceInput.current?.focus();
        return;
      }
      if (askHearingDate && !isHearingDate(hearingDate)) {
        toast.error("Enter the date of the hearing.");
        return;
      }
    }
    const refusedBefore = beforeSend?.() ?? null;
    if (refusedBefore) {
      if (page) {
        setChoiceError(refusedBefore);
        setAttempt((n) => n + 1);
      } else {
        toast.error(refusedBefore);
      }
      return;
    }
    await send(selectedFile, {
      hearingDate,
      hearingId,
      // A recording added to a hearing keeps that hearing's reference: the
      // upload route refuses both together.
      caseReference:
        hearingId || !checked?.ok ? undefined : checked.caseReference,
    });
  };

  const checking = outcome?.state === "checking";
  // Held while it checks: the recording may have arrived with what was sent.
  const detailsHeld = uploading || checking;

  // The page learns of every change, the first time too (nothing chosen).
  const onDetailsChangeNow = useRef(onDetailsChange);
  onDetailsChangeNow.current = onDetailsChange;
  useEffect(() => {
    onDetailsChangeNow.current?.({
      file: selectedFile,
      caseReference,
      hearingDate,
    });
  }, [selectedFile, caseReference, hearingDate]);

  // A choice that was asked for is made: its error goes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: hearingId and choiceVersion are the triggers
  useEffect(() => {
    setChoiceError(null);
  }, [hearingId, choiceVersion]);

  const message = outcome ? (
    <UploadMessage
      key={outcomeShown}
      outcome={outcome}
      headingRef={messageHeading}
      headingLevel={page ? 2 : 3}
      onRetry={() => void handleSubmit()}
      onDismiss={() => {
        show(null);
        (selectedFile
          ? submitButton.current
          : page
            ? chooserButton.current
            : rootRef.current
        )?.focus();
      }}
    />
  ) : null;

  const dateFromFile = useMemo(
    () => (selectedFile ? dateNamedIn(selectedFile.name) : null),
    [selectedFile]
  );

  if (page) {
    // D41: the recording goes to that hearing whatever is typed, and the
    // hearing keeps its reference (a change is made on the hearing's page).
    const targetReferenceNote =
      targetReference &&
      caseReference.trim() !== "" &&
      caseReference.trim() !== targetReference.trim()
        ? `This recording will be added to ${targetReference}. Changing this does not rename that hearing.`
        : null;
    return (
      <div ref={formRoot}>
        <UploadPageView
          rootProps={getRootProps()}
          inputProps={getInputProps()}
          isDragActive={isDragActive}
          openChooser={open}
          chooserRef={chooserButton}
          submitRef={submitButton}
          onSubmit={() => void handleSubmit()}
          message={message}
          file={selectedFile}
          fileSeconds={fileSeconds}
          maxUploadBytes={maxUploadBytes}
          maxRecording={maxRecording}
          uploading={uploading}
          checking={checking}
          referenceLabel={referenceLabel}
          caseReference={caseReference}
          onCaseReferenceChange={(value) => {
            setCaseReference(value);
            setCaseReferenceError(null);
          }}
          caseReferenceId={caseReferenceId}
          caseReferenceError={caseReferenceError}
          targetReferenceNote={targetReferenceNote}
          askHearingDate={askHearingDate}
          hearingDate={hearingDate}
          onHearingDateChange={(value) => {
            setTypedDate(value);
            setNamedDate(null);
            setDateError(null);
          }}
          dateId={dateId}
          dateError={dateError}
          dateFromFile={dateFromFile}
          choiceId={choiceId}
          choiceError={choiceError}
          detailsExtra={detailsExtra}
          submitLabel={submitLabel}
          cancelHref={cancelHref}
          attempt={attempt}
        />
      </div>
    );
  }

  return (
    <div ref={formRoot} className="space-y-4">
      {message}

      {/* react-dropzone's root is a Tab stop that Enter and Space open the chooser from, so it is
          the button it acts as (4.1.2), named by the instruction it shows (2.4.6, 2.5.3). */}
      <div
        {...getRootProps({
          role: "button",
          "aria-labelledby": dropZoneLabelId,
          "aria-describedby": dropZoneHintId,
          "aria-disabled": uploading || undefined,
        })}
        className={cn(
          "border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors",
          isDragActive
            ? "border-primary bg-primary/5"
            : "border-border hover:border-primary/50 hover:bg-muted/30",
          uploading && "opacity-50 cursor-not-allowed"
        )}
      >
        {/* Not rendered, only opened: a visually hidden input is still focusable, and a
            control must not be nested in the button (axe nested-interactive). */}
        <input
          {...getInputProps({ style: { display: "none" } })}
          aria-label="Audio file input"
        />
        <Upload
          aria-hidden="true"
          className="mx-auto size-10 text-muted-foreground mb-3"
        />
        <p id={dropZoneLabelId} className="text-sm font-medium">
          {isDragActive
            ? "Drop the audio file here"
            : "Drag and drop an audio file, or click to browse"}
        </p>
        <div id={dropZoneHintId}>
          <p className="text-xs text-muted-foreground mt-1">
            MP3, WAV, MP4, M4A, OGG, FLAC supported
          </p>
          {/* DIAAT-408: the longest recording is the API's, read from GET /api/flags (4 hours until it says otherwise). */}
          <p className="text-xs text-muted-foreground mt-1">
            Recordings up to {maxRecording}. For long recordings, MP3 or M4A
            files are much smaller than WAV.
          </p>
        </div>
        {selectedFile && (
          <p className="text-sm text-primary mt-3 font-medium">
            Selected: {selectedFile.name}
          </p>
        )}
      </div>

      {askCaseReference && selectedFile && (
        <div className="flex flex-col gap-1">
          <label htmlFor={caseReferenceId} className="text-sm font-medium">
            Case reference
          </label>
          <p id={caseReferenceHintId} className="text-xs text-muted-foreground">
            Filled in from the file name. You can change it.
          </p>
          {caseReferenceError && (
            <p
              key={caseReferenceErrorShown}
              id={caseReferenceErrorId}
              role="alert"
              className="text-sm font-medium text-destructive dark:text-red-400"
            >
              <span className="sr-only">Error: </span>
              {caseReferenceError}
            </p>
          )}
          <input
            id={caseReferenceId}
            ref={caseReferenceInput}
            type="text"
            value={caseReference}
            onChange={(e) => setCaseReference(e.target.value)}
            disabled={detailsHeld}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={caseReferenceError !== null}
            aria-describedby={
              caseReferenceError
                ? `${caseReferenceHintId} ${caseReferenceErrorId}`
                : caseReferenceHintId
            }
            className={cn(
              "w-full rounded-md border px-3 py-1.5 font-normal focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50",
              caseReferenceError ? "border-destructive" : "border-border"
            )}
          />
        </div>
      )}

      {askHearingDate && (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Date of the hearing
            <input
              type="date"
              value={hearingDate}
              onChange={(e) => {
                setTypedDate(e.target.value);
                setNamedDate(null);
              }}
              disabled={detailsHeld}
              aria-describedby={dateNoteId}
              className="w-48 rounded-md border border-border px-3 py-1.5 font-normal focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            />
          </label>
          <p
            id={dateNoteId}
            role="status"
            className="text-xs text-muted-foreground"
          >
            {namedDate && (
              <>
                Taken from the file&rsquo;s name: {formatHearingDate(namedDate)}
                .
              </>
            )}
          </p>
        </div>
      )}

      <Button
        ref={submitButton}
        onClick={() => void handleSubmit()}
        disabled={!selectedFile || uploading || checking}
        className="w-full"
      >
        {uploading ? "Uploading…" : submitLabel}
      </Button>
    </div>
  );
}
