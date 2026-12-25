"use client";

import { HelpCircle, List, MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { ContextSwitcher } from "@/components/access/context-switcher";
import { DevPersonaPicker } from "@/components/access/dev-persona-picker";
import { ContextControls } from "@/components/shell/context-controls";
import { NavLinks, useShellNav } from "@/components/shell/nav-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/focus";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ROUTES } from "@/lib/routes";
import cn from "@/lib/utils";
import { useFeedback } from "@/providers/feedback";
import { useRedesignFlag } from "@/providers/runtime-flags";

/** The path of an href, without its query or hash. */
const pathOf = (href: string) => href.split(/[?#]/)[0] || "/";

const ROW_CLASS = cn(
  "inline-flex min-h-9 w-full items-center gap-2 rounded-lg px-[11px] py-1.5 text-left text-[14px] font-[weight:540] no-underline",
  "text-[color:var(--bn-text-2)] hover:bg-[color:var(--bn-surface-2)] hover:text-[color:var(--bn-text)]",
  FOCUS_RING
);

/**
 * The Menu button and the drawer behind it, for widths under 761 px (P:573-574, 1564), where
 * the top bar has no room for the links (WCAG 1.4.10: 320 px, 400 % zoom).
 *
 * The button reads "Menu" and says whether the drawer is open (`aria-expanded`, and
 * `aria-controls` once it is). The drawer is the Radix sheet the live header used (a dialog:
 * focus in, Escape closes, focus back to the button), and holds the navigation links, the
 * jurisdiction and role controls one under the other, Help and Feedback, and the theme.
 *
 * Help follows the live rule and is not offered while a session is live (it is navigation);
 * Feedback is a dialog over the page, so it is. When a link is followed the drawer closes and
 * does not take focus back when it leads to another page, so the new page's heading keeps it
 * (`RouteFocus`); when it leads to the page the person is on, focus goes back to the button.
 */
export function MenuSheet() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const followedLink = useRef(false);
  const pathname = usePathname();
  const { hideNavLinks, hideSwitcher } = useShellNav();
  const { enabled: feedbackOn, openFeedback } = useFeedback();
  const frontDoor = useRedesignFlag("redesign_front_door");

  const close = () => setOpen(false);
  // A link to another page: the path changes and `RouteFocus` moves focus to the new heading,
  // so the sheet must not take it back. A link to the page the person is already on changes
  // nothing and `RouteFocus` does nothing, so focus goes back to the Menu button (WCAG 2.4.3).
  const followLink = (href: string) => {
    followedLink.current = pathOf(href) !== pathname;
    close();
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          ref={button}
          type="button"
          variant="ghost"
          size="sm"
          className="min-[761px]:hidden"
          data-feedback-entry
        >
          <List aria-hidden="true" />
          Menu
        </Button>
      </SheetTrigger>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (!followedLink.current) return;
          followedLink.current = false;
          event.preventDefault();
        }}
      >
        <SheetHeader>
          <SheetTitle>Menu</SheetTitle>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-4">
          <NavLinks orientation="column" onNavigate={followLink} />
          {frontDoor ? (
            // The new controls, stacked, with visible labels; kept in place while a dictation is
            // live or an upload is processed, where they refuse and say why (shell-16).
            <div data-slot="jurisdiction">
              <ContextControls stacked />
            </div>
          ) : (
            !hideSwitcher && (
              <div data-slot="jurisdiction">
                <ContextSwitcher stacked withAccessMenu={false} />
              </div>
            )
          )}
          <div className="flex flex-col gap-0.5">
            {!hideNavLinks && (
              <Link
                href={ROUTES.help}
                onClick={() => followLink(ROUTES.help)}
                className={ROW_CLASS}
              >
                <HelpCircle className="size-4" aria-hidden="true" />
                Help
              </Link>
            )}
            {feedbackOn && (
              <button
                type="button"
                className={ROW_CLASS}
                onClick={() => {
                  close();
                  // The drawer has closed, so focus goes back to the button that opened it.
                  openFeedback(button.current);
                }}
              >
                <MessageSquareWarning className="size-4" aria-hidden="true" />
                Feedback
              </button>
            )}
            <DevPersonaPicker className="h-9 justify-start px-[11px] text-sm" />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-[color:var(--bn-border)] px-3 py-1.5">
            <span className="text-sm font-medium text-[color:var(--bn-text)]">
              Appearance
            </span>
            <ThemeToggle variant="shell" />
          </div>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
