/* eslint-disable react/jsx-props-no-spreading */
import * as React from "react";

import { FIELD_CONTROL } from "@/components/ui/field-control";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          FIELD_CONTROL,
          // The height of a textarea is its content, not the field height (P:133).
          "h-auto min-h-[var(--ta-min-h)] leading-[var(--ta-lh)] [--ta-min-h:80px] [--ta-lh:1.25rem] [.bn_&]:[--ta-min-h:90px] [.bn_&]:[--ta-lh:1.55]",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Textarea.displayName = "Textarea";

export { Textarea };
