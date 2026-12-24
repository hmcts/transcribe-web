"use client";

import {
  CheckCheck,
  Ellipsis,
  Eye,
  FileDown,
  Pencil,
  Trash2,
  Undo2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { RenameDialog } from "@/components/hearings/rename-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ExportTranscriptMenuItem } from "@/components/workspace/transcript/export-transcript";
import { track } from "@/lib/analytics";
import { downloadTranscriptDocument } from "@/lib/download";
import {
  DOWNLOAD_FAILED,
  isIssuedItem,
  isNotReady,
  issuedMenuLabel,
  issuedMessage,
  notReadyMessage,
  RENAMED,
  renameFailedMessage,
  setItemIssued,
  updateFailedMessage,
} from "@/lib/hearings/actions";
import { accessibleNameOf } from "@/lib/hearings/names";
import type { HearingListItem } from "@/lib/hearings/types";
import { TOAST_DURATION_MS, toast } from "@/lib/toast";
import { useTranscripts } from "@/providers/transcripts";

// DIAAT-548b: the row menu of the Hearings list (P:2300-2312, live
// components/meetings-table/row-actions.tsx).
//
// Items, in order: Open; Rename… (dictations); Download document (when the
// dictation has one); Export transcript (recordings, DIAAT-561 / D8: the item
// hides itself while `transcript_export` is off or without `recording.own`);
// Mark as issued / not issued (dictations); a separator; Delete…
// (destructive, last: AC-X13). A recording row has Open, Export transcript and
// Delete: its case reference is changed on its hearing page (D41), and issuing
// belongs to dictations in Phase 1 (D28). The item set comes from `item.can`
// (the list model), so this file holds no role or permission rule.
//
// Radix `DropdownMenu` gives the keyboard contract: Enter or Space opens,
// Arrow Up/Down move and wrap, Escape closes and returns focus to the button.
//
// Delete… only reports the request (`onDelete`): the confirm, the call and the
// partial-failure report are hearings-7's.

export function HearingRowActions({
  item,
  onOpenSheet,
  onDelete,
  onAnnounce,
}: {
  item: HearingListItem;
  /** Open a dictation: the preview sheet. */
  onOpenSheet: (item: HearingListItem) => void;
  /** Delete… was chosen. */
  onDelete: (item: HearingListItem) => void;
  /**
   * The text of a toast, for the page's own live region (D24: every toast's
   * content must also be on the page).
   */
  onAnnounce?: (message: string) => void;
}) {
  const router = useRouter();
  const { renameTranscription, refreshMetadata } = useTranscripts();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [renaming, setRenaming] = useState(false);
  const busy = useRef(false);

  const { meeting } = item;
  const isDictation = item.source === "dictation" && meeting !== undefined;
  const isIssued = isIssuedItem(item);

  const success = (message: string) => {
    toast.success(message, { duration: TOAST_DURATION_MS });
    onAnnounce?.(message);
  };
  const failure = (message: string) => {
    // An error toast stays until it is dismissed (lib/toast, D24).
    toast.error(message);
    onAnnounce?.(message);
  };

  const open = () => {
    if (item.open.kind === "href") {
      router.push(item.open.href);
    } else {
      onOpenSheet(item);
    }
  };

  const download = async () => {
    try {
      await downloadTranscriptDocument(item.id);
    } catch (error) {
      console.error("Error downloading document:", error);
      failure(DOWNLOAD_FAILED);
    }
  };

  const toggleIssued = async () => {
    if (busy.current) return;
    busy.current = true;
    const issued = !isIssued;
    try {
      await setItemIssued(item, issued);
      await refreshMetadata();
      success(issuedMessage(item.reference, issued));
    } catch (error) {
      console.error("Error updating the issued state:", error);
      failure(
        isNotReady(error)
          ? notReadyMessage(item.reference)
          : updateFailedMessage(item.reference)
      );
      // The list must not show a state the server did not accept.
      try {
        await refreshMetadata();
      } catch (refreshError) {
        console.error("Error refreshing the list:", refreshError);
      }
    } finally {
      busy.current = false;
    }
  };

  const rename = async (name: string) => {
    try {
      track("renamed_transcript", { transcriptId: item.id });
      await renameTranscription(item.id, name);
    } catch (error) {
      console.error("Error renaming transcript:", error);
      failure(renameFailedMessage(item.reference));
      throw error;
    }
    success(RENAMED);
    setRenaming(false);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon"
            className="size-8 p-0"
            aria-label={`Actions for ${accessibleNameOf(item)}`}
          >
            <Ellipsis aria-hidden="true" className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52" loop>
          <DropdownMenuItem onSelect={open}>
            <Eye aria-hidden="true" className="mr-2 size-4" />
            Open
          </DropdownMenuItem>
          {isDictation && item.can.rename ? (
            <DropdownMenuItem onSelect={() => setRenaming(true)}>
              <Pencil aria-hidden="true" className="mr-2 size-4" />
              Rename…
            </DropdownMenuItem>
          ) : null}
          {isDictation && item.can.download ? (
            <DropdownMenuItem onSelect={() => void download()}>
              <FileDown aria-hidden="true" className="mr-2 size-4" />
              Download document
            </DropdownMenuItem>
          ) : null}
          {item.source === "recording" ? (
            <ExportTranscriptMenuItem hearingId={item.id} />
          ) : null}
          {isDictation && item.can.markIssued ? (
            <DropdownMenuItem onSelect={() => void toggleIssued()}>
              {isIssued ? (
                <Undo2 aria-hidden="true" className="mr-2 size-4" />
              ) : (
                <CheckCheck aria-hidden="true" className="mr-2 size-4" />
              )}
              {issuedMenuLabel(isIssued)}
            </DropdownMenuItem>
          ) : null}
          {item.can.delete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onSelect={() => onDelete(item)}
              >
                <Trash2 aria-hidden="true" className="mr-2 size-4" />
                Delete…
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      {isDictation ? (
        <RenameDialog
          open={renaming}
          reference={item.reference}
          initialName={meeting.source.title || ""}
          onSave={rename}
          onClose={() => setRenaming(false)}
          returnFocus={() => triggerRef.current?.focus()}
        />
      ) : null}
    </>
  );
}
