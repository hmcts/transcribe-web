/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/require-default-props */

"use client";

import * as React from "react";
import { focusField } from "@/hooks/use-field-errors";
import { cn } from "@/lib/utils";

/**
 * The error summary (DIAAT-550a, AC-X7; P:567-570, 2873): a box with a 3 px danger border,
 * `role="alert"` and `tabIndex={-1}`, the heading "There's a problem", an intro, then a
 * list of links, one per error. A link goes to its field (`href="#field-id"`) and
 * activating it focuses the field (a plain hash link does not always move focus in the App
 * Router, so the click is handled). The summary takes focus when it appears, and again
 * when `focusKey` changes (a second submit that still has errors).
 *
 * It renders nothing without errors. While it is on screen the page title starts
 * "Error: " (`useErrorTitle`, or shell-10's `usePageTitle`). Never disable the submit
 * button to stop a form being sent: validate on submit and show this.
 */
export interface ErrorSummaryItem {
  /** The id of the control (or fieldset) the link goes to. */
  id: string;
  message: React.ReactNode;
}

export interface ErrorSummaryProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  errors: readonly ErrorSummaryItem[];
  /** Default "There's a problem". */
  title?: React.ReactNode;
  /** Text between the heading and the links. */
  intro?: React.ReactNode;
  /** Heading level, so the summary fits the page's outline. Default 2. */
  headingLevel?: 2 | 3 | 4;
  /** Focus the summary again when this changes. */
  focusKey?: unknown;
}

const ErrorSummary = React.forwardRef<HTMLDivElement, ErrorSummaryProps>(
  (
    {
      errors,
      title = "There's a problem",
      intro,
      headingLevel = 2,
      focusKey,
      className,
      ...props
    },
    forwardedRef
  ) => {
    const inner = React.useRef<HTMLDivElement | null>(null);
    const setRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        inner.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef]
    );
    const shown = errors.length > 0;

    // Focus on appearing, and on every new attempt (`focusKey`).
    // biome-ignore lint/correctness/useExhaustiveDependencies: focusKey is the trigger
    React.useEffect(() => {
      if (shown) inner.current?.focus();
    }, [shown, focusKey]);

    if (!shown) return null;
    const Heading = `h${headingLevel}` as "h2" | "h3" | "h4";
    return (
      <div
        ref={setRef}
        role="alert"
        tabIndex={-1}
        data-slot="error-summary"
        className={cn(
          "mb-3.5 rounded-[var(--bn-r,0.5rem)] border-[3px] border-[color:var(--bn-danger,hsl(var(--destructive)))] bg-[color:var(--bn-surface,hsl(var(--background)))] px-4 py-3.5 text-foreground",
          className
        )}
        {...props}
      >
        <Heading className="mb-1.5 text-[15px] font-semibold">{title}</Heading>
        {intro ? <p className="mb-1.5 text-[13px]">{intro}</p> : null}
        <ul className="m-0 list-disc pl-[18px]">
          {errors.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                onClick={(event) => {
                  // Move focus ourselves: the hash alone does not always do it.
                  if (focusField(item.id)) event.preventDefault();
                }}
                className="font-semibold text-[color:var(--bn-danger,hsl(var(--destructive)))] underline underline-offset-2"
              >
                {item.message}
              </a>
            </li>
          ))}
        </ul>
      </div>
    );
  }
);
ErrorSummary.displayName = "ErrorSummary";

export { ErrorSummary };
