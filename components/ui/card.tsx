/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable jsx-a11y/heading-has-content */
import * as React from "react";

import { cn } from "@/lib/utils";

// DIAAT-550a, P:173-178: under `.bn` the card is radius 14 with `--bn-shadow-1`, and the
// header, content and footer pad 20 px. Both go through custom properties so a caller's
// own `rounded-*` or `p-*` still wins (tailwind-merge) and flag off nothing changes.
interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** The prototype's `.card.pad`: 20 px padding on the card itself. */
  pad?: boolean;
}

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, pad = false, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        "rounded-[var(--card-r)] border bg-card text-card-foreground shadow-sm [--card-r:var(--radius)] [.bn_&]:[--card-r:var(--bn-r-lg)] [.bn_&]:shadow-[var(--bn-shadow-1)]",
        pad && "p-5",
        className
      )}
      {...props}
    />
  )
);
Card.displayName = "Card";

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex flex-col space-y-1.5 p-[var(--card-pad)] [--card-pad:1.5rem] [.bn_&]:[--card-pad:1.25rem]",
      className
    )}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn(
      "text-2xl font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
));
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "p-[var(--card-pad)] pt-0 [--card-pad:1.5rem] [.bn_&]:[--card-pad:1.25rem]",
      className
    )}
    {...props}
  />
));
CardContent.displayName = "CardContent";

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "flex items-center p-[var(--card-pad)] pt-0 [--card-pad:1.5rem] [.bn_&]:[--card-pad:1.25rem]",
      className
    )}
    {...props}
  />
));
CardFooter.displayName = "CardFooter";

export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
};
