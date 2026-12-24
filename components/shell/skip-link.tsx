"use client";

import type React from "react";

export const MAIN_CONTENT_ID = "main-content";

/**
 * The one "Skip to main content" link (S-0.2, WCAG 2.4.1): the first thing in the body, so the
 * first Tab stop on every signed-in page and on the screens drawn before a context exists.
 * Hidden until it has focus, then shown at the top left.
 *
 * A plain hash link does not always move focus in the App Router, so activating it focuses
 * `#main-content` itself and scrolls it into view. Without script, or if the page has no main
 * yet, the hash link still jumps.
 *
 * Colours are the live shadcn variables, not `--bn-*`: those exist only under `.bn`, and
 * this fix is not behind the redesign flag.
 */
export function SkipLink(): React.JSX.Element {
  const onClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const main = document.getElementById(MAIN_CONTENT_ID);
    if (!main) return;
    event.preventDefault();
    main.focus();
    main.scrollIntoView?.();
  };

  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={onClick}
      data-bn-plain=""
      className="sr-only bg-foreground font-semibold text-background no-underline focus:not-sr-only focus:fixed focus:left-3 focus:top-[10px] focus:z-[100] focus:rounded-[7px] focus:px-[14px] focus:py-[10px]"
    >
      Skip to main content
    </a>
  );
}
