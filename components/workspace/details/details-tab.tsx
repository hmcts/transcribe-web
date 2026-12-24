"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TemplateForm } from "@/components/audio/dictation/template-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { AnswersRail } from "@/components/workspace/details/answers-rail";
import { DetailsErrorSummary } from "@/components/workspace/details/error-summary";
import { TemplateChangeDialog } from "@/components/workspace/details/template-change-dialog";
import type { Dictation } from "@/components/workspace/dictation/use-dictation";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { focusField } from "@/hooks/use-field-errors";
import { ROUTES } from "@/lib/routes";
import {
  detailsFieldIdOf,
  detailsProblems,
  NO_TEMPLATE_ID,
  questionsToAnswer,
} from "@/lib/workspace/details";
import { tagFromFieldHash } from "@/lib/workspace/field-id";
import type { TemplateChangePlan } from "@/lib/workspace/template-change";

const HEADING_ID = "details-form-heading";

/**
 * The Details tab of the live dictation (DIAAT-559, S-4.1): the template chooser and the
 * questions of today's template, the error summary after a Submit that stopped on a missing
 * answer, and the answers rail. It draws the state of the one dictation above the tabs
 * (SD-22), so answers, the draft and its autosave are the live ones: nothing new is saved. It
 * stays mounted while another tab is on show, so a move to Notes loses nothing.
 */
export function DetailsTab({
  dictation,
  active,
}: {
  dictation: Dictation;
  /** Details is the tab on show. */
  active: boolean;
}) {
  const { details } = dictation;
  const hearingId = useWorkspace()?.hearingId ?? "current";
  const { template, noTemplate, notice, startedPending } = details;
  // A change of template on offer, until the judge chooses it or keeps the one in use (S-4.3).
  // The chooser keeps its value meanwhile.
  const [change, setChange] = useState<{
    id: string;
    name: string;
    plan: TemplateChangePlan;
  } | null>(null);
  const requestTemplateChange = (id: string) => {
    // None, and back from none to the template the draft holds, change nothing the judge
    // entered (BD-workspace-16-2): no dialog.
    const plan =
      id === NO_TEMPLATE_ID || (noTemplate && id === template?.id)
        ? null
        : details.planChange(id);
    const to = details.templates.find((t) => t.id === id);
    if (!plan || !to) {
      details.onTemplateChange(id);
      return;
    }
    setChange({ id, name: to.name, plan });
  };

  // The Decision tab links here with `#f-<tag>` (DIAAT-541): when Details comes on show, focus goes to
  // that question. Once per arrival, so a change of template later does not take focus again.
  const arrivedAt = useRef<string | null>(null);
  useEffect(() => {
    if (!active) {
      arrivedAt.current = null;
      return;
    }
    if (!template) return;
    const hash = window.location.hash;
    const tag = tagFromFieldHash(hash);
    const id = tag === null ? null : detailsFieldIdOf(template, tag);
    if (!id || arrivedAt.current === hash) return;
    // The address can be written a moment after the tab shows: try once more on the next frame.
    if (focusField(id)) {
      arrivedAt.current = hash;
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (focusField(id)) arrivedAt.current = hash;
    });
    return () => cancelAnimationFrame(frame);
  }, [active, template]);

  const problems = template ? detailsProblems(template, details.errors) : [];
  const toAnswer =
    template && !noTemplate
      ? questionsToAnswer(
          template,
          details.values,
          details.judgeName,
          details.caseReference
        )
      : null;
  const heading = (
    <h2 id={HEADING_ID} className="text-lg font-semibold">
      Hearing details
    </h2>
  );

  return (
    <section
      aria-labelledby={HEADING_ID}
      data-slot="workspace-details"
      hidden={!active}
      className="flex flex-col gap-4"
    >
      {notice && (
        // A message about the draft's template stays until it is dealt with (D24); the live
        // words are the toasts' (DIAAT-339, 414).
        <Notice
          variant={notice.kind === "error" ? "amber" : "blue"}
          actions={
            notice.retry ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={notice.retry}
              >
                Try again
              </Button>
            ) : undefined
          }
        >
          {notice.text}
        </Notice>
      )}
      {startedPending ? (
        <>
          {heading}
          <p role="status" className="text-sm text-muted-foreground">
            {startedPending === "loading"
              ? "Loading the template this draft was started with"
              : "The template this draft was started with could not be loaded."}
          </p>
        </>
      ) : template ? (
        <>
          <DetailsErrorSummary
            problems={problems}
            active={active}
            attempt={details.submitAttempt}
          />
          <div
            data-ask-grid=""
            className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
          >
            <div className="rounded-lg border bg-card p-5">
              <TemplateForm
                variant="workspace"
                templates={details.templates}
                templateId={details.selectedId}
                onTemplateChange={requestTemplateChange}
                keptAnswerCount={details.keptAnswerCount}
                values={details.values}
                onValuesChange={details.onValuesChange}
                errors={details.errors}
                onClear={details.onClear}
                judgeName={details.judgeName}
                yourDetailsHref={details.yourDetailsHref}
                caseReference={details.caseReference}
              />
              {!noTemplate && (template.sections?.length ?? 0) > 0 && (
                <section
                  aria-labelledby="details-filled-heading"
                  className="mt-6 border-t pt-4"
                >
                  <h3
                    id="details-filled-heading"
                    className="mb-2 text-base font-semibold"
                  >
                    Filled in for you
                  </h3>
                  <ul className="list-none space-y-1 p-0 text-sm text-muted-foreground">
                    {template.sections?.map((section) => (
                      <li key={section.tag}>
                        <b className="font-semibold text-foreground">
                          {section.label}
                        </b>
                        {": you dictate this in "}
                        <Link
                          href={ROUTES.workspace(
                            hearingId,
                            "notes",
                            section.tag
                          )}
                          className="underline underline-offset-2"
                        >
                          Notes
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
            <AnswersRail
              questions={toAnswer}
              forHearing={dictation.storeKind === "hearing"}
            />
          </div>
          <TemplateChangeDialog
            plan={change?.plan ?? null}
            fromName={noTemplate ? "no template" : template.name}
            toName={change?.name ?? ""}
            onCancel={() => setChange(null)}
            onConfirm={() => {
              if (change) details.onTemplateChange(change.id);
              setChange(null);
            }}
          />
        </>
      ) : (
        <>
          {heading}
          <p className="text-sm text-muted-foreground">
            There are no hearing details to fill in for this dictation.
          </p>
        </>
      )}
    </section>
  );
}
