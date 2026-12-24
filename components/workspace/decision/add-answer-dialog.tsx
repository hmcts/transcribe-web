"use client";

import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { TemplateFieldInput } from "@/components/audio/dictation/template-field-input";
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
import { ErrorSummary } from "@/components/ui/error-summary";
import { Notice } from "@/components/ui/notice";
import {
  AnswerNotStoredError,
  type DecisionAnswers,
  useDecisionAnswers,
} from "@/components/workspace/dictation/dictation-context";
import { announce } from "@/lib/announce";
import {
  AddAnswerProvider,
  useAddAnswer,
} from "@/lib/decision/add-answer-context";
import {
  type AddSnapshot,
  restoreAddFocus,
  snapshotAddButtons,
} from "@/lib/decision/add-focus";
import type { DecisionDocument } from "@/lib/decision/types";
import { LiveDraftError, liveDraftFailureKind } from "@/lib/live-draft-errors";
import {
  missingValues,
  ownValue,
  type TemplateFormField,
  type TemplateValue,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { problemText } from "@/lib/workspace/details";

// DIAAT-541 (AC 3.2.3 "Saving updates both the decision and Details"), AC-X6, AC-X7, AC-X15, D24
// (P:2923-2932; `fixsave` there only closes the dialog and toasts: this one saves).
//
// The Add dialog of the Decision tab: one question, asked with the same control as Details
// (`template-field-input.tsx`, the workspace variant, one column), so what a judge sees and what is
// checked is the same in both places. Save writes the answer through the dictation workspace's
// `setAnswer`, which is Details' own change of answers followed by the draft's write (the live draft on
// `/hearing/current`, the hearing's own store on a hearing): there is no second save path. Then the
// document is read again, so the chip, the checklist and the printed text change, and the count is said.
//
//  - A value that does not fit (required and empty, a date that is not one) shows the error summary and
//    the message beside the field; nothing is saved. Save is never disabled for that (AC-X7). While a
//    save is out it is `aria-disabled`, as the other dialogs of this tab do, so it is not sent twice.
//  - A save that fails keeps the dialog open with the value in it and a message that stays until the
//    judge acts (AC-X15, D24); the draft's autosave keeps trying meanwhile.
//  - Focus: see `lib/decision/add-focus.ts`.

const DIALOG_SUB = "This goes into the decision and the hearing details.";
const ADDED_TOAST = "Added to the decision and the hearing details";
const SAVED_NOT_UPDATED = "Answer saved. The checklist could not be updated.";
const FIELD_ID = "add-answer-field";

/** What is said, politely, once an answer is added: how much is left. */
export function leftMessage(left: number): string {
  if (left <= 0) return "Nothing left to finish";
  return `${left} ${left === 1 ? "thing" : "things"} left`;
}

/** The words of a failed save (AC-X15): what happened and what the judge can do. */
export function saveFailureText(error: unknown): string {
  if (error instanceof AnswerNotStoredError) {
    switch (error.reason) {
      case "restore_pending":
        return "The answer is not saved yet. Restore or discard your earlier draft first, then choose Save.";
      case "checking":
        return "The answer is not saved yet, because your earlier draft is still being looked for. Wait a moment, then choose Save.";
      default:
        return "The answer could not be saved, because this hearing has been submitted. It is still here.";
    }
  }
  if (error instanceof LiveDraftError && error.status === 413) {
    return "The answer could not be saved because it is too long. Shorten it and choose Save to try again.";
  }
  switch (liveDraftFailureKind(error)) {
    case "auth":
      return "You have been signed out, so the answer could not be saved. It is still here. Sign in again in a new tab, then choose Save to try again.";
    case "server":
      return "The answer could not be saved. It is still here. Choose Save to try again.";
    default:
      return "The connection was lost, so the answer could not be saved. It is still here. Check your connection, then choose Save to try again.";
  }
}

/** The problem with a value, in the words Details uses for it, or null when it fits. */
export function answerProblem(
  field: TemplateFormField,
  value: TemplateValue | undefined
): string | null {
  const problems = missingValues(
    { id: "", name: "", service: null, fields: [field] },
    { [field.tag]: value }
  );
  const message = ownValue(problems, field.tag);
  return message === undefined ? null : problemText(field, message);
}

interface Target {
  field: TemplateFormField;
  /** The answer the dialog starts with (as Details shows it). */
  initial: TemplateValue | undefined;
  snapshot: AddSnapshot;
}

function AddAnswerDialog({
  target,
  answers,
  onClose,
  onSaved,
}: {
  target: Target;
  answers: DecisionAnswers;
  /** Cancel, Escape, a click outside, and after a save. */
  onClose: () => void;
  /** The answer is stored: read the document again; resolves when that is done. */
  onSaved: () => Promise<void>;
}) {
  const { field } = target;
  const [value, setValue] = useState<TemplateValue | undefined>(target.initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const save = async () => {
    if (busyRef.current) return;
    const found = answerProblem(field, value);
    if (found) {
      // Nothing is saved; the summary takes focus (again, on a second try).
      setProblem(found);
      setFailure(null);
      setAttempt((n) => n + 1);
      return;
    }
    setProblem(null);
    setFailure(null);
    busyRef.current = true;
    setBusy(true);
    try {
      await answers.setAnswer(field.tag, value);
    } catch (error) {
      setFailure(saveFailureText(error));
      busyRef.current = false;
      setBusy(false);
      return;
    }
    try {
      await onSaved();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    onClose();
  };

  return (
    <Dialog
      open
      // Not while a save is out: Escape must not hide a write still in flight.
      onOpenChange={(open) => {
        if (!open && !busyRef.current) onClose();
      }}
    >
      <DialogContent
        data-slot="add-answer-dialog"
        // Focus goes where `add-focus.ts` says, in every way the dialog closes: the host does it.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{field.label}</DialogTitle>
          <DialogDescription>{DIALOG_SUB}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          // The footer is the form's, outside the body that scrolls: Cancel and Save stay in view
          // however tall the question is (a long list, 400% zoom, 320 px).
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <DialogBody className="space-y-4">
            {problem ? (
              <ErrorSummary
                headingLevel={3}
                focusKey={attempt}
                errors={[{ id: FIELD_ID, message: problem }]}
              />
            ) : null}
            {failure ? (
              <Notice variant="red" data-slot="add-answer-failed">
                {failure}
              </Notice>
            ) : null}
            <TemplateFieldInput
              field={field}
              value={value}
              error={problem ?? undefined}
              onChange={(next) => {
                setValue(next);
                setProblem(null);
              }}
              nameHref={
                field.prefill === "judge_name"
                  ? answers.yourDetailsHref
                  : undefined
              }
              workspaceId={FIELD_ID}
            />
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!busyRef.current) onClose();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" aria-disabled={busy || undefined}>
              {busy ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
          {/* Said politely while the write is out: Save, Cancel and Escape do nothing meanwhile. */}
          <p role="status" className="sr-only">
            {busy ? "Saving..." : ""}
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Gives the Decision tab's Add buttons (`useAddAnswer().open(tag)`) the dialog. Without the
 * dictation's answers (a hearing with no dictation workspace around it) or for a tag the form does
 * not ask, `open` does what it did before: it opens the question in Details.
 */
export function AddAnswerHost({
  latest,
  refresh,
  children,
}: {
  /** The document the page holds right now (after the read that follows a save). */
  latest: () => DecisionDocument | null;
  /** Read the document again; resolves when the read has finished, true when it answered. */
  refresh: () => Promise<boolean>;
  children: ReactNode;
}) {
  const answers = useDecisionAnswers();
  const details = useAddAnswer();
  const [target, setTarget] = useState<Target | null>(null);
  const answersRef = useRef(answers);
  answersRef.current = answers;

  const open = useCallback(
    (tag: string) => {
      const held = answersRef.current;
      const field = held?.template?.fields.find((f) => f.tag === tag);
      if (!held || !field) {
        details.open(tag);
        return;
      }
      const snapshot = snapshotAddButtons(
        document,
        document.activeElement,
        tag
      );
      setTarget({ field, initial: ownValue(held.values, tag), snapshot });
    },
    [details]
  );
  const api = useMemo(() => ({ open }), [open]);

  const close = () => {
    const snapshot = target?.snapshot;
    setTarget(null);
    if (!snapshot) return;
    // After the dialog has left the page, and the document has been drawn again.
    requestAnimationFrame(() => {
      restoreAddFocus(document, snapshot);
    });
  };

  return (
    <>
      <AddAnswerProvider value={api}>{children}</AddAnswerProvider>
      {target && answers ? (
        <AddAnswerDialog
          key={target.field.tag}
          target={target}
          answers={answers}
          onClose={close}
          onSaved={async () => {
            // The answer is stored either way; the count is only said when the read that follows it
            // has answered, or it would be the count from before this answer.
            if (await refresh()) {
              announce(leftMessage(latest()?.gaps.length ?? 0));
            } else {
              announce(SAVED_NOT_UPDATED);
            }
            toast.success(ADDED_TOAST);
          }}
        />
      ) : null}
    </>
  );
}
