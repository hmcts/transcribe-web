"use client";

import { Download } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { announce } from "@/lib/announce";
import { saveBlob } from "@/lib/download";
import { dayLabel } from "@/lib/recording/recording-label";
import {
  EXPORT_ALL_DAYS,
  EXPORT_FAILED,
} from "@/lib/recording/transcript-export";
import {
  exportTranscript,
  TranscriptExportError,
} from "@/lib/recording/transcript-export-api";
import type { Hearing, HearingDay } from "@/lib/recording/types";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";
import { useTranscriptExport } from "@/providers/runtime-flags";

// DIAAT-561 (workspace-22, D8, SD-13): the entry points and the download of the transcript export.
// The file is made by the API (backend-7, one audit row); this is the control, the choice of day,
// the busy and failure states and the words spoken when it is done. Word only.

/** What is spoken and toasted when the file has been handed to the browser (D24: it is on the page too). */
export const TRANSCRIPT_EXPORTED = "Transcript exported";

/** The header's `⋯` button, where focus goes back to when nothing better is known. */
const HEADER_MENU = '[data-slot="hearing-menu-trigger"]';

/**
 * The days a person can choose between: those with a transcript. A day still being transcribed has
 * none to export, and the API answers 409 for a hearing with none at all.
 */
export function exportableDays(hearing: Hearing): HearingDay[] {
  return hearing.days.filter((day) => day.status === "COMPLETED");
}

/** "Error reference: abc" when the API gave one, so the person can quote it to support. */
export function errorReference(error: TranscriptExportError): string | null {
  return error.requestId ? `Error reference: ${error.requestId}` : null;
}

/**
 * Asks for the file and gives it to the browser to save. Resolves with the file name; throws
 * `TranscriptExportError` for a failure (its message is safe to show) and an `AbortError` when
 * `signal` was aborted, in which case nothing is saved.
 */
export async function downloadTranscriptExport(
  hearingId: string,
  options: { day?: string; signal?: AbortSignal } = {}
): Promise<string> {
  const file = await exportTranscript(hearingId, options);
  if (options.signal?.aborted) {
    throw new DOMException("The export was cancelled.", "AbortError");
  }
  saveBlob(file.blob, file.fileName);
  return file.fileName;
}

function exportFailure(err: unknown): TranscriptExportError {
  return err instanceof TranscriptExportError
    ? err
    : new TranscriptExportError(EXPORT_FAILED, 0);
}

function reportExported(): void {
  announce(TRANSCRIPT_EXPORTED);
  toast.success(TRANSCRIPT_EXPORTED);
}

/**
 * What starts an export from here: the workspace's own (it opens the dialog below), else a tab's
 * (`extras.exportTranscript`, how workspace-3 first offered it); nothing while `transcript_export`
 * is off or when the page has no recording to export (the live dictation). The API refuses
 * whatever the page does.
 */
export function useStartTranscriptExport(): (() => void) | undefined {
  const on = useTranscriptExport();
  const workspace = useWorkspace();
  const extras = useWorkspaceExtras();
  if (!on) return undefined;
  return workspace?.exportTranscript ?? extras.exportTranscript;
}

/**
 * The Transcript tab's toolbar button. Its name starts with its visible text (AC-X6); the icon is
 * decoration. Drawn only when an export can be started.
 */
export function ExportTranscriptButton() {
  const start = useStartTranscriptExport();
  if (!start) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-8 gap-1 px-2 text-sm"
      data-slot="export-transcript-button"
      onClick={start}
    >
      <Download aria-hidden="true" />
      Export transcript
    </Button>
  );
}

/**
 * "Export transcript" for a menu of another page (the hearing list's row menu, 548). The list does
 * not hold the hearing's days, so this asks for every day, as one file, and answers in toasts (a
 * menu has closed by the time the file is ready): the busy one is spoken, the failure stays until
 * dismissed (D24). Not offered without `recording.own` or with `transcript_export` off.
 */
export function ExportTranscriptMenuItem({
  hearingId,
  onDone,
}: {
  hearingId: string;
  /** Runs when the file was saved, for a page that wants to know (tests, analytics). */
  onDone?: (fileName: string) => void;
}) {
  const on = useTranscriptExport();
  const { can } = useAccess();
  if (!on || !can("recording.own")) return null;
  return (
    <DropdownMenuItem
      onSelect={() => {
        void exportWholeHearing(hearingId).then((name) => {
          if (name) onDone?.(name);
        });
      }}
    >
      <Download aria-hidden="true" />
      Export transcript
    </DropdownMenuItem>
  );
}

/** Every day of a hearing, saved as one file, with the answers a closed menu cannot give itself. */
async function exportWholeHearing(hearingId: string): Promise<string | null> {
  const busy = toast.info("Preparing the transcript…");
  announce("Preparing the transcript");
  try {
    const name = await downloadTranscriptExport(hearingId);
    toast.dismiss(busy);
    reportExported();
    return name;
  } catch (err) {
    toast.dismiss(busy);
    const failure = exportFailure(err);
    toast.error(failure.message, {
      description: errorReference(failure) ?? undefined,
    });
    return null;
  }
}

