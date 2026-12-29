"use client";

import { StatePanel, StateText } from "@/components/states/state-panel";
import { useCopyReference } from "@/components/states/use-copy-reference";
import { Button } from "@/components/ui/button";
import { announce } from "@/lib/announce";
import {
  NO_REFERENCE,
  REFERENCE_COPIED,
  REFERENCE_INTRO,
  REFERENCE_NOT_COPIED,
  WENT_WRONG_TITLE,
} from "@/lib/error-reference";

/**
 * Something went wrong (DIAAT-565a, S-0.5, shell-27): an unexpected error. Says so, gives the
 * reference to quote to the BenchNotes team (the error's digest, shown in full) and offers
 * Copy reference and, where there is something to run again, Try again. A `role="alert"`.
 *
 * `reference` is `errorReference(error)`: with none (an error thrown in the browser has no
 * digest) the line says so and Copy reference is not offered, rather than copying nothing.
 * It never shows the error's message. The one primary action is Try again; with no `onRetry`
 * there is no such button (the caller has no tree to try again).
 *
 * It sets no page title: `app/error.tsx` does.
 */
export function SomethingWentWrong({
  reference,
  onRetry,
}: {
  reference?: string | null;
  onRetry?: () => void;
}) {
  const shown = reference || undefined;
  const { state, copy } = useCopyReference(shown, () =>
    announce(REFERENCE_COPIED)
  );

  return (
    <StatePanel
      alert
      title={WENT_WRONG_TITLE}
      actions={
        shown || onRetry ? (
          <>
            {onRetry ? (
              <Button type="button" onClick={onRetry}>
                Try again
              </Button>
            ) : null}
            {shown ? (
              <Button
                type="button"
                variant={onRetry ? "outline" : "default"}
                onClick={() => void copy()}
              >
                Copy reference
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {shown ? (
        <>
          <StateText>{REFERENCE_INTRO}</StateText>
          <p
            data-slot="error-reference"
            className="break-all font-mono text-foreground"
          >
            {shown}
          </p>
        </>
      ) : (
        <StateText>{NO_REFERENCE}</StateText>
      )}
      {state === "refused" ? (
        <StateText>{REFERENCE_NOT_COPIED}</StateText>
      ) : null}
    </StatePanel>
  );
}
