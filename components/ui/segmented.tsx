"use client";

import type * as React from "react";
import { FOCUS_RING } from "@/components/ui/focus";
import { cn } from "@/lib/utils";

/**
 * The segmented control (DIAAT-550a; P:148-151): a short row of toggle buttons where one is
 * pressed. It is a `role="group"` with a name, and buttons with `aria-pressed` (not a tab
 * list or a radio group: each is a Tab stop and Enter or Space presses it). The pressed one
 * is raised (surface, shadow, 1 px border); that border is also what shows it in forced
 * colours, with the global Highlight outline on `[aria-pressed="true"]` from bn-tokens.css.
 * An optional count follows the label and is part of the button's name ("Draft 3").
 */
export interface SegmentedOption<V extends string = string> {
  value: V;
  label: React.ReactNode;
  count?: number;
  disabled?: boolean;
}

export interface SegmentedProps<V extends string = string>
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange" | "children"> {
  /** The group's name. Give this or `aria-labelledby`. */
  "aria-label"?: string;
  options: readonly SegmentedOption<V>[];
  value: V;
  onValueChange: (value: V) => void;
}

function Segmented<V extends string = string>({
  options,
  value,
  onValueChange,
  className,
  ...props
}: SegmentedProps<V>) {
  return (
    <div
      role="group"
      data-slot="segmented"
      className={cn(
        "inline-flex rounded-[9px] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface-2,hsl(var(--muted)))] p-[3px]",
        className
      )}
      {...props}
    >
      {options.map((option) => {
        const pressed = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={pressed}
            disabled={option.disabled}
            onClick={() => onValueChange(option.value)}
            className={cn(
              "inline-flex min-h-6 items-center gap-1.5 rounded-[var(--bn-r-sm,calc(var(--radius)-2px))] border border-transparent bg-transparent px-3 py-[5px] text-[13px] font-[540] text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))] transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50",
              FOCUS_RING,
              "aria-pressed:border-[color:var(--bn-border,hsl(var(--border)))] aria-pressed:bg-[color:var(--bn-surface,hsl(var(--background)))] aria-pressed:text-[color:var(--bn-text,hsl(var(--foreground)))] aria-pressed:shadow-[var(--bn-shadow-1,0_1px_2px_rgb(0_0_0/.05))]"
            )}
          >
            {option.label}
            {option.count === undefined ? null : (
              <>
                {" "}
                <span
                  data-slot="segmented-count"
                  className="text-[11px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]"
                >
                  {option.count}
                </span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

export { Segmented };
