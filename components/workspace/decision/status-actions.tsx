"use client";

import { Check } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { NewVersionDialog } from "@/components/workspace/decision/new-version-dialog";
import {
  type ActionFailure,
  type DecisionAction,
  useDecisionState,
} from "@/components/workspace/decision/use-decision-state";
import {
  NOT_LINKED_NOTE,
  type RailActionKind,
  railContent,
} from "@/lib/decision/status-actions";

// DIAAT-542 (AC 4.2.1, 4.3.1 to 4.3.4, S-5.3, S-5.4), DA-13 (decision-14): what sits under the checklist in
// the rail. One full-width button whose words follow the state, and the line the page says about the
// last change (the toast's own copy, D24).
//
//  - draft: Mark as ready to issue. Never disabled: with things left it shows the error summary and
//    moves focus there (S-5.3), `primary` only when nothing is left;
//  - ready: "Download it for signing..." and a primary Mark as issued (no confirm: Make a new version
//    undoes it, DA-13);
//  - issued: a secondary Make a new version, which asks first.
// The same button element stays in place while the state changes, so focus is not lost when
// pressing it changes what it says. On `/hearing/current` nothing is stored, so there is only a line
// that says why (2.0.4 item 6).

const BUSY_LABEL: Record<DecisionAction, string> = {
  ready: "Marking as ready…",
  issued: "Marking as issued…",
  "new-version": "Making a new version…",
};

const BUSY_FOR: Record<RailActionKind, DecisionAction> = {
  "mark-ready": "ready",
  "mark-issued": "issued",
  "new-version": "new-version",
};

/** The persistent alert of a failed action, with the error reference when there is one. */
export function ActionFailureAlert({ failure }: { failure: ActionFailure }) {
  return (
    <Notice variant="red" data-slot="decision-action-failed" className="mt-3">
      {failure.text}
      {failure.requestId ? (
        <>
          {" "}
          <span className="whitespace-nowrap">
            Reference {failure.requestId}
          </span>
        </>
      ) : null}
    </Notice>
  );
}

/** The `/hearing/current` line: no stored decision, so no Mark as ready, Mark as issued or new version. */
export function NotLinkedNote() {
  return (
    <p
      data-slot="decision-not-linked"
      className="mt-3 text-sm text-muted-foreground"
    >
      {NOT_LINKED_NOTE}
    </p>
  );
}

export function StatusActions() {
  const state = useDecisionState();
  const [dialogOpen, setDialogOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Where focus goes when the dialog has closed: the saved line after a new version, else the button.
  const focusAfterClose = useRef<"saved" | "button">("button");
  const doc = state?.document;
  if (!state || !doc) return null;

  const { paragraph, action } = railContent(doc);
  const busyHere = state.busy === BUSY_FOR[action.kind];

  const press = () => {
    if (state.busy) return;
    if (action.kind === "mark-ready") void state.markReady();
    else if (action.kind === "mark-issued") void state.markIssued();
    else {
      focusAfterClose.current = "button";
      // A failure left by an earlier action is not this dialog's (it shows only its own).
      state.clearFailure();
      setDialogOpen(true);
    }
  };

  return (
    <div data-slot="decision-status-actions">
      {/* Always on the page, and never display:none while empty, so a change in it is announced (D24).
          The top margin only comes with text, so an empty line takes no room. */}
      <p
        role="status"
        aria-live="polite"
        data-slot="decision-status-text"
        className={`text-sm text-muted-foreground ${state.statusText ? "mt-3" : ""}`}
      >
        {state.statusText}
      </p>
      {paragraph ? (
        <p className="mt-3 text-sm text-muted-foreground">{paragraph}</p>
      ) : null}
      <Button
        ref={buttonRef}
        type="button"
        variant={action.primary ? "default" : "outline"}
        className="mt-3.5 w-full"
        aria-disabled={state.busy ? true : undefined}
        onClick={press}
      >
        {busyHere ? (
          BUSY_LABEL[BUSY_FOR[action.kind]]
        ) : (
          <>
            {action.kind === "mark-issued" ? (
              <Check aria-hidden="true" />
            ) : null}
            {action.label}
          </>
        )}
      </Button>
      {state.failure && !dialogOpen ? (
        <ActionFailureAlert failure={state.failure} />
      ) : null}
      <NewVersionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        busy={state.busy === "new-version"}
        failure={dialogOpen ? state.failure : null}
        onConfirm={async () => {
          const made = await state.makeNewVersion();
          if (made) focusAfterClose.current = "saved";
          return made;
        }}
        onCloseAutoFocus={(event) => {
          // The button that opened the dialog is gone once a new version is made: the saved line it
          // reports is where the judge goes on.
          event.preventDefault();
          if (focusAfterClose.current === "saved") state.focusSavedLine();
          else buttonRef.current?.focus();
        }}
      />
    </div>
  );
}
