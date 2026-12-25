"use client";

import {
  ArrowDown,
  ArrowUp,
  Check,
  History,
  Megaphone,
  MoreHorizontal,
  Pencil,
} from "lucide-react";
import { type Ref, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/** One entry of the menu: what it does, and whether it can be chosen at the moment. */
export interface PassageMenuItem {
  onSelect: () => void;
  disabled?: boolean;
}

export interface PassageMenuProps {
  /** The passage's time as the row shows it ("13:49"): the button's name says which passage. */
  time: string;
  triggerRef?: Ref<HTMLButtonElement>;
  edit?: PassageMenuItem;
  accept?: PassageMenuItem;
  combineAbove?: PassageMenuItem;
  combineBelow?: PassageMenuItem;
  /** "Mark as announcement", offered only where the live row offers it. */
  announce?: PassageMenuItem;
  /** The history entry; `open` says whether the passage's history is showing. */
  history?: PassageMenuItem & { open: boolean };
}

/**
 * The passage menu (DIAAT-557, prototype 2521): a button named "More for passage at <time>" that
 * opens a Radix `role="menu"` of what can be done to the passage. The live strings are kept
 * (BD-workspace-7-2); the live row's logic is not touched: every item calls the handler the
 * live icon button called.
 *
 * Choosing Edit section opens a text box that takes focus, so Edit runs after the menu has
 * closed (the menu's own close-focus would otherwise take focus back to the button, over the
 * box). Every other item acts at once and focus returns to the button.
 */
export function PassageMenu({
  time,
  triggerRef,
  edit,
  accept,
  combineAbove,
  combineBelow,
  announce,
  history,
}: PassageMenuProps) {
  const afterClose = useRef<(() => void) | null>(null);
  if (!edit && !accept && !combineAbove && !combineBelow && !announce) {
    if (!history) return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`More for passage at ${time}`}
          data-slot="passage-menu-trigger"
        >
          <MoreHorizontal aria-hidden="true" className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        loop
        onCloseAutoFocus={(event) => {
          const run = afterClose.current;
          if (!run) return;
          afterClose.current = null;
          event.preventDefault();
          run();
        }}
      >
        {edit ? (
          <DropdownMenuItem
            disabled={edit.disabled}
            onSelect={() => {
              afterClose.current = edit.onSelect;
            }}
          >
            <Pencil aria-hidden="true" />
            Edit section
          </DropdownMenuItem>
        ) : null}
        {accept ? (
          <DropdownMenuItem
            disabled={accept.disabled}
            onSelect={accept.onSelect}
          >
            <Check aria-hidden="true" />
            Accept as correct
          </DropdownMenuItem>
        ) : null}
        {combineAbove ? (
          <DropdownMenuItem
            disabled={combineAbove.disabled}
            onSelect={combineAbove.onSelect}
          >
            <ArrowUp aria-hidden="true" />
            Combine with section above
          </DropdownMenuItem>
        ) : null}
        {combineBelow ? (
          <DropdownMenuItem
            disabled={combineBelow.disabled}
            onSelect={combineBelow.onSelect}
          >
            <ArrowDown aria-hidden="true" />
            Combine with section below
          </DropdownMenuItem>
        ) : null}
        {announce ? (
          <DropdownMenuItem
            disabled={announce.disabled}
            onSelect={announce.onSelect}
          >
            <Megaphone aria-hidden="true" />
            Mark as announcement
          </DropdownMenuItem>
        ) : null}
        {history ? (
          <DropdownMenuItem
            disabled={history.disabled}
            onSelect={history.onSelect}
          >
            <History aria-hidden="true" />
            {history.open ? "Hide edit history" : "View edit history"}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
