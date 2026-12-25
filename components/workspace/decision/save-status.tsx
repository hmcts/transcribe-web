import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { stateText } from "@/lib/decision/display";
import type { DecisionDocument } from "@/lib/decision/types";
import { type AutosaveView, failureMessage } from "@/lib/decision/use-autosave";

// DIAAT-539 AC 1.2.2, D24: the saved line in the toolbar and the alert that says a save failed.
//
// ONE `role="status"` for the whole tab says `draft, saved 10:42`. It changes only when a save lands
// (the document's own `saved_at`), so it is read once per save and never per keystroke (AC-X8). While
// a save has failed it says "Not saved" and the Try again button is beside it (outside the live
// region, so a button is not read out with the time). The alert below the toolbar is persistent: it
// never goes by itself (D24) and it says the text is still on the screen.

export type SaveView = Pick<AutosaveView, "failure"> & {
  retry: () => Promise<void>;
};

export function SaveStatus({
  document: doc,
  save,
}: {
  document: DecisionDocument;
  save?: SaveView;
}) {
  const failed = save?.failure != null;
  const text = failed
    ? "Not saved"
    : stateText(doc.state, doc.saved_at, doc.issued_at);
  return (
    <>
      <span role="status" data-slot="decision-save-status">
        {/* A new element for each save, so a second save in the same minute is read out again. */}
        <span key={failed ? "failed" : (doc.saved_at ?? "none")}>{text}</span>
      </span>
      {failed ? (
        <>
          {" "}
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-slot="decision-save-retry"
            onClick={() => void save?.retry()}
          >
            Try again
          </Button>
        </>
      ) : null}
    </>
  );
}

/** The persistent alert under the toolbar while a save has failed. Nothing is rendered otherwise. */
export function SaveFailureAlert({ save }: { save?: SaveView }) {
  if (!save?.failure) return null;
  return (
    <Notice
      variant="red"
      role="alert"
      className="w-full"
      data-slot="decision-save-failed"
    >
      {failureMessage(save.failure)}
    </Notice>
  );
}
