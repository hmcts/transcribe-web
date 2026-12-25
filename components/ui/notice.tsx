import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import * as React from "react";

import { SOFT_TONE_CLASS } from "@/components/ui/tone";
import { cn } from "@/lib/utils";

/**
 * A notice bar: an icon, text and optional actions (DIAAT-550a, P:465-469).
 *
 * One role rule for every state in the shell (P:4776-4780): `red` is `role="alert"`,
 * `amber` and `blue` are `role="status"`, `neutral` is a plain block with no live role.
 * A caller can pass `role` where a state needs another one (the other-tab banner keeps its
 * live `alert`). Colour is never the only carrier: the icon is always there and `title`
 * gives a bold first sentence.
 */
export type NoticeVariant = "neutral" | "blue" | "amber" | "red";

const VARIANT_CLASS: Record<NoticeVariant, string> = {
  neutral: SOFT_TONE_CLASS.neutral,
  blue: SOFT_TONE_CLASS.blue,
  amber: SOFT_TONE_CLASS.amber,
  red: SOFT_TONE_CLASS.red,
};

const VARIANT_ROLE: Record<NoticeVariant, "alert" | "status" | undefined> = {
  neutral: undefined,
  blue: "status",
  amber: "status",
  red: "alert",
};

const VARIANT_ICON: Record<NoticeVariant, React.ElementType> = {
  neutral: Info,
  blue: Info,
  amber: TriangleAlert,
  red: CircleAlert,
};

export interface NoticeProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "title"> {
  variant?: NoticeVariant;
  /** Replaces the default icon. Pass `null` to show none. Always `aria-hidden`. */
  icon?: React.ReactNode;
  /** The bold first sentence, before the text. */
  title?: React.ReactNode;
  /** Buttons or links on the right (wrapping under the text on a narrow screen). */
  actions?: React.ReactNode;
}

const Notice = React.forwardRef<HTMLDivElement, NoticeProps>(
  (
    {
      variant = "neutral",
      icon,
      title,
      actions,
      className,
      role,
      children,
      ...props
    },
    ref
  ) => {
    const DefaultIcon = VARIANT_ICON[variant];
    return (
      <div
        ref={ref}
        role={role ?? VARIANT_ROLE[variant]}
        data-slot="notice"
        data-variant={variant}
        className={cn(
          "flex flex-wrap items-start gap-2.5 rounded-lg px-3.5 py-3 text-[13.5px] leading-normal",
          VARIANT_CLASS[variant],
          className
        )}
        {...props}
      >
        {icon === null ? null : (
          <span
            aria-hidden="true"
            data-slot="notice-icon"
            className="mt-0.5 flex shrink-0 [&_svg]:size-4"
          >
            {icon ?? <DefaultIcon />}
          </span>
        )}
        <span className="min-w-0 flex-1 basis-60">
          {title ? <b className="font-semibold">{title} </b> : null}
          {children}
        </span>
        {actions ? (
          <div
            data-slot="notice-actions"
            className="flex shrink-0 flex-wrap items-center gap-2"
          >
            {actions}
          </div>
        ) : null}
      </div>
    );
  }
);
Notice.displayName = "Notice";

export { Notice };
