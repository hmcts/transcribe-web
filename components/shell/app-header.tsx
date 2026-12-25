"use client";

import { MessageSquareWarning, PenLine } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ContextSwitcher } from "@/components/access/context-switcher";
import { DevPersonaPicker } from "@/components/access/dev-persona-picker";
import { AccountMenu } from "@/components/shell/account-menu";
import { ContextControls } from "@/components/shell/context-controls";
import { MenuSheet } from "@/components/shell/menu-sheet";
import { NavLinks, useShellNav } from "@/components/shell/nav-links";
import { PaletteTrigger } from "@/components/shell/palette-trigger";
import { ThemeToggle } from "@/components/theme-toggle";
import { FOCUS_RING } from "@/components/ui/focus";
import { useMediaQuery } from "@/hooks/use-media-query";
import { PRODUCT_NAME } from "@/lib/product";
import cn from "@/lib/utils";
import { useFeedback } from "@/providers/feedback";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * The redesigned top bar (DIAAT-550b, P:185-208, 636-646, 930-943, 1548-1572), shown with
 * `redesign_shell` on.
 *
 * Order: brand, navigation, Menu button, spacer, palette (shell-14, judge-capable only),
 * jurisdiction and role, Feedback, theme, dev persona picker, avatar menu (shell-12). A
 * place nobody has filled is simply not rendered.
 *
 * Sticky at the top, 56 px high (`--header-h`), in the flow: the `main` after it has no top
 * margin (`ChromeFrame`). From 761 px the links are in the bar; under it they are behind the
 * Menu button. Between 761 and 960 px the brand shows only its mark, the jurisdiction
 * select shows only its code, the links are a little closer and the role select keeps its full
 * text (it says what the person is working as); see BD-shell-11-4.
 */
export function AppHeader() {
  const pathname = usePathname();
  const { hideNavLinks, hideSwitcher, homeHref } = useShellNav();
  const { enabled: feedbackOn, openFeedback } = useFeedback();
  // With `redesign_front_door` on, the live selects give way to the new jurisdiction control and
  // the interim role control (shell-16). The new control stays in the bar while a dictation is
  // live or an upload is processed and says why it will not switch; the live selects are hidden.
  const frontDoor = useRedesignFlag("redesign_front_door");
  // Between 761 and 960 px (200 % zoom on a large screen, split screens) the bar is crowded:
  // the jurisdiction control shows only its code (P:932-936). The Menu has the full controls
  // below 761 px, so this does not apply there.
  const narrowBar = useMediaQuery("(min-width: 761px) and (max-width: 960px)");

  // The live header returns nothing there, and so does this one (after its hooks).
  if (pathname === "/coming-soon") return null;

  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex h-[var(--header-h)] items-center gap-1.5 border-b border-[color:var(--bn-border)] px-5 max-[761px]:gap-1 max-[761px]:px-2.5",
        "bg-[color-mix(in_srgb,var(--bn-bg)_82%,transparent)] backdrop-blur-[16px] backdrop-saturate-[180%]",
        // Forced colours: a solid background, no blur.
        "forced-colors:bg-[Canvas] forced-colors:backdrop-filter-none"
      )}
    >
      <Link
        href={homeHref}
        aria-label={`${PRODUCT_NAME} home`}
        className={cn(
          "mr-3.5 flex shrink-0 items-center gap-[9px] whitespace-nowrap rounded-lg text-[15.5px] font-[weight:650] tracking-[-0.01em] text-[color:var(--bn-text)] no-underline max-[761px]:mr-1",
          FOCUS_RING
        )}
      >
        <span
          aria-hidden="true"
          className="grid size-[26px] place-items-center rounded-lg bg-[linear-gradient(145deg,#2a59e8,#173aa6)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)] forced-colors:border forced-colors:border-[CanvasText]"
        >
          <PenLine className="size-[15px]" />
        </span>
        {/* Under 961 px only the mark shows (761 to 960 px is crowded, BD-shell-11-4); the link
            keeps its name. */}
        <span className="max-[960px]:sr-only">{PRODUCT_NAME}</span>
      </Link>

      <NavLinks className="max-[761px]:hidden" />
      <MenuSheet />

      <div className="flex-1" />

      <PaletteTrigger />

      {frontDoor ? (
        <div
          data-slot="jurisdiction"
          className="min-w-0 shrink max-[761px]:hidden"
        >
          {/* Between 761 and 960 px only the jurisdiction's code shows (its name stays in the
              accessible name); the role select is never cut (BD-shell-11-4, BD-shell-16-3). */}
          <ContextControls compact={narrowBar} />
        </div>
      ) : (
        !hideSwitcher && (
          <div
            data-slot="jurisdiction"
            className="min-w-0 shrink max-[761px]:hidden"
          >
            {/* The live selects, without the "Your access" menu (the avatar menu, shell-12,
                owns Your details, Your access, Help, feedback, appearance and sign out; Leave
                and Request access are on Your access). Only the jurisdiction select (the
                first) gives way, to its code, between 761 and 960 px (`compact`); the role
                select (the last) is never cut. */}
            <ContextSwitcher
              withAccessMenu={false}
              compact={narrowBar}
              className="min-w-0 [&_select:first-of-type]:min-w-14 [&_select:first-of-type]:shrink [&_select:last-of-type]:max-w-none [&_select:last-of-type]:shrink-0"
            />
          </div>
        )
      )}

      {/* Feedback (manageother-7, F-1, P:1568): the icon and the word, as the prototype. Hidden
          from 760 px down (the Menu and the footer carry it there). Between 761 and 960 px (`max-[961px]`:
          Tailwind 4 means width < 961) the word is visually hidden so the bar does not clip (BD-shell-11-4); the name stays
          "Feedback" at every width, so it always starts with what is shown (AC-X6). */}
      {feedbackOn && (
        <button
          type="button"
          data-slot="feedback"
          data-feedback-entry
          title="Feedback"
          onClick={(event) => openFeedback(event.currentTarget)}
          className={cn(
            "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-[color:var(--bn-text-2)] hover:bg-[color:var(--bn-surface-2)] hover:text-[color:var(--bn-text)] max-[761px]:hidden max-[961px]:w-9 max-[961px]:px-0",
            FOCUS_RING
          )}
        >
          <MessageSquareWarning className="size-4" aria-hidden="true" />
          <span className="max-[961px]:sr-only">Feedback</span>
        </button>
      )}

      <div className="shrink-0 max-[761px]:hidden">
        <ThemeToggle variant="shell" />
      </div>
      <DevPersonaPicker className="h-9 shrink-0 px-2.5 text-sm max-[761px]:hidden max-[960px]:[&>span]:sr-only" />

      {/* data-slot="avatar": the account menu (shell-12), at every width. */}
      <AccountMenu hideLinks={hideNavLinks} hideSignOut={hideSwitcher} />
    </header>
  );
}
