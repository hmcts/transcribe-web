import type { ReactNode } from "react";
import { ChecklistCard } from "@/components/workspace/decision/checklist-card";
import { DecisionErrorSummary } from "@/components/workspace/decision/error-summary";
import { HowMadeCard } from "@/components/workspace/decision/how-made-card";
import type { DecisionDocument } from "@/lib/decision/types";

/**
 * The right column of the Decision tab (320 px; under the document below 1100 px, and with Ask docked
 * between 1101 and 1520 px: the `data-ask-rail` mark is what `app/globals.css` reads). Each card is an
 * `h2` section. In order: the error summary (only after Mark as ready with gaps, `decision-14` decides
 * when), the checklist (`decision-13`), then what other units add as children; "How this document is made" (`decision-12`) is always the last card.
 */
export function DecisionRail({
  document: doc,
  templateName,
  hearingId,
  showErrorSummary = false,
  errorSummaryFocusKey,
  underChecklist,
  children,
}: {
  document?: DecisionDocument;
  /** The template's name; the document's own when not given. */
  templateName?: string;
  hearingId: string;
  /** The judge pressed Mark as ready while gaps remained. */
  showErrorSummary?: boolean;
  /** Focus the summary again when this changes. */
  errorSummaryFocusKey?: unknown;
  /** Inside the checklist card, under its rows: Mark as ready, Mark as issued, Make a new version (`decision-14`). */
  underChecklist?: ReactNode;
  children?: ReactNode;
}) {
  // An older version is read, not worked on (DIAAT-543): its gaps are not the decision's gaps, so the
  // checklist, the error summary and the other cards' actions are not offered.
  const viewing = doc?.view !== undefined;
  return (
    <div className="decision-rail" data-slot="decision-rail" data-ask-rail="">
      {doc && !viewing && showErrorSummary ? (
        <DecisionErrorSummary
          gaps={doc.gaps}
          hearingId={hearingId}
          focusKey={errorSummaryFocusKey}
        />
      ) : null}
      {doc && !viewing ? (
        <ChecklistCard
          document={doc}
          hearingId={hearingId}
          footer={underChecklist}
        />
      ) : null}
      {viewing ? null : children}
      <HowMadeCard
        templateName={templateName ?? doc?.template.name ?? ""}
        hearingId={hearingId}
      />
    </div>
  );
}
