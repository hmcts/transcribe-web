"use client";

import { CheckIcon, InfoIcon, MicIcon, PlusIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  dictationSummary,
  NEW_QUESTIONS_SHOWN,
  type TemplateChangePlan,
} from "@/lib/workspace/template-change";

/** The id of the template chooser: where focus goes back to when the dialog closes. */
const CHOOSER_ID = "template-choice";

/**
 * What changing the template does, before it does it (DIAAT-559, S-4.3; prototype `tplpick`):
 * Carried over, Not used by the new template, New questions to answer, and Your dictation. Nothing
 * is deleted: what the new template does not ask is kept in case the judge switches back (SD-15).
 * The chooser keeps its value until "Use" is chosen; "Keep" and Escape change nothing.
 *
 * A Radix alert dialog: focus is trapped, Escape cancels, focus starts on "Keep" (so Enter does
 * not change anything by accident) and goes back to the chooser when it closes.
 */
export function TemplateChangeDialog({
  plan,
  fromName,
  toName,
  onConfirm,
  onCancel,
}: {
  /** The change on offer, or null while none is. */
  plan: TemplateChangePlan | null;
  /** The template in use, or "no template". */
  fromName: string;
  toName: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <AlertDialog
      open={plan !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent
        wide
        onCloseAutoFocus={(event) => {
          // Back to the chooser, not to wherever the closing menu left focus.
          const chooser = document.getElementById(CHOOSER_ID);
          if (chooser) {
            event.preventDefault();
            chooser.focus();
          }
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{`Use “${toName}” instead?`}</AlertDialogTitle>
          <AlertDialogDescription>
            Nothing is deleted. Answers that don&rsquo;t fit the new template
            are kept in case you switch back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {plan && (
          <AlertDialogBody>
            <div className="grid gap-5 sm:grid-cols-2">
              <Block
                icon={<CheckIcon className="h-4 w-4" aria-hidden />}
                title={`Carried over (${plan.carried.length})`}
              >
                <Questions
                  items={plan.carried.map((q) => ({
                    key: q.tag,
                    text: q.label,
                  }))}
                />
              </Block>
              <Block
                icon={<InfoIcon className="h-4 w-4" aria-hidden />}
                title={`Not used by the new template (${plan.notUsed.length})`}
              >
                <Questions
                  items={plan.notUsed.map((q) => ({
                    key: q.tag,
                    text: q.label,
                  }))}
                />
              </Block>
              <Block
                icon={<PlusIcon className="h-4 w-4" aria-hidden />}
                title={`New questions to answer (${plan.newQuestions.length})`}
              >
                <Questions
                  items={plan.newQuestions
                    .slice(0, NEW_QUESTIONS_SHOWN)
                    .map((q) => ({
                      key: q.tag,
                      text: q.required ? q.label : `${q.label} (optional)`,
                    }))}
                  more={Math.max(
                    0,
                    plan.newQuestions.length - NEW_QUESTIONS_SHOWN
                  )}
                />
              </Block>
              <Block
                icon={<MicIcon className="h-4 w-4" aria-hidden />}
                title="Your dictation"
              >
                <p className="text-sm text-muted-foreground">
                  {dictationSummary(plan)}
                </p>
              </Block>
            </div>
          </AlertDialogBody>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{`Keep “${fromName}”`}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {`Use “${toName}”`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Block({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function Questions({
  items,
  more = 0,
}: {
  items: { key: string; text: string }[];
  /** Questions beyond the ones listed. */
  more?: number;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground">None</p>;
  }
  return (
    <ul className="m-0 list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
      {items.map((item) => (
        <li key={item.key}>{item.text}</li>
      ))}
      {more > 0 && <li className="list-none">{`and ${more} more`}</li>}
    </ul>
  );
}
