"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import { type CountUnit, counted } from "@/lib/recording/recording-label";
import { toast } from "@/lib/toast";

interface DeleteJobButtonProps {
  // DIAAT-428: the rows are hearings; deleting one deletes every day of it. The API deletes the
  // notes and the decision saved with the hearing too, whatever the redesign flags say
  // (`delete_hearing_records`), so the confirm says so. Deleting one day of a hearing
  // (`DeleteDayButton`) keeps them, even when it is the last day.
  hearingId: string;
  caseReference: string;
  dayCount?: number;
  countedIn?: CountUnit;
  onDeleted: (hearingId: string) => void;
}

export function DeleteJobButton({
  hearingId,
  caseReference,
  dayCount = 1,
  countedIn = "day",
  onDeleted,
}: DeleteJobButtonProps) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const response = await recordingFetch(
        apiPath(`/api/hearings/${hearingId}`),
        {
          method: "DELETE",
        }
      );
      if (!response.ok) {
        throw new Error(`Delete failed: ${response.status}`);
      }
      toast.success(`"${caseReference}" deleted`);
      setOpen(false);
      onDeleted(hearingId);
    } catch (err) {
      console.error(err);
      toast.error(`Could not delete "${caseReference}"`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Delete ${caseReference}`}
          // The row is click-to-navigate; keep the click on the button.
          onClick={(e) => e.stopPropagation()}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </Button>
      </AlertDialogTrigger>
      {/* React replays events through the React component tree, not the DOM
          tree, so a click here (e.g. Cancel) would still bubble to the
          parent row's click-to-navigate handler despite the DOM portal. */}
      <AlertDialogContent onClick={(e) => e.stopPropagation()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this record?</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {dayCount > 1
              ? `This will permanently delete all ${counted(dayCount, countedIn)} of audio and their transcripts for`
              : "This will permanently delete the audio file and transcript for"}{" "}
            &ldquo;{caseReference}&rdquo;. Any notes and decision saved with
            this hearing are deleted too. This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            // Prevent Radix's default auto-close so the dialog stays open if
            // the request fails (the item must remain — AC6).
            onClick={(e) => {
              e.preventDefault();
              handleDelete();
            }}
            disabled={deleting}
            // The kit's solid danger button (AC-X13).
            variant="danger-solid"
          >
            {deleting ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
