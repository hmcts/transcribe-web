import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A keyboard shortcut hint (DIAAT-550a, P:126). Where the control carries
 * `aria-keyshortcuts`, pass `aria-hidden` so the hint is not read twice.
 */
const Kbd = React.forwardRef<HTMLElement, React.HTMLAttributes<HTMLElement>>(
  ({ className, ...props }, ref) => (
    <kbd
      ref={ref}
      data-slot="kbd"
      className={cn(
        "inline-block rounded-[5px] border border-b-2 border-[color:var(--bn-border-strong,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] px-[5px] py-px font-[family-name:var(--bn-mono,ui-monospace)] text-[11px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]",
        className
      )}
      {...props}
    />
  )
);
Kbd.displayName = "Kbd";

export { Kbd };
