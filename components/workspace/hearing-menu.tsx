"use client";

import {
  Download,
  History,
  Info,
  MoreHorizontal,
  Plus,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDecisionState } from "@/components/workspace/decision/use-decision-state";
import { useWorkspaceExtras } from "@/components/workspace/extras-context";
import { useStartTranscriptExport } from "@/components/workspace/transcript/export-transcript";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useHearingsListHref } from "@/hooks/use-hearings-list-href";
import { countUnit } from "@/lib/recording/recording-label";
import type { Hearing } from "@/lib/recording/types";
import { toast } from "@/lib/toast";
import {
  DeleteHearingFailed,
  deleteDescription,
  deleteHearingWithNoDay,
  deleteRecordingHearing,
  deleteTitle,
  focusListHeadingWhenArrived,
} from "@/lib/workspace/delete-hearing";
import type { WorkspaceSubject } from "@/lib/workspace/tabs";
import { useAccess } from "@/providers/access";
import { useMultiDayHearings } from "@/providers/runtime-flags";

const ADD_AUDIO_HEADING_ID = "add-audio-heading";

/**
 * "Add a recording (another day)": the existing Add audio panel is in the page, so go to it and
 * put focus on its heading (made focusable for the moment) so a keyboard or screen reader user
 * lands where the page scrolled.
 */
function focusAddAudioPanel(): void {
  const heading = document.getElementById(ADD_AUDIO_HEADING_ID);
  if (!heading) return;
  if (!heading.hasAttribute("tabindex")) {
    heading.setAttribute("tabindex", "-1");
    heading.addEventListener(
      "blur",
      () => heading.removeAttribute("tabindex"),
      {
        once: true,
      }
    );
  }
  heading.scrollIntoView?.({ block: "start" });
  heading.focus({ preventScroll: true });
}

type Confirming = "delete" | "discard" | null;

/**
 * The hearing's actions menu, the `⋯` button of the workspace header (DIAAT-556, prototype
 * 2330-2368 and 2943-2950). Radix `dropdown-menu`, so arrows, Home, End, typeahead and Escape
 * (focus back to the button) are the kit's. Delete is last, after a separator, in the danger style,
 * and asks for a named confirm (AC-X13): it is never next to a Save button.
 *
 * An item that moves focus or opens a dialog does so after the menu has closed (the menu's
 * close-focus would otherwise take it back to the button).
 */
