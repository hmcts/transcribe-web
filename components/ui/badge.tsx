import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { SOFT_TONE_CLASS } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

/**
 * Tags and badges (DIAAT-550a, P:159-171, 198).
 *
 * The first four variants are the shadcn ones and keep working. `neutral`, `blue`,
 * `green`, `amber` and `red` are the redesign's soft tags: tinted background, strong
 * text, the pairs checked in tests/a11y/contrast.test.ts. `count` is the small navigation
 * badge (18 px high, 11 px text). Every badge keeps a 1 px border so it stays visible in
 * forced colours (AC-X11): see the `data-slot="badge"` rule in app/bn-tokens.css.
 */
const badgeVariants = cva(
  [
    "inline-flex items-center rounded-full border py-0.5 text-xs whitespace-nowrap transition-colors",
    // Padding, weight and gap go through custom properties, so a caller's own `px-1.5`,
    // `font-medium` or `gap-1` replaces the class that reads them (BD-shell-6-1). The gap is
    // 0 with the flag off (the badge has always had none); `dot` sets it back on, below.
    "px-[var(--badge-px)] font-[weight:var(--badge-fw)] gap-[var(--badge-gap)]",
    "[--badge-px:0.625rem] [--badge-fw:600] [--badge-gap:0px]",
    "[.bn_&]:[--badge-px:0.5rem] [.bn_&]:[--badge-fw:560] [.bn_&]:[--badge-gap:5px]",
  ],
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground hover:bg-primary/80",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80",
        outline:
          "border-[color:var(--bn-border-strong,hsl(var(--border)))] bg-transparent text-foreground",
        neutral: `border-transparent ${SOFT_TONE_CLASS.neutral}`,
        blue: `border-transparent ${SOFT_TONE_CLASS.blue}`,
        green: `border-transparent ${SOFT_TONE_CLASS.green}`,
        amber: `border-transparent ${SOFT_TONE_CLASS.amber}`,
        red: `border-transparent ${SOFT_TONE_CLASS.red}`,
        // The navigation count: a neutral tag, smaller (P:198).
        count: `h-[18px] border-transparent px-1.5 py-0 text-[11px] leading-none ${SOFT_TONE_CLASS.neutral}`,
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLElement>,
    VariantProps<typeof badgeVariants> {
  /** A 6 px dot in the text colour, before the label. Decoration only (`aria-hidden`). */
  dot?: boolean;
  /** `span` where the badge sits inside a paragraph or a heading. */
  as?: "div" | "span";
}

const Badge = React.forwardRef<HTMLElement, BadgeProps>(
  (
    { className, variant, dot = false, as = "div", children, ...props },
    ref
  ) => {
    const Comp = as as React.ElementType;
    return (
      <Comp
        ref={ref}
        data-slot="badge"
        data-bn-badge=""
        className={cn(
          badgeVariants({ variant }),
          dot && "[--badge-gap:5px]",
          className
        )}
        {...props}
      >
        {dot ? (
          <span
            aria-hidden="true"
            data-slot="badge-dot"
            className="size-1.5 shrink-0 rounded-full bg-current"
          />
        ) : null}
        {children}
      </Comp>
    );
  }
);
Badge.displayName = "Badge";

export { Badge, badgeVariants };
