"use client";

import { focusField } from "@/hooks/use-field-errors";
import { answersHeading, type DetailsProblem } from "@/lib/workspace/details";

/**
 * The right rail of Details (prototype 2972-2976): how many questions are left, a link to each,
 * and what is saved. Missing answers never stop a judge dictating (S-4.1), so nothing here is a
 * gate: the text says so. The statements are the live ones (D39): the prototype's "Your changes
 * appear in the decision straight away" and "Where your answers go" wait for the Decision tab.
 */
export function AnswersRail({
  questions,
  forHearing = false,
}: {
  /** The questions still to answer, in the template's order (none with no template). */
  questions: readonly DetailsProblem[] | null;
  /** The answers are kept in a hearing's own store, which has no 24-hour rule (BD-workspace-26-2, D38). */
  forHearing?: boolean;
}) {
  return (
    <aside
      aria-label="About your answers"
      data-ask-rail=""
      className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start"
    >
      {questions !== null && (
        <section
          aria-labelledby="details-answers-heading"
          className="rounded-lg border bg-card p-4"
        >
          {/* Polite: heard when the last question is answered, or one is un-answered. */}
          <h2
            id="details-answers-heading"
            aria-live="polite"
            aria-atomic="true"
            className="mb-1.5 text-[15.5px] font-semibold"
          >
            {answersHeading(questions.length)}
          </h2>
          {questions.length > 0 && (
            <ul className="mb-2 flex list-none flex-col gap-1 p-0 text-sm">
              {questions.map((question) => (
                <li key={question.tag}>
                  <a
                    href={`#${question.id}`}
                    onClick={(event) => {
                      // Move focus ourselves: the hash alone does not always do it.
                      if (focusField(question.id)) event.preventDefault();
                    }}
                    className="inline-flex min-h-6 items-center underline underline-offset-2"
                  >
                    {question.label}
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted-foreground">
            Required questions are the ones the template needs. Optional ones
            say &ldquo;(optional)&rdquo;. You can start dictating before you
            finish.
          </p>
        </section>
      )}
      <section
        aria-labelledby="details-saved-heading"
        className="rounded-lg border bg-card p-4"
      >
        <h2
          id="details-saved-heading"
          className="mb-1.5 text-[15.5px] font-semibold"
        >
          Saved automatically
        </h2>
        {forHearing ? (
          // PROPOSED COPY (not product-approved): no period is named before D38.
          <p className="text-sm text-muted-foreground">
            Your answers are saved automatically with this hearing.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            Your answers are saved with your draft and can be restored within 24
            hours if you leave this page.
          </p>
        )}
      </section>
    </aside>
  );
}
