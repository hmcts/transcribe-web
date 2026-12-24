import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A progress bar (DIAAT-550a, P:289-290). Built from divs: `@radix-ui/react-progress` is
 * not installed. It needs a name (`aria-label` or `aria-labelledby`, AC-X6), which the
 * type enforces. `value` is clamped to 0 to 100. With no `value` it is indeterminate: no
 * `aria-valuenow`, a static partial bar (nothing pulses or slides, AC-X12, so reduced
 * motion needs no special case).
 */
type ProgressName =
  | { "aria-label": string; "aria-labelledby"?: string }
  | { "aria-label"?: string; "aria-labelledby": string };

export type ProgressProps = Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "aria-label" | "aria-labelledby"
> &
  ProgressName & {
    /** 0 to 100. Leave out for an indeterminate bar. */
    value?: number;
  };

export function clampProgress(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ value, className, ...props }, ref) => {
    const determinate = typeof value === "number";
    const clamped = determinate ? clampProgress(value) : undefined;
    return (
      <div
        ref={ref}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        data-slot="progress"
        data-state={determinate ? "determinate" : "indeterminate"}
        className={cn(
          // The height goes through a custom property: 8 px as before the redesign, 6 px under
          // `.bn`. A caller's own `h-*` replaces the class that reads it.
          "h-[var(--progress-h)] [--progress-h:0.5rem] [.bn_&]:[--progress-h:0.375rem]",
          "w-full overflow-hidden rounded-full border border-transparent bg-[color:var(--bn-surface-3,hsl(var(--secondary)))]",
          // Forced colours drops the backgrounds: the track gets an edge and the fill a system colour.
          "forced-colors:border-[CanvasText]",
          className
        )}
        {...props}
      >
        <div
          data-slot="progress-bar"
          className="h-full rounded-full bg-[color:var(--bn-accent,hsl(var(--primary)))] transition-[width] duration-[400ms] motion-reduce:transition-none forced-colors:bg-[Highlight]"
          style={{ width: determinate ? `${clamped}%` : "40%" }}
        />
      </div>
    );
  }
);
Progress.displayName = "Progress";

export { Progress };
