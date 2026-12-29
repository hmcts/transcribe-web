"use client";

import { FileAudio, Upload } from "lucide-react";
import Link from "next/link";
import type React from "react";
import { type RefObject, useEffect, useRef } from "react";
import type { DropzoneInputProps, DropzoneRootProps } from "react-dropzone";
import { Button } from "@/components/ui/button";
import {
  ErrorSummary,
  type ErrorSummaryItem,
} from "@/components/ui/error-summary";
import { Field, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useErrorTitle } from "@/hooks/use-error-title";
import { CASE_REFERENCE_MAX_LENGTH } from "@/lib/recording/case-reference";
import { formatHearingDate } from "@/lib/recording/hearing-date";
import { formatBytes } from "@/lib/recording/upload-limits";
import { cn, formatDuration } from "@/lib/recording/utils";

// DIAAT-560b: the markup of `AudioUpload variant="page"` (the Add a recording
// page, P:3092-3162). Only markup lives here: every rule (what is refused, the
// upload reference, the follow-up after a lost answer, the leave guard) stays in
// audio-upload.tsx and runs the same for both variants.

/** The id of the format hint the "Choose file" button is described by (P:3119). */
export const FORMAT_HINT_ID = "fmt-h";

/** What a page may put after the fields: a node, or a function of the choice error's id (hearings-12). */
export type UploadDetailsExtra =
  | React.ReactNode
  | ((state: { choiceErrorId: string | undefined }) => React.ReactNode);

export interface UploadPageViewProps {
  rootProps: DropzoneRootProps;
  inputProps: DropzoneInputProps;
  isDragActive: boolean;
  openChooser: () => void;
  chooserRef: RefObject<HTMLButtonElement | null>;
  submitRef: RefObject<HTMLButtonElement | null>;
  onSubmit: () => void;
  /** The UploadMessage, when there is one. */
  message: React.ReactNode;
  file: File | null;
  /** Read from the file in the browser; undefined when it could not be. */
  fileSeconds?: number;
  maxUploadBytes: number | null;
  /** "4 hours": the API's longest recording, worded. */
  maxRecording: string;
  uploading: boolean;
  /** Held while it checks whether a recording whose answer was lost arrived. */
  checking: boolean;
  referenceLabel: string;
  caseReference: string;
  onCaseReferenceChange: (value: string) => void;
  caseReferenceId: string;
  caseReferenceError: string | null;
  /** The hearing a recording is being added to: its reference, for the note on a change. */
  targetReferenceNote: string | null;
  askHearingDate: boolean;
  hearingDate: string;
  onHearingDateChange: (value: string) => void;
  dateId: string;
  dateError: string | null;
  /** The date the file's name gives, for the hint. */
  dateFromFile: string | null;
  choiceId: string;
  choiceError: string | null;
  /** Whatever sits after the fields (the smart-match card). */
  detailsExtra?: UploadDetailsExtra;
  submitLabel: string;
  cancelHref?: string;
  /** Counts refused submits: the summary takes focus again on each. */
  attempt: number;
}

// A small file in KB, not "0 MB"; above a megabyte, the live wording of sizes.
function fileSize(size: number): string {
  return size < 1024 * 1024
    ? `${Math.max(1, Math.round(size / 1024))} KB`
    : formatBytes(size);
}

function fileFacts(
  file: File,
  seconds: number | undefined,
  named: string | null
) {
  const facts = [fileSize(file.size)];
  if (seconds !== undefined && seconds > 0) facts.push(formatDuration(seconds));
  if (named) facts.push(`recorded ${formatHearingDate(named)}`);
  return facts.join(" · ");
}

