import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * An empty state (DIAAT-550a, P:460-462): a 52 px rounded tile with an icon, a heading,
 * text and one action, centred. The icon is decoration (`aria-hidden`). `headingLevel`
 * sets the heading so the page outline stays right (h2 under the page's h1 by default; 1 when the empty state is the whole page).
 */
export interface EmptyStateProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** One action: a `Button` or a link styled as one. */
  action?: React.ReactNode;
  headingLevel?: 1 | 2 | 3 | 4;
}

const EmptyState = React.forwardRef<HTMLDivElement, EmptyStateProps>(
  (
    { icon, title, description, action, headingLevel = 2, className, ...props },
    ref
  ) => {
    const Heading = `h${headingLevel}` as "h1" | "h2" | "h3" | "h4";
    return (
      <div
        ref={ref}
        data-slot="empty-state"
        className={cn("px-6 py-14 text-center", className)}
        {...props}
      >
        {icon ? (
          <div
            aria-hidden="true"
            data-slot="empty-state-icon"
            className="mx-auto mb-3.5 grid size-[52px] place-items-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-6"
          >
            {icon}
          </div>
        ) : null}
        <Heading
          className={cn(
            "font-semibold",
            // A full-page empty state (Not found) is the page's h1: 22 px (P:3274).
            headingLevel === 1 ? "text-[22px] leading-tight" : "text-base"
          )}
        >
          {title}
        </Heading>
        {description ? (
          <p className="mx-auto mt-1.5 max-w-prose text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
        {action ? (
          <div className="mt-4 flex justify-center">{action}</div>
        ) : null}
      </div>
    );
  }
);
EmptyState.displayName = "EmptyState";

export { EmptyState };
