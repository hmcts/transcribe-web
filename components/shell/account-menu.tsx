"use client";

import {
  CircleHelp,
  KeyRound,
  LogOut,
  MessageSquareWarning,
  Moon,
  PenLine,
  Sun,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useRef } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FOCUS_RING } from "@/components/ui/focus";
import { YOUR_DETAILS_HREF } from "@/lib/judge-name";
import { ROUTES } from "@/lib/routes";
import {
  displayNameOf,
  globalRolesLine,
  initialsOf,
} from "@/lib/shell/account";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";
import { useFeedback } from "@/providers/feedback";

/** The path of an href, without its query or hash. */
const pathOf = (href: string) => href.split(/[?#]/)[0] || "/";

/** A 32 px round mark with the initials (P:207, 948: a border in forced colours). */
const AVATAR_CLASS =
  "grid size-8 shrink-0 select-none place-items-center rounded-full bg-[color:var(--bn-surface-3)] text-xs font-bold text-[color:var(--bn-text)] forced-colors:border forced-colors:border-[CanvasText]";

/**
 * The avatar and its account menu (DIAAT-550b, S-1.3, P:1570, 1634-1646), the last place in
 * the redesigned header. A Radix `DropdownMenu` (`role="menu"`: arrow keys, Home, End,
 * typeahead, Escape, focus back to the button; BD-shell-12-2).
 *
 * The button reads as its visible text first: "{initials}, your account, {name}" (WCAG 2.5.3,
 * AC-X6). The panel's head is the person (avatar, name, and the global roles or how they
 * signed in); then, in the prototype's order, Your details (anyone who can dictate), Your
 * access, Help and support, Give feedback (while the flag is on), the appearance, a
 * separator and Sign out, a plain link (a navigation, as live).
 *
 * Leave a jurisdiction and Request access are not here: they are on Your access (content-8,
 * content-9, both merged), and S-1.3 says Leave is never beside Request access or Sign out
 * (BD-shell-12-1).
 *
 * Dictation safety, as live: while a session is live (`hideLinks`) the links that leave the page
 * (Your details, Your access, Help) are not offered, and while it is live or a recording is
 * being processed (`hideSignOut`) neither is Sign out, which the live account menu also hid
 * with the jurisdiction control. Feedback and the appearance never navigate, so they stay.
 */
export function AccountMenu({
  hideLinks = false,
  hideSignOut = false,
  className,
}: {
  hideLinks?: boolean;
  hideSignOut?: boolean;
  className?: string;
}) {
  const { me, active, can } = useAccess();
  const { enabled: feedbackOn, openFeedback } = useFeedback();
  const { resolvedTheme, setTheme } = useTheme();
  const pathname = usePathname();
  const trigger = useRef<HTMLButtonElement>(null);
  const feedbackChosen = useRef(false);
  const followedLink = useRef(false);

  if (!me) return null;

  const initials = initialsOf(me.user);
  const name = displayNameOf(me.user);
  const globalRoles = globalRolesLine(me.assignments);
  const dark = resolvedTheme === "dark";

  // A link to another page: the path changes and `RouteFocus` moves focus to the new
  // heading, so the menu must not take it back. A link to the page the person is on changes
  // nothing, so focus goes back to the button (WCAG 2.4.3).
  const follow = (href: string) => {
    followedLink.current = pathOf(href) !== pathname;
  };

  const showYourDetails = !hideLinks && can("dictation.use");
  const showYourAccess = !hideLinks && active !== null;
  const showHelp = !hideLinks;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          data-slot="avatar"
          data-feedback-entry
          aria-label={`${initials}, your account, ${name}`}
          className={cn(
            AVATAR_CLASS,
            "cursor-pointer border border-[color:var(--bn-border-strong)] max-[761px]:ml-0.5",
            FOCUS_RING,
            className
          )}
        >
          <span aria-hidden="true">{initials}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-[240px]"
        onCloseAutoFocus={(event) => {
          if (feedbackChosen.current) {
            feedbackChosen.current = false;
            // Opened once the menu has gone, so the menu does not take focus back from the form.
            event.preventDefault();
            openFeedback(trigger.current);
            return;
          }
          if (followedLink.current) {
            followedLink.current = false;
            event.preventDefault();
          }
        }}
      >
        <DropdownMenuLabel className="flex items-center gap-3 px-2.5 pb-2 pt-2.5">
          <span aria-hidden="true" className={AVATAR_CLASS}>
            {initials}
          </span>
          <span className="flex min-w-0 flex-col">
            <b className="truncate text-sm font-semibold text-[color:var(--bn-text)]">
              {name}
            </b>
            <span className="text-xs font-normal text-[color:var(--bn-text-3)]">
              {globalRoles ?? "Signed in with Microsoft"}
            </span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {showYourDetails && (
          <DropdownMenuItem asChild>
            <Link
              href={YOUR_DETAILS_HREF}
              onClick={() => follow(YOUR_DETAILS_HREF)}
            >
              <PenLine aria-hidden="true" />
              Your details
            </Link>
          </DropdownMenuItem>
        )}
        {showYourAccess && (
          <DropdownMenuItem asChild>
            <Link
              href={ROUTES.yourAccess}
              onClick={() => follow(ROUTES.yourAccess)}
            >
              <KeyRound aria-hidden="true" />
              Your access
            </Link>
          </DropdownMenuItem>
        )}
        {showHelp && (
          <DropdownMenuItem asChild>
            <Link href={ROUTES.help} onClick={() => follow(ROUTES.help)}>
              <CircleHelp aria-hidden="true" />
              Help and support
            </Link>
          </DropdownMenuItem>
        )}
        {feedbackOn && (
          <DropdownMenuItem
            onSelect={() => {
              feedbackChosen.current = true;
            }}
          >
            <MessageSquareWarning aria-hidden="true" />
            Give feedback
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => setTheme(dark ? "light" : "dark")}>
          {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {dark ? "Light" : "Dark"} appearance
        </DropdownMenuItem>

        {!hideSignOut && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <a href="/auth/logout">
                <LogOut aria-hidden="true" />
                Sign out
              </a>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
