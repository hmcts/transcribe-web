"use client";

import { Check, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useAddAnswer } from "@/lib/decision/add-answer-context";
import {
  type ChecklistRow,
  checklistHeading,
  checklistRows,
  progressOf,
} from "@/lib/decision/checklist";
import type { DecisionDocument } from "@/lib/decision/types";
import { ROUTES } from "@/lib/routes";

// DIAAT-542 AC 4.1.1, DIAAT-541, AC-X6, AC-X7 (P:2882-2889): the card in the rail that says what is left.
// Every row has an icon and a sub line, so none is colour only. The "Add" and "Change" buttons go
// through `useAddAnswer()` (Details by default, the dialog of `decision-13b` later); "Dictate" is a link
// to that section of Notes.

type TodoRow = Extract<ChecklistRow, { kind: "todo" }>;

function TodoAction({ row, hearingId }: { row: TodoRow; hearingId: string }) {
  const { open } = useAddAnswer();
  // The name is "Add <label>", not "Add": the buttons are alike in a list (AC-X6).
  // The space is text outside the hidden span: a name built from inline parts keeps it that way.
  const name = (
    <>
      {" "}
      <span className="sr-only">{row.label}</span>
    </>
  );
  if (row.action === "dictate") {
    return (
      <Button asChild variant="outline" size="sm">
        <Link href={ROUTES.workspace(hearingId, "notes", row.tag)}>
          Dictate
          {name}
        </Link>
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      data-add-answer="row"
      data-tag={row.tag}
      onClick={() => open(row.tag)}
    >
      {row.action === "change" ? "Change" : "Add"}
      {name}
    </Button>
  );
}

export function ChecklistCard({
  document: doc,
  hearingId,
  footer,
}: {
  document: DecisionDocument;
  hearingId: string;
  /** What sits under the rows, inside the card (the status button of `decision-14`). */
  footer?: ReactNode;
}) {
  const progress = progressOf(doc);
  const rows = checklistRows(doc);
  // An issued decision is read only: what is listed is listed, nothing offers to change it.
  const readOnly = doc.state === "issued";
  return (
    <section
      aria-labelledby="decision-checklist-heading"
      data-slot="decision-checklist"
      className="rounded-lg border bg-card p-4"
    >
      <h2
        id="decision-checklist-heading"
        // Focus goes here when the Add dialog closes and no Add button is left (decision-13b).
        tabIndex={-1}
        className="mb-1 text-[15.5px] font-semibold"
      >
        {checklistHeading(doc)}
      </h2>
      {progress ? (
        <div className="my-2.5">
          <div
            role="progressbar"
            aria-label="Decision completeness"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
            aria-valuetext={progress.text}
            className="decision-progress"
            data-pending={progress.pending ? "true" : "false"}
          >
            <i style={{ width: `${progress.percent}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {progress.text}
          </p>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <ul className="decision-checklist">
          {rows.map((row) =>
            row.kind === "todo" ? (
              <li key={row.key} className="decision-ci" data-state="todo">
                <TriangleAlert aria-hidden="true" />
                <div className="min-w-0 grow">
                  <div className="font-[560]">{row.label}</div>
                  <div className="text-xs text-muted-foreground">{row.sub}</div>
                </div>
                {readOnly ? null : (
                  <TodoAction row={row} hearingId={hearingId} />
                )}
              </li>
            ) : (
              <li key={row.key} className="decision-ci" data-state="ok">
                <Check aria-hidden="true" />
                <div className="min-w-0 grow text-[13px]">{row.text}</div>
              </li>
            )
          )}
        </ul>
      ) : null}
      {footer}
    </section>
  );
}