type Phase = "idle" | "preparing" | "failed";

/**
 * The export dialog (DIAAT-561): for a hearing of several days with a transcript, a choice of "All
 * days" or one day; for one, no choice and the file is asked for as soon as it opens. Mounted only
 * while open, so each opening starts clean. The button says "Preparing…" with `aria-busy`; a
 * failure is a persistent `role="alert"` with the API's error reference, and Try again; Cancel (or
 * Escape) abandons the request and nothing is saved. On success the dialog closes, "Transcript
 * exported" is spoken, and focus goes back to where the export was started.
 */
export function ExportTranscriptDialog({
  hearing,
  onClose,
  restoreFocus,
}: {
  hearing: Hearing;
  onClose: () => void;
  /** Where focus goes when the dialog has closed. */
  restoreFocus?: () => HTMLElement | null;
}) {
  const days = exportableDays(hearing);
  const needsChoice = days.length > 1;
  const [choice, setChoice] = useState<string>(EXPORT_ALL_DAYS);
  const [phase, setPhase] = useState<Phase>(needsChoice ? "idle" : "preparing");
  const [failure, setFailure] = useState<TranscriptExportError | null>(null);
  const controller = useRef<AbortController | null>(null);
  const choiceRef = useRef(choice);
  choiceRef.current = choice;
  const id = useId();

  const start = async () => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setPhase("preparing");
    setFailure(null);
    const day =
      needsChoice && choiceRef.current !== EXPORT_ALL_DAYS
        ? choiceRef.current
        : undefined;
    try {
      await downloadTranscriptExport(hearing.id, { day, signal: mine.signal });
    } catch (err) {
      // Cancelled by the person (or by a second request): not a failure, and nothing to say.
      if (mine.signal.aborted) return;
      setFailure(exportFailure(err));
      setPhase("failed");
      return;
    }
    if (mine.signal.aborted) return;
    reportExported();
    onClose();
  };

  // One day: nothing to choose, so ask at once. Leaving abandons a request still under way.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once, when the dialog opens
  useEffect(() => {
    if (!needsChoice) void start();
    return () => controller.current?.abort();
  }, []);

  const preparing = phase === "preparing";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = restoreFocus?.();
          target?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>Export transcript</DialogTitle>
          <DialogDescription>
            A Word document (.docx) of the transcript. It is generated
            automatically and is not the official record.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          {needsChoice ? (
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Which days</legend>
              <RadioGroup
                value={choice}
                onValueChange={setChoice}
                disabled={preparing}
              >
                <span className="flex items-center gap-2 text-sm">
                  <RadioGroupItem
                    value={EXPORT_ALL_DAYS}
                    id={`${id}-all`}
                    className="size-6"
                  />
                  <label htmlFor={`${id}-all`}>All days</label>
                </span>
                {days.map((day) => (
                  <span
                    key={day.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <RadioGroupItem
                      value={day.id}
                      id={`${id}-${day.id}`}
                      className="size-6"
                    />
                    <label htmlFor={`${id}-${day.id}`}>{dayLabel(day)}</label>
                  </span>
                ))}
              </RadioGroup>
            </fieldset>
          ) : null}
          {/* Always on the page, so a screen reader hears the text that arrives in it. */}
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {preparing
              ? "Preparing the transcript. A long hearing can take a little while."
              : ""}
          </p>
          {failure ? (
            <div role="alert" className="space-y-1 text-sm text-destructive">
              <p className="font-medium">{failure.message}</p>
              {errorReference(failure) ? (
                <p>{errorReference(failure)}</p>
              ) : null}
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            // Not `disabled`: the button keeps focus while it works, and its state is spoken.
            aria-busy={preparing}
            aria-disabled={preparing}
            onClick={() => {
              if (!preparing) void start();
            }}
          >
            {preparing
              ? "Preparing…"
              : phase === "failed"
                ? "Try again"
                : "Export"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Mounted once in the workspace beside the drawers: shows the export dialog while the workspace
 * says it is open. Nothing is drawn with the flag off, so a stray open does nothing.
 */
export function ExportTranscriptHost() {
  const workspace = useWorkspace();
  const on = useTranscriptExport();
  const hearing = workspace?.hearing ?? null;
  if (!workspace || !hearing || !on || !workspace.exportOpen) return null;
  const { setExportOpen, exportOpener } = workspace;
  return (
    <ExportTranscriptDialog
      hearing={hearing}
      onClose={() => setExportOpen(false)}
      restoreFocus={() => {
        const opener = exportOpener.current;
        // A menu has closed by then and left focus on nothing: the header's actions button stands in.
        return opener?.isConnected
          ? opener
          : document.querySelector<HTMLElement>(HEADER_MENU);
      }}
    />
  );
}
