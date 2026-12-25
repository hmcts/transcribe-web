"use client";

import * as React from "react";

import { FOCUS_RING } from "@/components/ui/focus";
import { cn } from "@/lib/utils";

interface SwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  (
    {
      className,
      checked = false,
      disabled = false,
      onCheckedChange,
      onClick,
      type,
      ...props
    },
    ref
  ) => (
    <button
      {...props}
      ref={ref}
      type={type ?? "button"}
      role="switch"
      aria-checked={checked}
      data-state={checked ? "checked" : "unchecked"}
      disabled={disabled}
      className={cn(
        // Live: 44 x 24 with a 20 px knob. Redesign (P:153-157): a 40 x 24 track with a 1 px
        // border and an 18 px knob with its own border; on is the success colour. The sizes
        // are properties so a caller's `w-*` or `h-*` still wins.
        "peer inline-flex h-6 w-[var(--sw-w)] shrink-0 items-center rounded-full border-2 border-transparent bg-input shadow-sm transition-colors motion-reduce:transition-none outline-none",
        "[--sw-w:2.75rem] [--sw-knob:1.25rem] [--sw-shift:1.25rem]",
        "[.bn_&]:[--sw-w:2.5rem] [.bn_&]:[--sw-knob:18px] [.bn_&]:[--sw-shift:16px]",
        "[.bn_&]:border [.bn_&]:border-input [.bn_&]:bg-[color:var(--bn-surface-3)] [.bn_&]:shadow-none",
        "[.bn_&]:data-[state=checked]:border-[color:var(--bn-success)] [.bn_&]:data-[state=checked]:bg-[color:var(--bn-success)]",
        FOCUS_RING,
        "disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary",
        className
      )}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented && !disabled) {
          onCheckedChange?.(!checked);
        }
      }}
    >
      <span
        aria-hidden="true"
        data-state={checked ? "checked" : "unchecked"}
        className="pointer-events-none block h-[var(--sw-knob)] w-[var(--sw-knob)] rounded-full bg-background shadow transition-transform motion-reduce:transition-none data-[state=checked]:translate-x-[var(--sw-shift)] data-[state=unchecked]:translate-x-0 [.bn_&]:ml-0.5 [.bn_&]:border [.bn_&]:border-input [.bn_&]:bg-[color:var(--bn-paper)]"
      />
    </button>
  )
);
Switch.displayName = "Switch";

export { Switch };
