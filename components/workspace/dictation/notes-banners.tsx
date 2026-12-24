"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { RestoreOffer } from "@/components/workspace/dictation/use-dictation";

/** The name of the restore offer's region (S-3.12): a screen reader lists it among the landmarks. */
export const UNSAVED_DICTATION_REGION = "Unsaved dictation";
/** The same, when what was found is the hearing's own saved notes (workspace-26). */
export const HEARING_NOTES_REGION = "Saved notes for this hearing";

/**
 * Focus has nowhere to go when the offer it was on is answered and the banner leaves: send it to
 * the page's main, as the app does after a route change, rather than to the top of the document.
 */
function focusMain() {
  requestAnimationFrame(() => {
    document.getElementById("main-content")?.focus({ preventScroll: true });
  });
}

/**
 * The earlier dictation found on the server, offered back in the page (DIAAT-547, workspace-27;
 * S-3.12, D24). It replaces the toast `/record` still uses: it does not go away by itself, its words
 * are on the page, and until it is answered nothing the judge types is saved over it (the hook holds
 * the saves, and the leave guard asks). Restore keeps it and Discard asks, in a named confirm,
 * before the server deletes it.
 */
export function RestoreOfferBanner({
  offer,
  onRestore,
  onDiscard,
}: {
  offer: RestoreOffer;
  onRestore: () => void;
  /** Delete the draft on the server; rejects when that failed, which keeps the confirm open. */
  onDiscard: () => Promise<void>;
}) {
  const titleId = useId();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  // A hearing's own notes are not an earlier dictation: say what Discard deletes (no retention
  // wording, D38).
  const ofHearing = offer.store === "hearing";

  return (
    <section
      aria-labelledby={titleId}
      data-testid="restore-offer"
      className="border-b border-amber-300 bg-amber-100 px-4 py-3 text-amber-950 sm:px-6 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64 text-sm">
          {/* The region's name is the fixed words; the line under it is the live toast's. */}
          <p id={titleId} className="sr-only">
            {ofHearing ? HEARING_NOTES_REGION : UNSAVED_DICTATION_REGION}
          </p>
          <p className="font-semibold">
            {ofHearing
              ? `Notes saved with this hearing, last saved ${offer.when}`
              : `${offer.found} found from ${offer.when}`}
          </p>
          <p className="mt-0.5">
            {offer.words === 1 ? "1 word" : `${offer.words} words`}.{" "}
            {offer.deletedIn
              ? `It will be deleted in ${offer.deletedIn}. `
              : null}
            What you type is not saved until you restore it or discard it.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onRestore();
              focusMain();
            }}
          >
            Restore
          </Button>
          <Button
            ref={discardButton}
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setError(null);
              setAsking(true);
            }}
          >
            Discard
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={(open) => {
          setAsking(open);
          if (open) return;
          setError(null);
          // The dialog has no trigger of its own for Radix to return focus to: Discard it is, if
          // the offer is still there (when it was answered the banner is gone and focus moved).
          requestAnimationFrame(() => discardButton.current?.focus());
        }}
        title={
          ofHearing
            ? "Discard this hearing's saved notes?"
            : "Discard the unsaved dictation?"
        }
        description={
          ofHearing
            ? "They will be deleted from this hearing now. You can't get them back."
            : "It will be deleted now. You can't get it back."
        }
        cancelLabel="Keep it"
        confirmLabel="Discard"
        destructive
        onConfirm={async () => {
          try {
            await onDiscard();
          } catch (failure) {
            setError(
              ofHearing
                ? "This hearing's saved notes could not be deleted. Try again, or keep them and restore them."
                : "The unsaved dictation could not be deleted. Try again, or keep it and restore it."
            );
            throw failure;
          }
          focusMain();
        }}
      >
        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </ConfirmDialog>
    </section>
  );
}
