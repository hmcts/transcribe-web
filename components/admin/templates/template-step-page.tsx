"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { useTemplateTitle } from "@/hooks/use-template-title";
import type { TemplateStep } from "@/lib/template-routes";

const STEP_TITLES: Record<TemplateStep, string> = {
  fields: "Fields",
  preview: "Preview",
  publish: "Publish",
};

/**
 * How a step that owns its own errors (Preview: a failed preview, an error summary) puts "Error: "
 * in front of the tab title. The title is kept by this page's `useTemplateTitle`, which puts back
 * any other writer's change, so the step reports its state here instead of writing the title.
 */
const StepErrorContext = createContext<(error: boolean) => void>(
  () => undefined
);

export function useStepError(error: boolean): void {
  const report = useContext(StepErrorContext);
  useEffect(() => {
    report(error);
    return () => report(false);
  }, [report, error]);
}

/**
 * The body of one step of a template (DIAAT-563). The frame (`TemplateFrame`, in the layout)
 * draws the `h1`, the steps and the guards, so a step page sets its tab title (AC-X9:
 * `{name} – Fields`, and the root layout adds ` – BenchNotes`) and draws what is its own: the
 * Fields step is unit 16, Preview unit 20, Publish unit 21. Until they land a step has
 * nothing of its own to draw.
 */
export function TemplateStepPage({
  step,
  children,
}: {
  step: TemplateStep;
  children?: React.ReactNode;
}) {
  const { current, refused } = useTemplates();
  const [stepError, setStepError] = useState(false);
  // After a refused save the Fields step shows the problems summary and takes focus to it: the
  // title says so first, so a screen reader announces the page as one with an error (AC-X7).
  useTemplateTitle(
    `${current?.name ?? "Template"} – ${STEP_TITLES[step]}`,
    stepError || (step === "fields" && refused !== null && refused.length > 0)
  );
  return (
    <StepErrorContext.Provider value={setStepError}>
      <div data-step={step}>{children}</div>
    </StepErrorContext.Provider>
  );
}
