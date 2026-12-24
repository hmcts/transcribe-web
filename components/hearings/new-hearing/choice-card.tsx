"use client";

import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

// DIAAT-560a: the prototype's `.choice` (P:427-434, 615-616): a card that is one radio of a group.
// The real radio is visually hidden but is the control (focusable, arrow keys move within the
// group, Space selects), and the card shows the focus ring when it has focus (`:focus-within`,
// here `has-[:focus-visible]`). The mark on the right is decoration. The radio is named by the
// card's title (with its badges) and described by the line under it, so a screen reader reads
// "Name, Test, Last used, radio button, 1 of 3" and then the description, not one long label.

interface ChoiceCardProps {
  /** Unique in the page: the title's and the description's ids derive from it. */
  id: string;
  /** The radio group's name. */
  name: string;
  value: string;
  checked: boolean;
  onSelect: (value: string) => void;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** The name, in bold, then any badges. */
  title: ReactNode;
  description: ReactNode;
}

export function ChoiceCard({
  id,
  name,
  value,
  checked,
  onSelect,
  icon: Icon,
  title,
  description,
}: ChoiceCardProps) {
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;
  return (
    <label
      data-choice={value}
      data-checked={checked ? "true" : undefined}
      className={cn(
        "flex w-full cursor-pointer items-start gap-3 rounded-lg border bg-card px-4 py-3.5 text-left text-card-foreground transition-colors motion-reduce:transition-none",
        "hover:border-foreground/40 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2 ring-offset-background",
        checked ? "border-primary ring-1 ring-primary" : "border-border"
      )}
    >
      <input
        id={id}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onSelect(value)}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-[10px]",
          checked ? "bg-primary text-primary-foreground" : "bg-muted"
        )}
      >
        <Icon className="size-[18px]" aria-hidden={true} />
      </span>
      <span className="grow">
        <span
          id={titleId}
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
        >
          {title}
        </span>
        <span
          id={descriptionId}
          className="mt-0.5 block text-sm text-muted-foreground"
        >
          {description}
        </span>
      </span>
      {/* The mark; the real control is the hidden radio. A filled ring, not colour alone. */}
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-[18px] shrink-0 rounded-full border-[1.5px] border-muted-foreground",
          checked && "border-[5px] border-primary"
        )}
      />
    </label>
  );
}
