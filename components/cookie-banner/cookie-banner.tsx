"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import cn from "@/lib/utils";
import { confirmationLead, COOKIE_BANNER_COPY as copy } from "./copy";

/**
 * The cookie banner (DIAAT-567b, S-0.7), the GOV.UK pattern: at the top of the page, in the
 * document flow, above the header and after the skip link. The layout places it (the
 * `#top-slot` when signed in, a slot of `PublicShell` when signed out).
 *
 * `@hmcts/cookie-manager` drives it through its default class names: it un-hides the banner
 * after hydration if no choice has been made, switches the message for the confirmation on
 * Accept or Reject, hides the banner on Hide, and writes the consent cookie. This component
 * is static markup for it, so everything the library toggles is the `hidden` attribute, which
 * React never re-renders (the props do not change). `CookieManagerInit` moves focus on those
 * actions.
 *
 * `--banner-h` (on `<html>`) is the banner's visible height, 0 while it is hidden or scrolled
 * out of view. The fixed legacy header sits at `top: var(--banner-h)` and `--chrome-top` adds it
 * (app/globals.css), so nothing is hidden behind the header (WCAG 2.4.11).
 */
export const BANNER_HEIGHT_VAR = "--banner-h";

const BUTTON = "border border-transparent";

export function CookieBanner() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const banner = ref.current;
    if (!banner) return;
    const root = document.documentElement;
    let last = "";
    const publish = () => {
      // The banner is at the top of the document, so what is still on screen is its bottom
      // edge, from 0 (gone: hidden, or scrolled past) up to its own height.
      const visible = Math.max(
        0,
        Math.ceil(banner.getBoundingClientRect().bottom)
      );
      const value = `${visible}px`;
      if (value === last) return;
      last = value;
      root.style.setProperty(BANNER_HEIGHT_VAR, value);
    };
    publish();
    // The library un-hides the banner after hydration, and Accept, Reject and Hide change
    // its height: a resize observer sees all of those. Scrolling and a changed window width
    // move the visible part.
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(publish);
    observer?.observe(banner);
    window.addEventListener("scroll", publish, { passive: true });
    window.addEventListener("resize", publish);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", publish);
      window.removeEventListener("resize", publish);
      root.style.removeProperty(BANNER_HEIGHT_VAR);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="cookie-banner border-b border-border bg-muted text-foreground"
      data-nosnippet
      role="region"
      aria-label={copy.regionLabel}
      hidden
    >
      {/* Message */}
      <div className="cookie-banner-message mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-7">
        <div className="min-w-[min(16rem,100%)] flex-1 basis-96">
          <h2 className="mb-1 text-base font-semibold">{copy.heading}</h2>
          <p className="text-sm">
            {copy.essential} {copy.analytics}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button
            type="button"
            size="sm"
            className={cn(BUTTON, "cookie-banner-accept-button")}
          >
            {copy.accept}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="cookie-banner-reject-button"
          >
            {copy.reject}
          </Button>
          <a
            href={copy.settingsHref}
            className="inline-flex min-h-6 items-center text-sm underline underline-offset-4"
          >
            {copy.viewSettings}
          </a>
        </div>
      </div>

      <Confirmation kind="accept" choice="accepted" />
      <Confirmation kind="reject" choice="rejected" />
    </div>
  );
}

/**
 * What the visitor chose, said back to them. It is an alert and takes focus when it appears
 * (`CookieManagerInit`): the button just pressed has gone, so focus must not fall to the body.
 */
function Confirmation({
  kind,
  choice,
}: {
  kind: "accept" | "reject";
  choice: "accepted" | "rejected";
}) {
  return (
    <div
      className={`cookie-banner-${kind}-message mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-7`}
      hidden
    >
      <p
        role="alert"
        tabIndex={-1}
        data-cookie-confirmation=""
        className="min-w-[min(16rem,100%)] flex-1 basis-96 text-sm focus:outline-none"
      >
        {confirmationLead(choice)}{" "}
        <a href={copy.settingsHref} className="underline underline-offset-4">
          {copy.settingsLinkText}
        </a>{" "}
        at any time.
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="cookie-banner-hide-button"
      >
        {copy.hide}
      </Button>
    </div>
  );
}
