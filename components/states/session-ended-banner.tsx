"use client";

import type React from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

/**
 * "You've been signed out" while working (DIAAT-565a, P:4777): the session ended under a tab
 * that has been in use, so nothing on this page can be saved. A red `Notice` (`role="alert"`),
 * persistent. The person signs in again in a new tab, so what is on this page is not thrown
 * away by a navigation, then comes back (the tab notices it is visible again and checks).
 *
 * It does not say that anything is kept: whether a draft is restored on return depends on the
 * page, and the ticket marks the claim to be confirmed (D39). A page with something more
 * specific to say passes `message` (the Notes unit does).
 *
 * TODO(design review): the wording is reworded from the prototype's; the design owner and the
 * accessibility lead confirm it (shell spec Section 5, item 9).
 */
export const SIGN_IN_AGAIN_HREF = "/auth/login?returnTo=%2F";

export const SESSION_ENDED_DEFAULT_MESSAGE =
  "Changes on this page aren’t being saved. Sign in again in a new tab, then come back.";

export function SessionEndedBanner({
  message = SESSION_ENDED_DEFAULT_MESSAGE,
}: {
  /** What is and is not happening to this page's work, after "You've been signed out." */
  message?: React.ReactNode;
}) {
  return (
    <Notice
      variant="red"
      data-testid="session-ended-banner"
      title="You’ve been signed out."
      actions={
        <Button asChild size="sm">
          <a href={SIGN_IN_AGAIN_HREF} target="_blank" rel="noopener">
            Sign in again <span className="sr-only">(opens in a new tab)</span>
          </a>
        </Button>
      }
    >
      {message}
    </Notice>
  );
}
