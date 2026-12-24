"use client";

import Link from "next/link";
import type React from "react";
import { usePublication } from "@/components/layout/publication-context";
import { useFeedback } from "@/providers/feedback";

/**
 * The support links at the foot of every page (DIAAT-550b, S-0.2, D26).
 *
 * Signed in, in order: Help, Give feedback (only while reports from inside BenchNotes are
 * switched on), Accessibility statement (only when it may be linked, D16), Cookies, Privacy,
 * the copyright line. `signedOut` (the public pages, before sign-in) leaves out Help, which is
 * behind sign-in, and Give feedback, which needs a signed-in user: Cookies, Privacy, the
 * statement when visible, and the copyright.
 *
 * Whether the statement is linked comes from `usePublication()`. The server reads it per
 * request (`lib/content/publication.ts`, server-only) and `app/layout.tsx` provides it, so
 * this client component never reads `process.env`. With no provider the answer is "no": it
 * fails closed.
 *
 * Every link goes to a page that exists in `lib/page-routes.ts` (a test holds this).
 *
 * The fixed full-viewport pages (/record, /admin, /speech-demo) cover this footer, so Help is
 * also in the account menu (shell-12) for WCAG 3.2.6 (consistent help).
 *
 * Bottom padding grows by the dictation dock's height (`--dock-h`, set on <html> by
 * `useDockHeight` while a dock is on the page, unset otherwise) and by the status banner stack's
 * height (`--banner-bottom-h`, DIAAT-565a) so nothing hides the footer.
 *
 * Colours are the live variables (`border-border`, `text-muted-foreground`), which the
 * redesign tokens remap under `.bn`: this renders correctly with the flag off too (public
 * pages, which have no flag, use it).
 */

const LINK =
  "inline-flex min-h-6 items-center rounded-sm text-muted-foreground underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

// Its own component so the signed-out footer never touches the feedback context.
function FeedbackItem(): React.JSX.Element | null {
  const { enabled, openFeedback } = useFeedback();
  if (!enabled) return null;
  // The slot manageother-7 builds on: the entry point is master's `openFeedback`.
  return (
    <li data-slot="feedback">
      <button
        type="button"
        data-feedback-entry
        onClick={(event) => openFeedback(event.currentTarget)}
        className={`${LINK} cursor-pointer border-0 bg-transparent p-0`}
      >
        Give feedback
      </button>
    </li>
  );
}

export function AppFooter({
  signedOut = false,
}: {
  signedOut?: boolean;
}): React.JSX.Element {
  const { accessibilityVisible } = usePublication();

  return (
    <footer
      aria-label="Support links"
      data-slot="app-footer"
      className="border-t border-border pr-[calc(14px+var(--ask-w,0px))] min-[761px]:pr-[calc(28px+var(--ask-w,0px))] px-[14px] pt-[18px] pb-[calc(18px+var(--dock-h,0px)+var(--banner-bottom-h,0px))] text-[13px] text-muted-foreground min-[761px]:px-7 min-[761px]:pt-[22px] min-[761px]:pb-[calc(22px+var(--dock-h,0px)+var(--banner-bottom-h,0px))]"
    >
      <ul className="flex flex-wrap items-center gap-5">
        {!signedOut && (
          <li>
            <Link href="/help" className={LINK}>
              Help
            </Link>
          </li>
        )}
        {!signedOut && <FeedbackItem />}
        {accessibilityVisible && (
          <li>
            <Link href="/accessibility" className={LINK}>
              Accessibility statement
            </Link>
          </li>
        )}
        <li>
          <Link href="/cookies" className={LINK}>
            Cookies
          </Link>
        </li>
        <li>
          <Link href="/privacy" className={LINK}>
            Privacy
          </Link>
        </li>
        <li>&copy; Crown copyright</li>
      </ul>
    </footer>
  );
}
