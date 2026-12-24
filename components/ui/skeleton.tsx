import type React from "react";
import { cn } from "@/lib/utils";

/**
 * A loading placeholder (DIAAT-550a, P:709). Decoration, so `aria-hidden`: the loading
 * state's own `role="status"` text is what is announced. It pulses only when the person
 * has not asked for reduced motion. Under `.bn` it is a 14 px line, radius 6, on
 * `--bn-surface-3`; the values are custom properties so a caller's `h-12`, `rounded-full`
 * or `bg-*` still replaces them, and with the flag off it looks as it always has.
 */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn(
        "h-[var(--skel-h)] rounded-[var(--skel-r)] bg-[color:var(--skel-bg)] [--skel-bg:hsl(var(--muted))] [--skel-h:auto] [--skel-r:calc(var(--radius)-2px)] motion-safe:animate-pulse [.bn_&]:[--skel-bg:var(--bn-surface-3)] [.bn_&]:[--skel-h:14px] [.bn_&]:[--skel-r:6px]",
        className
      )}
      {...props}
    />
  );
}

export { Skeleton };
