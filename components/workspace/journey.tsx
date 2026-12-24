"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { JourneyStep } from "@/lib/workspace/journey";

/**
 * The journey indicator (DIAAT-556, SD-20, prototype 2318-2329): the steps that apply, in order.
 * A done step shows a check mark and says "(done)" to a screen reader; a step not done shows its
 * number and says "(not done)", so state is never by colour alone (AC-X11). The first step not
 * done is `aria-current="step"`. Nothing when no step applies.
 */
export function Journey({ steps }: { steps: readonly JourneyStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ol
      aria-label="Progress"
      data-slot="journey"
      className="m-0 flex list-none flex-wrap items-center gap-y-2 p-0"
    >
      {steps.map((step, index) => (
        <li
          key={step.id}
          aria-current={step.current ? "step" : undefined}
          data-done={step.done ? "" : undefined}
          className={cn(
            "flex items-center gap-2 text-[13px] font-medium",
            step.current ? "text-foreground" : "text-muted-foreground"
          )}
        >
          {index > 0 ? (
            <span
              aria-hidden="true"
              className="mx-2 inline-block h-px w-7 bg-[color:var(--bn-border-strong,hsl(var(--border)))]"
            />
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              "grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] text-[11px]",
              step.done
                ? "border-[color:var(--bn-success,#166534)] bg-[color:var(--bn-success,#166534)] text-white"
                : step.current
                  ? "border-[color:var(--bn-accent,hsl(var(--primary)))] text-foreground"
                  : "border-[color:var(--bn-border-strong,hsl(var(--border)))]"
            )}
          >
            {step.done ? <Check className="size-3" /> : index + 1}
          </span>
          <span>
            {step.label}
            <span className="sr-only">
              {step.done ? " (done)" : " (not done)"}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}
