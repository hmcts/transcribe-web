/* eslint-disable import/prefer-default-export */
/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/prop-types */

"use client";

import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check, Minus } from "lucide-react";
import * as React from "react";

import { FOCUS_RING } from "@/components/ui/focus";
import { cn } from "@/lib/utils";

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      // 18 px under the redesign (P:555). The unchecked border is the 3:1 input border there;
      // the shadcn `border` colour is 1.3:1 on the page. A caller's `size-5` or `h-5 w-5` wins.
      "group/check peer h-[var(--check)] w-[var(--check)] [--check:1rem] [.bn_&]:[--check:18px] shrink-0 rounded-sm border [.bn_&]:data-[state=unchecked]:border-input data-[state=checked]:border-primary data-[state=indeterminate]:border-primary",
      FOCUS_RING,
      "disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground",
      className
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator
      className={cn("flex items-center justify-center text-current")}
    >
      {/* A tick when checked, a dash when `checked="indeterminate"` (a select-all with some rows chosen). The shape differs, so the state is not colour alone. */}
      <Check className="size-4 group-data-[state=indeterminate]/check:hidden" />
      <Minus
        data-slot="checkbox-dash"
        className="hidden size-4 group-data-[state=indeterminate]/check:block"
      />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