export function UploadPageView(props: UploadPageViewProps) {
  const {
    file,
    uploading,
    checking,
    caseReferenceError,
    dateError,
    choiceError,
  } = props;
  const held = uploading || checking;

  const errors: ErrorSummaryItem[] = [];
  if (caseReferenceError) {
    errors.push({ id: props.caseReferenceId, message: caseReferenceError });
  }
  if (props.askHearingDate && dateError) {
    errors.push({ id: props.dateId, message: dateError });
  }
  if (choiceError) errors.push({ id: props.choiceId, message: choiceError });
  useErrorTitle(errors.length > 0);

  const noteId = `${props.caseReferenceId}-note`;

  // Choosing a file swaps the "Choose file" button for the file row, so the button that opened
  // the file dialog (and that the browser gives focus back to) is gone and focus would drop to
  // the page (2.4.3). Focus goes to the first thing to do next, the reference, and the choice is
  // said (4.1.3). Only when focus is lost: a user who has moved on keeps their place.
  const chosen = useRef(false);
  const { caseReferenceId } = props;
  useEffect(() => {
    const isChosen = file !== null;
    if (isChosen && !chosen.current) {
      const active = document.activeElement;
      if (!active || active === document.body) {
        document.getElementById(caseReferenceId)?.focus();
      }
    }
    chosen.current = isChosen;
  }, [file, caseReferenceId]);

  return (
    <div
      {...props.rootProps}
      className="space-y-4"
      data-testid="add-recording-upload"
    >
      <input {...props.inputProps} aria-label="Audio file input" />

      {/* Always in the page, so that what is put in it is read out (WCAG 4.1.3). */}
      <div role="status" className="sr-only">
        {file ? `Chosen: ${file.name}, ${fileSize(file.size)}` : null}
      </div>

      <ErrorSummary errors={errors} focusKey={props.attempt} />

      {props.message}

      {file === null ? (
        <>
          <div
            className={cn(
              "rounded-xl border-[1.5px] border-dashed px-6 py-11 text-center transition-colors motion-reduce:transition-none",
              props.isDragActive
                ? "border-primary bg-primary/5"
                : "border-[color:var(--bn-border-strong,hsl(var(--border)))] bg-card"
            )}
          >
            <Upload
              aria-hidden="true"
              className="mx-auto mb-3.5 size-9 text-muted-foreground"
            />
            <h2 className="text-base font-semibold">
              Drop an audio file here, or choose one
            </h2>
            <p
              id={FORMAT_HINT_ID}
              className="mt-1.5 text-sm text-muted-foreground"
            >
              MP3, M4A, WAV, MP4, OGG or FLAC
              {props.maxUploadBytes !== null
                ? ` · up to ${formatBytes(props.maxUploadBytes)}`
                : ""}
              {` · recordings up to ${props.maxRecording}`}
            </p>
            <Button
              ref={props.chooserRef}
              type="button"
              onClick={props.openChooser}
              disabled={uploading}
              aria-describedby={FORMAT_HINT_ID}
              className="mt-4"
            >
              Choose file
            </Button>
          </div>
          <p className="text-[13px] text-muted-foreground">
            For long recordings, MP3 or M4A files are much smaller than WAV, so
            they upload faster.
          </p>
        </>
      ) : (
        <>
          <div className="flex items-center gap-3.5 rounded-lg border border-border bg-card p-4">
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-primary/10 text-primary"
            >
              <FileAudio className="size-5" />
            </span>
            <div className="min-w-0 grow">
              <p className="break-words font-semibold">{file.name}</p>
              <p className="text-sm text-muted-foreground">
                {fileFacts(file, props.fileSeconds, props.dateFromFile)}
              </p>
            </div>
            <Button
              ref={props.chooserRef}
              type="button"
              variant="ghost"
              size="sm"
              onClick={props.openChooser}
              disabled={held}
            >
              Choose a different file
            </Button>
          </div>

          <div className="space-y-5 rounded-xl border border-border bg-card p-5">
            <Field
              id={props.caseReferenceId}
              label={props.referenceLabel}
              hint="Filled in from the file name. You can change it."
              error={caseReferenceError}
            >
              {(control) => (
                <Input
                  {...control}
                  type="text"
                  value={props.caseReference}
                  onChange={(event) =>
                    props.onCaseReferenceChange(event.target.value)
                  }
                  maxLength={CASE_REFERENCE_MAX_LENGTH}
                  disabled={held}
                  autoComplete="off"
                  spellCheck={false}
                  aria-required="true"
                  aria-describedby={
                    [
                      control["aria-describedby"],
                      props.targetReferenceNote ? noteId : "",
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                />
              )}
            </Field>
            {/* In the page before it is filled, so a note that appears is read out (WCAG 4.1.3). */}
            <p
              id={noteId}
              role="status"
              className="-mt-3 text-[13px] text-muted-foreground"
            >
              {props.targetReferenceNote}
            </p>

            {props.askHearingDate ? (
              <Field
                id={props.dateId}
                label="Date of the hearing"
                hint={
                  props.dateFromFile
                    ? `Taken from the file: ${formatHearingDate(props.dateFromFile)}`
                    : "Today unless you change it"
                }
                error={dateError}
              >
                {(control) => (
                  <div className="max-w-52">
                    <Input
                      {...control}
                      type="date"
                      value={props.hearingDate}
                      onChange={(event) =>
                        props.onHearingDateChange(event.target.value)
                      }
                      disabled={held}
                      aria-required="true"
                    />
                  </div>
                )}
              </Field>
            ) : null}

            {/* hearings-12 puts the match card here. The wrapper is what the summary's link
                focuses (the first control inside it), and carries the choice's error. */}
            <div id={props.choiceId} className="space-y-2.5 empty:hidden">
              {choiceError ? (
                <FieldError id={`${props.choiceId}-error`}>
                  {choiceError}
                </FieldError>
              ) : null}
              {typeof props.detailsExtra === "function"
                ? props.detailsExtra({
                    choiceErrorId: choiceError
                      ? `${props.choiceId}-error`
                      : undefined,
                  })
                : props.detailsExtra}
            </div>
          </div>

          {/* Present before it is filled, so the words are read out when the send starts. */}
          <div role="status" className="text-sm text-muted-foreground">
            {uploading ? (
              <>
                <p className="font-semibold text-foreground">Uploading…</p>
                <p>Keep this page open until it has uploaded.</p>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            {props.cancelHref ? (
              <Button asChild variant="outline">
                <Link href={props.cancelHref}>Cancel</Link>
              </Button>
            ) : null}
            <Button
              ref={props.submitRef}
              type="button"
              onClick={props.onSubmit}
              disabled={held}
            >
              {uploading ? "Uploading…" : props.submitLabel}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