export function HearingMenu({
  hearingId,
  subject,
  reference,
  hearing,
}: {
  hearingId: string;
  subject: WorkspaceSubject;
  reference: string;
  hearing: Hearing | null;
}) {
  const router = useRouter();
  const listHref = useHearingsListHref(subject);
  const extras = useWorkspaceExtras();
  const workspace = useWorkspace();
  const multiDayHearings = useMultiDayHearings();
  const startExport = useStartTranscriptExport();
  const { can } = useAccess();
  const decision = useDecisionState();

  const triggerRef = useRef<HTMLButtonElement>(null);
  const afterClose = useRef<(() => void) | null>(null);
  const gone = useRef(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [error, setError] = useState<string | null>(null);

  // A hearing entity with no recording day has nothing to be about, export or delete here.
  const isRecording = subject !== "current" && hearing !== null;
  const addRecording = isRecording && multiDayHearings;
  // The drawers belong to the workspace (workspace-8); a tab may still supply its own.
  const about = isRecording ? workspace?.openAbout : undefined;
  // A hearing entity with no recording has History only where the judge may read the audit rows,
  // which is all it shows (D41: a case reference change is a `hearing.edit` row).
  const history =
    extras.openHistory ??
    (isRecording || can("recording.audit.read")
      ? workspace?.openHistory
      : undefined);
  const exportTranscript = isRecording ? startExport : undefined;
  const discard = subject === "current" ? extras.discardAction : undefined;
  // From `hearing_records` the subject is "hearing" (a hearing entity), which may have no day:
  // it is deleted through `DELETE /api/hearing-records/{id}` (D4), by whoever owns hearings.
  const hearingRecordsOn = subject === "hearing";
  const noDayEntity = hearingRecordsOn && hearing === null;
  const canDelete = isRecording || (noDayEntity && can("hearing.own"));
  const hasOther = addRecording || about || history || exportTranscript;
  if (!hasOther && !canDelete && !discard) return null;

  const later = (run: () => void) => () => {
    afterClose.current = run;
  };

  const askToDelete = later(() => {
    setError(null);
    setConfirming("delete");
  });
  const askToDiscard = later(() => setConfirming("discard"));

  const closed = (open: boolean) => {
    if (open) return;
    setConfirming(null);
    setError(null);
    // The dialog has no opener of its own: focus goes back to the `⋯` button, unless the page is
    // on its way to the hearing list.
    if (!gone.current) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  const deleteHearing = async () => {
    try {
      if (hearing) await deleteRecordingHearing(hearingId);
      else await deleteHearingWithNoDay(hearingId);
    } catch (err) {
      setError(
        err instanceof DeleteHearingFailed
          ? err.message
          : "Not every recording of this hearing could be deleted. Try again."
      );
      throw err;
    }
    gone.current = true;
    toast.success(`"${reference}" deleted`);
    const from = window.location.pathname;
    router.push(listHref);
    focusListHeadingWhenArrived(from);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant="outline"
            size="icon"
            aria-label={`More actions for ${reference}`}
            data-slot="hearing-menu-trigger"
          >
            <MoreHorizontal aria-hidden="true" className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          loop
          onCloseAutoFocus={(event) => {
            const run = afterClose.current;
            if (!run) return;
            afterClose.current = null;
            event.preventDefault();
            run();
          }}
        >
          {addRecording ? (
            <DropdownMenuItem onSelect={later(focusAddAudioPanel)}>
              <Plus aria-hidden="true" />
              Add a recording (another day)
            </DropdownMenuItem>
          ) : null}
          {about ? (
            <DropdownMenuItem onSelect={later(about)}>
              <Info aria-hidden="true" />
              About this recording
            </DropdownMenuItem>
          ) : null}
          {history ? (
            <DropdownMenuItem onSelect={later(history)}>
              <History aria-hidden="true" />
              History
            </DropdownMenuItem>
          ) : null}
          {exportTranscript ? (
            <DropdownMenuItem onSelect={later(exportTranscript)}>
              <Download aria-hidden="true" />
              Export transcript
            </DropdownMenuItem>
          ) : null}
          {hasOther && (canDelete || discard) ? (
            <DropdownMenuSeparator />
          ) : null}
          {canDelete ? (
            <DropdownMenuItem variant="danger" onSelect={askToDelete}>
              <Trash2 aria-hidden="true" />
              Delete hearing…
            </DropdownMenuItem>
          ) : null}
          {discard ? (
            <DropdownMenuItem variant="danger" onSelect={askToDiscard}>
              <Trash2 aria-hidden="true" />
              {discard.label}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {canDelete ? (
        <ConfirmDialog
          open={confirming === "delete"}
          onOpenChange={closed}
          title={
            <span className="wrap-anywhere">{deleteTitle(reference)}</span>
          }
          description={
            <span className="wrap-anywhere">
              {deleteDescription(
                reference,
                hearing?.days.length ?? 0,
                countUnit(hearing?.days ?? []),
                {
                  hearingRecords: hearingRecordsOn,
                  issuedDecision: decision?.state === "issued",
                  issuedVersion:
                    decision?.document?.has_issued_version === true,
                }
              )}
            </span>
          }
          cancelLabel="Keep hearing"
          confirmLabel="Delete hearing"
          destructive
          onConfirm={deleteHearing}
        >
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </ConfirmDialog>
      ) : null}

      {discard ? (
        <ConfirmDialog
          open={confirming === "discard"}
          onOpenChange={closed}
          title="Discard this dictation?"
          description="It will be deleted now. You can't get it back."
          cancelLabel="Keep it"
          confirmLabel="Discard"
          destructive
          onConfirm={() => discard.onClick()}
        />
      ) : null}
    </>
  );
}
