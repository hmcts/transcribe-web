import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { DecisionError } from "@/lib/decision/errors";

// DIAAT-538: the states the tab shows when there is no document to draw.

/** Loading: a status, busy, so it is announced once and the page is known to be waiting. */
export function DecisionLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      data-slot="decision-loading"
      className="py-10 text-center text-sm text-muted-foreground"
    >
      Loading the decision…
    </div>
  );
}

/**
 * The decision could not be read: the live words of the hearing page ("... could not be loaded", "Check
 * your connection, then try again."), as an `h2` because the workspace holds the page's one `h1`.
 * A refusal that is not about the connection says what the API said instead.
 */
export function DecisionCouldNotLoad({
  error,
  onRetry,
  retrying,
}: {
  error: DecisionError | null;
  onRetry: () => void;
  retrying: boolean;
}) {
  // A refusal that a second try cannot change: the API's own sentence, and no connection advice.
  const refused =
    error?.code === "template_too_large_to_show" ||
    error?.code === "notes_too_long";
  return (
    <section
      aria-labelledby="decision-error-heading"
      data-slot="decision-error"
      className="flex flex-col items-center gap-4 py-10 text-center"
    >
      <div role="alert" className="flex flex-col items-center gap-2">
        <h2 id="decision-error-heading" className="text-xl font-bold">
          The decision could not be loaded
        </h2>
        <p className="text-muted-foreground">
          {refused && error?.message
            ? error.message
            : "Check your connection, then try again."}
        </p>
      </div>
      {refused ? null : (
        <Button
          type="button"
          variant="outline"
          aria-disabled={retrying || undefined}
          onClick={() => {
            if (!retrying) onRetry();
          }}
        >
          {retrying ? "Trying again…" : "Try again"}
        </Button>
      )}
    </section>
  );
}

/**
 * The tab's own flag is off for this deployment, or there is no decision to ask for here (a recording
 * hearing of Phase 2a): a quiet sentence, not an error banner (`decision_tab_off`).
 * TODO(content): the wording is a stand-in.
 */
export function DecisionNotAvailable() {
  return (
    <Notice variant="neutral" data-slot="decision-not-available">
      The decision is not available for this hearing right now.
    </Notice>
  );
}

/** The refusal that is shown above a document that is still on the page (nothing is lost, AC-X15). */
export function DecisionRefreshFailed({
  onRetry,
  retrying,
}: {
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <Notice
      variant="red"
      title="The decision could not be refreshed."
      data-slot="decision-refresh-failed"
      actions={
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-disabled={retrying || undefined}
          onClick={() => {
            if (!retrying) onRetry();
          }}
        >
          {retrying ? "Trying again…" : "Try again"}
        </Button>
      }
    >
      What you see is the last version that was loaded.
    </Notice>
  );
}
