import type React from "react";
import { cn } from "@/lib/utils";

/**
 * The frame every full-screen state shares (DIAAT-565a, P:4763-4785): a centred card with
 * one `h1`, a line of text and the actions under it. Not exported from `index.ts`: a state
 * is one of the named components there.
 *
 * `alert` puts the heading and text in a `role="alert"` region (the kit's rule: red states
 * are alerts, P:4776-4780), so a screen reader says them when the state appears. The actions
 * stay outside it, so they are not read twice. A state with no live role is a plain block.
 */
export function StatePanel({
  title,
  children,
  actions,
  alert = false,
  className,
}: {
  title: React.ReactNode;
  /** The text under the heading: paragraphs. */
  children?: React.ReactNode;
  /** The one primary action, then any secondary ones. */
  actions?: React.ReactNode;
  alert?: boolean;
  className?: string;
}) {
  return (
    <div
      data-slot="state-panel"
      className={cn(
        "mx-auto flex min-h-[50vh] w-full max-w-xl flex-col justify-center gap-4 py-10",
        className
      )}
    >
      <div role={alert ? "alert" : undefined} className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
        {children}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}

/** A line of a state's text. */
export function StateText({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground">{children}</p>;
}
