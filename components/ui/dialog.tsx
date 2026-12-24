/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/prop-types */

"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import * as React from "react";

import { FOCUS_RING } from "@/components/ui/focus";
import {
  DIALOG_BODY_CLASS,
  DIALOG_FOOTER_CLASS,
  DIALOG_HEADER_CLASS,
  dialogPanelClass,
  OVERLAY_CLASS,
  PANEL_CLOSE_CLASS,
} from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, onClick, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(OVERLAY_CLASS, className)}
    // Radix portals the overlay to <body>, but React replays events through the component
    // tree, so a backdrop click would reach an ancestor that navigates (a clickable table
    // row). Radix's own outside-dismiss listens for document-level pointer events, so this
    // does not stop the dialog closing. (Copied from the second kit's alert dialog.)
    onClick={(e) => {
      e.stopPropagation();
      onClick?.(e);
    }}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    /** The wide panel: 760 px under the redesign (P:220), 48 rem before. */
    wide?: boolean;
  }
>(({ className, children, wide = false, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(dialogPanelClass(wide), className)}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className={cn(PANEL_CLOSE_CLASS, FOCUS_RING)}>
        <X className="size-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = DialogPrimitive.Content.displayName;

function DialogHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-dlg-part="header"
      className={cn(
        "flex flex-col space-y-1.5 text-center sm:text-left",
        DIALOG_HEADER_CLASS,
        className
      )}
      {...props}
    />
  );
}
DialogHeader.displayName = "DialogHeader";

/**
 * The part of a dialog that scrolls when the content is taller than the screen. Under the
 * redesign the panel is capped at `100vh - 14vh - 16px` and this body takes the overflow,
 * so the header and footer stay in view at 200 % zoom (P:923-924, S-0.2).
 */
function DialogBody({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-dlg-part="body"
      className={cn(DIALOG_BODY_CLASS, className)}
      {...props}
    />
  );
}
DialogBody.displayName = "DialogBody";

function DialogFooter({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-dlg-part="footer"
      className={cn(
        "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
        DIALOG_FOOTER_CLASS,
        className
      )}
      {...props}
    />
  );
}
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
