/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/prop-types */
/* eslint-disable react/require-default-props */

"use client";

import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check, ChevronRight, Circle } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * The redesign menu (DIAAT-550a, P:216-227), on Radix's `role="menu"` (arrow keys, Home and
 * End, typeahead, Escape, focus back to the trigger; BD-shell-9-1) rather than the
 * prototype's `role="group"` with its own key code.
 *
 * Item size, radius and the panel's minimum width go through custom properties
 * (`--mi-*`, `--menu-min`) so a caller's own `px-*` or `rounded-*` still wins; with the
 * flag off every value is the one the app has always had. A `focus:bg-accent` item is the
 * neutral hover surface under `.bn` (shell-5), so the highlight needs no extra class.
 */
const ITEM_BOX =
  "px-[var(--mi-px)] py-[var(--mi-py)] rounded-[var(--mi-r)] [--mi-px:0.5rem] [--mi-py:0.375rem] [--mi-r:calc(var(--radius)-4px)] [.bn_&]:[--mi-px:10px] [.bn_&]:[--mi-py:8px] [.bn_&]:[--mi-r:8px]";

/** Icons in an item are 16 px in the secondary text colour (P:221). */
const ITEM_ICON = "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0";
const ITEM_ICON_COLOUR = "[.bn_&]:[&_svg]:text-[color:var(--bn-text-2)]";

/** The danger item: danger text and a danger icon, also while highlighted (P:226-227). */
const DANGER_ITEM =
  "text-[color:var(--bn-danger,hsl(var(--destructive)))] focus:text-[color:var(--bn-danger,hsl(var(--destructive)))] [&_svg]:text-[color:var(--bn-danger,hsl(var(--destructive)))]";

const DropdownMenu = DropdownMenuPrimitive.Root;

const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

const DropdownMenuGroup = DropdownMenuPrimitive.Group;

const DropdownMenuPortal = DropdownMenuPrimitive.Portal;

const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

const DropdownMenuSubTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger> & {
    inset?: boolean;
  }
>(({ className, inset, children, ...props }, ref) => (
  <DropdownMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(
      "flex cursor-default gap-2 select-none items-center text-sm outline-none focus:bg-accent data-[state=open]:bg-accent",
      ITEM_BOX,
      ITEM_ICON,
      ITEM_ICON_COLOUR,
      inset && "pl-8",
      className
    )}
    {...props}
  >
    {children}
    <ChevronRight className="ml-auto" />
  </DropdownMenuPrimitive.SubTrigger>
));
DropdownMenuSubTrigger.displayName =
  DropdownMenuPrimitive.SubTrigger.displayName;

const DropdownMenuSubContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubContent>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.SubContent
    ref={ref}
    className={cn(
      "z-50 min-w-[var(--menu-min)] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-lg [--menu-min:8rem] [.bn_&]:[--menu-min:15rem] [.bn_&]:rounded-[var(--bn-r-lg)] [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:p-1.5 [.bn_&]:shadow-[var(--bn-shadow-3)] motion-reduce:animate-none! data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
      className
    )}
    {...props}
  />
));
DropdownMenuSubContent.displayName =
  DropdownMenuPrimitive.SubContent.displayName;

const DropdownMenuContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
>(({ className, sideOffset = 4, ...props }, ref) => (
  <DropdownMenuPrimitive.Portal>
    <DropdownMenuPrimitive.Content
      ref={ref}
      sideOffset={sideOffset}
      className={cn(
        "z-50 min-w-[var(--menu-min)] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md [--menu-min:8rem] [.bn_&]:[--menu-min:15rem] [.bn_&]:rounded-[var(--bn-r-lg)] [.bn_&]:border-[color:var(--bn-border)] [.bn_&]:p-1.5 [.bn_&]:shadow-[var(--bn-shadow-3)] motion-reduce:animate-none! data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className
      )}
      {...props}
    />
  </DropdownMenuPrimitive.Portal>
));
DropdownMenuContent.displayName = DropdownMenuPrimitive.Content.displayName;

const DropdownMenuItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & {
    inset?: boolean;
    /**
     * `danger` puts the item in the danger colour (P:226). A destructive action lives in a
     * menu like this one or a danger zone, never beside Save, and asks for a named confirm
     * (AC-X13; `ConfirmDialog`).
     */
    variant?: "default" | "danger";
  }
>(({ className, inset, variant = "default", ...props }, ref) => (
  <DropdownMenuPrimitive.Item
    ref={ref}
    className={cn(
      "relative flex cursor-default select-none items-center gap-2 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      ITEM_BOX,
      ITEM_ICON,
      variant === "danger" ? DANGER_ITEM : ITEM_ICON_COLOUR,
      inset && "pl-8",
      className
    )}
    {...props}
  />
));
DropdownMenuItem.displayName = DropdownMenuPrimitive.Item.displayName;

const DropdownMenuCheckboxItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.CheckboxItem>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.CheckboxItem>
>(({ className, children, checked, ...props }, ref) => (
  <DropdownMenuPrimitive.CheckboxItem
    ref={ref}
    className={cn(
      "relative flex cursor-default select-none items-center text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      ITEM_BOX,
      "pl-8",
      className
    )}
    checked={checked}
    {...props}
  >
    <span className="absolute left-2 flex size-3.5 items-center justify-center">
      <DropdownMenuPrimitive.ItemIndicator>
        <Check className="size-4 [.bn_&]:text-[color:var(--bn-accent-text)]" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.CheckboxItem>
));
DropdownMenuCheckboxItem.displayName =
  DropdownMenuPrimitive.CheckboxItem.displayName;

const DropdownMenuRadioItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.RadioItem
    ref={ref}
    className={cn(
      "relative flex cursor-default select-none items-center text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      ITEM_BOX,
      "pl-8",
      className
    )}
    {...props}
  >
    <span className="absolute left-2 flex size-3.5 items-center justify-center">
      <DropdownMenuPrimitive.ItemIndicator>
        {/* A dot as before; a check mark under the redesign (P:225, 1596). The item's
            `aria-checked` is what a screen reader hears either way. */}
        <Circle className="size-2 fill-current [.bn_&]:hidden" />
        <Check className="hidden size-4 [.bn_&]:block [.bn_&]:text-[color:var(--bn-accent-text)]" />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </DropdownMenuPrimitive.RadioItem>
));
DropdownMenuRadioItem.displayName = DropdownMenuPrimitive.RadioItem.displayName;

const DropdownMenuLabel = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Label> & {
    inset?: boolean;
  }
>(({ className, inset, ...props }, ref) => (
  <DropdownMenuPrimitive.Label
    ref={ref}
    className={cn(
      "px-2 py-1.5 text-sm font-semibold [.bn_&]:px-2.5 [.bn_&]:pb-1 [.bn_&]:pt-2 [.bn_&]:text-xs [.bn_&]:text-[color:var(--bn-text-3)]",
      inset && "pl-8",
      className
    )}
    {...props}
  />
));
DropdownMenuLabel.displayName = DropdownMenuPrimitive.Label.displayName;

const DropdownMenuSeparator = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <DropdownMenuPrimitive.Separator
    ref={ref}
    className={cn(
      "-mx-1 my-1 h-px bg-muted [.bn_&]:mx-1 [.bn_&]:my-1.5 [.bn_&]:bg-[color:var(--bn-border)]",
      className
    )}
    {...props}
  />
));
DropdownMenuSeparator.displayName = DropdownMenuPrimitive.Separator.displayName;

function DropdownMenuShortcut({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn("ml-auto text-xs tracking-widest opacity-60", className)}
      {...props}
    />
  );
}
DropdownMenuShortcut.displayName = "DropdownMenuShortcut";

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
};
