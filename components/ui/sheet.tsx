/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/prop-types */

"use client";

import * as SheetPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import * as React from "react";

import { FOCUS_RING } from "@/components/ui/focus";
import { OVERLAY_CLASS, PANEL_CLOSE_CLASS } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

const Sheet = SheetPrimitive.Root;

const SheetTrigger = SheetPrimitive.Trigger;

const SheetClose = SheetPrimitive.Close;

const SheetPortal = SheetPrimitive.Portal;

const SheetOverlay = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Overlay>
>(({ className, onClick, ...props }, ref) => (
  <SheetPrimitive.Overlay
    className={cn(OVERLAY_CLASS, className)}
    // A backdrop click must not reach an ancestor that navigates (see `DialogOverlay`).
    onClick={(e) => {
      e.stopPropagation();
      onClick?.(e);
    }}
    {...props}
    ref={ref}
  />
));
SheetOverlay.displayName = SheetPrimitive.Overlay.displayName;

const sheetVariants = cva(
  // Under the redesign the drawer is `min(440px, 100vw)` wide (P:235), a flex column with
  // no padding of its own (the header and body pad), a surface background and shadow 3.
  // Width, max width and padding go through custom properties so a caller's own `w-full`,
  // `sm:max-w-3xl` or `p-5` still replaces them.
  "fixed z-50 gap-4 bg-background p-[var(--sheet-pad)] shadow-lg transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500 data-[state=open]:animate-in data-[state=closed]:animate-out motion-reduce:animate-none! [--sheet-pad:1.5rem] [.bn_&]:[--sheet-pad:0px] [.bn_&]:flex [.bn_&]:flex-col [.bn_&]:gap-0 [.bn_&]:overflow-y-auto [.bn_&]:bg-[color:var(--bn-surface)] [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:shadow-[var(--bn-shadow-3)] [--sheet-w:75%] [.bn_&]:[--sheet-w:min(440px,100vw)] [--sheet-max:24rem] [.bn_&]:[--sheet-max:440px]",
  {
    variants: {
      side: {
        top: "inset-x-0 top-0 border-b data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top",
        bottom:
          "inset-x-0 bottom-0 border-t data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom",
        left: "inset-y-0 left-0 h-full w-[var(--sheet-w)] border-r data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left sm:max-w-[var(--sheet-max)]",
        right:
          "inset-y-0 right-0 h-full w-[var(--sheet-w)] border-l data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right sm:max-w-[var(--sheet-max)]",
      },
    },
    defaultVariants: {
      side: "right",
    },
  }
);

interface SheetContentProps
  extends React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content>,
    VariantProps<typeof sheetVariants> {}

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  SheetContentProps
>(({ side = "right", className, children, ...props }, ref) => (
  <SheetPortal>
    <SheetOverlay />
    <SheetPrimitive.Content
      ref={ref}
      className={cn(sheetVariants({ side }), className)}
      {...props}
    >
      {children}
      <SheetPrimitive.Close
        className={cn(
          PANEL_CLOSE_CLASS,
          "data-[state=open]:bg-secondary",
          FOCUS_RING
        )}
      >
        <X className="size-4" />
        <span className="sr-only">Close</span>
      </SheetPrimitive.Close>
    </SheetPrimitive.Content>
  </SheetPortal>
));
SheetContent.displayName = SheetPrimitive.Content.displayName;

function SheetHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-sheet-part="header"
      className={cn(
        "flex flex-col space-y-2 text-center sm:text-left",
        // P:236: 18 20 with a rule under it; room on the right for the Close button.
        "[.bn_&]:space-y-1 [.bn_&]:border-b [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:px-5 [.bn_&]:py-[18px] [.bn_&]:pr-12 [.bn_&]:text-left",
        className
      )}
      {...props}
    />
  );
}
SheetHeader.displayName = "SheetHeader";

/** The part of a drawer that scrolls (P:237 `overflow: auto; flex: 1`), 20 px padding. */
function SheetBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-sheet-part="body"
      className={cn(
        "[.bn_&]:min-h-0 [.bn_&]:flex-1 [.bn_&]:overflow-y-auto [.bn_&]:p-5",
        className
      )}
      {...props}
    />
  );
}
SheetBody.displayName = "SheetBody";

function SheetFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-sheet-part="footer"
      className={cn(
        "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
        "[.bn_&]:flex-row [.bn_&]:flex-wrap [.bn_&]:justify-end [.bn_&]:gap-2 [.bn_&]:space-x-0 [.bn_&]:border-t [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:px-5 [.bn_&]:py-4",
        className
      )}
      {...props}
    />
  );
}
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Title>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Title
    ref={ref}
    className={cn("text-lg font-semibold text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = SheetPrimitive.Title.displayName;

const SheetDescription = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Description>
>(({ className, ...props }, ref) => (
  <SheetPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = SheetPrimitive.Description.displayName;

export {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
};
