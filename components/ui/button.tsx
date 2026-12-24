import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/require-default-props */
import * as React from "react";

import { FOCUS_RING } from "@/components/ui/focus";
import { cn } from "@/lib/utils";

/**
 * The button (DIAAT-550a, P:106-126, 906-907).
 *
 * Sizes are set through four custom properties (`--btn-h`, `--btn-px`, `--btn-r`, plus the
 * size's own text size) so the redesign values (36 px high, radius 7, and so on) apply
 * under `.bn` only, while a caller's own `h-8`, `px-2` or `rounded-full` still replaces the
 * class that reads the property (tailwind-merge sees an arbitrary-value height and `h-8` as one group).
 * With the flag off every value is the one the app has always had.
 *
 * `aria-disabled="true"` looks disabled but stays focusable and clickable, so the handler
 * can say why (P:906-907). Native `disabled` keeps working. A submit button is never
 * disabled to block submission (AC-X7): forms validate on submit.
 */
const buttonVariants = cva(
  [
    "inline-flex items-center justify-center whitespace-nowrap font-[weight:var(--btn-fw)] text-[length:var(--btn-fs)] gap-[var(--btn-gap)]",
    "h-[var(--btn-h)] px-[var(--btn-px)] rounded-[var(--btn-r)]",
    "[--btn-fw:500] [--btn-fs:0.875rem] [--btn-gap:0.5rem] [.bn_&]:[--btn-fw:550] [.bn_&]:[--btn-gap:7px]",
    "transition-colors",
    FOCUS_RING,
    "disabled:pointer-events-none disabled:opacity-50",
    "aria-disabled:cursor-not-allowed aria-disabled:opacity-[.55]",
    "[.bn_&]:active:translate-y-[.5px] [.bn_&]:motion-reduce:active:translate-y-0",
    "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        default:
          "no-underline bg-primary text-primary-foreground hover:bg-primary/90 [.bn_&]:hover:bg-[color:var(--bn-accent-hover)]",
        destructive:
          "no-underline bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "no-underline border border-input bg-background hover:bg-accent hover:text-accent-foreground [.bn_&]:border-[color:var(--bn-border-strong)] [.bn_&]:bg-[color:var(--bn-surface)] [.bn_&]:hover:bg-[color:var(--bn-surface-2)]",
        secondary:
          "no-underline bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "no-underline hover:bg-foreground/10 hover:text-foreground [.bn_&]:hover:bg-[color:var(--bn-surface-2)]",
        link: "text-primary underline-offset-4 hover:underline",
        // Text in the danger colour on a transparent button, strong border (P:118).
        // The `var()` fallbacks keep it legible if it is shown with the flag off.
        danger:
          "no-underline border border-[color:var(--bn-border-strong,hsl(var(--border)))] bg-transparent text-[color:var(--bn-danger,hsl(var(--destructive)))] hover:bg-[color:var(--bn-surface-2,hsl(var(--muted)))]",
        // White on the solid danger token (5.65:1; white on --bn-danger fails in dark).
        "danger-solid":
          "no-underline border border-transparent bg-[color:var(--bn-danger-solid,hsl(var(--destructive)))] text-destructive-foreground hover:brightness-90",
      },
      size: {
        default:
          "py-2 [--btn-h:2.5rem] [--btn-px:1rem] [--btn-r:calc(var(--radius)-2px)] [.bn_&]:[--btn-h:2.25rem] [.bn_&]:[--btn-px:0.875rem] [.bn_&]:[--btn-r:var(--bn-r-sm)]",
        sm: "[--btn-h:2.25rem] [--btn-px:0.75rem] [--btn-r:calc(var(--radius)-2px)] [.bn_&]:[--btn-h:1.875rem] [.bn_&]:[--btn-px:0.625rem] [.bn_&]:[--btn-r:var(--bn-r-sm)] [.bn_&]:[--btn-fs:13px]",
        lg: "[--btn-h:2.75rem] [--btn-px:2rem] [--btn-r:calc(var(--radius)-2px)] [.bn_&]:[--btn-px:1.125rem] [.bn_&]:[--btn-r:var(--bn-r)] [.bn_&]:[--btn-fs:15px]",
        icon: "w-[var(--btn-h)] [--btn-h:2.5rem] [--btn-px:0px] [--btn-r:calc(var(--radius)-2px)] [.bn_&]:[--btn-h:2.25rem] [.bn_&]:[--btn-r:var(--bn-r-sm)]",
        // The prototype's `.btn.sm.icon` (30 x 30 under the redesign).
        "icon-sm":
          "w-[var(--btn-h)] [--btn-h:2.25rem] [--btn-px:0px] [--btn-r:calc(var(--radius)-2px)] [.bn_&]:[--btn-h:1.875rem] [.bn_&]:[--btn-r:var(--bn-r-sm)]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

/** True when a child element carries `sr-only` text, the way the sidebar trigger is named. */
function hasScreenReaderText(node: React.ReactNode): boolean {
  let found = false;
  React.Children.forEach(node, (child) => {
    if (found || !React.isValidElement(child)) return;
    const { className, children } = child.props as {
      className?: unknown;
      children?: React.ReactNode;
    };
    if (
      typeof className === "string" &&
      /(^|\s)sr-only(\s|$)/.test(className) &&
      typeof children === "string" &&
      children.trim() !== ""
    ) {
      found = true;
      return;
    }
    if (hasScreenReaderText(children)) found = true;
  });
  return found;
}

/**
 * The AC-X6 check. A name is `aria-label`, `aria-labelledby`, a non-empty `title`, or
 * `sr-only` text among the children (the sidebar trigger). Under `asChild` the same is
 * read from the element the button is rendered as. It is a test-time check, so it is
 * deliberately simple: a name set some other way logs a false positive, which is known.
 */
function hasAccessibleName(props: ButtonProps): boolean {
  if (
    props["aria-label"] ||
    props["aria-labelledby"] ||
    (typeof props.title === "string" && props.title.trim() !== "") ||
    hasScreenReaderText(props.children)
  ) {
    return true;
  }
  // `asChild`: the name may sit on the element the button is rendered as.
  if (props.asChild && React.isValidElement(props.children)) {
    const childProps = props.children.props as Record<string, unknown>;
    return Boolean(
      childProps["aria-label"] ||
        childProps["aria-labelledby"] ||
        childProps.title ||
        hasScreenReaderText(childProps.children as React.ReactNode)
    );
  }
  return false;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    // AC-X6: an icon-only button needs a name. Flagged where tests run, so a missing one
    // is found by the unit test of the page that renders it.
    if (
      process.env.NODE_ENV === "test" &&
      (size === "icon" || size === "icon-sm") &&
      !hasAccessibleName({ ...props, asChild })
    ) {
      console.error(
        'Button: size="icon" needs an aria-label or aria-labelledby (AC-X6, label in name).'
      );
    }
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
