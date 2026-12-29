"use client";

import cookieManager from "@hmcts/cookie-manager";
import { useEffect } from "react";
import { CONSENT_COOKIE_NAME } from "@/lib/analytics-consent";

// OBS-3: PostHog and Google Tag Manager are gone. The analytics preference is
// still stored by cookie-manager and read where events are sent
// (lib/analytics-consent, and the telemetry relay on the server), so there is
// nothing to switch on or off here. What it does listen for is the banner's own actions
// (`CookieBannerAction`), to move focus (see `moveFocusAfter`).

/**
 * Where focus goes after a banner action (S-0.7, WCAG 2.4.3). The button just pressed has gone,
 * so focus must not fall to the body.
 * - accept, reject: the confirmation paragraph (an alert, `tabindex="-1"`);
 * - hide: the page's h1 (`tabindex="-1"`, then `focus()`), or the main if the page has none.
 *
 * The library emits the event before it shows the confirmation or hides the banner, so this
 * waits for the click handler to finish (a microtask) before it looks.
 */
export function moveFocusAfter(action: unknown): void {
  queueMicrotask(() => {
    if (action === "accept" || action === "reject") {
      const confirmation = document.querySelector<HTMLElement>(
        `.cookie-banner .cookie-banner-${action}-message [data-cookie-confirmation]`
      );
      confirmation?.focus();
    } else if (action === "hide") {
      const target =
        document.querySelector<HTMLElement>("main h1") ??
        document.querySelector<HTMLElement>("h1") ??
        document.getElementById("main-content");
      if (!target) return;
      if (!target.hasAttribute("tabindex"))
        target.setAttribute("tabindex", "-1");
      target.focus();
    }
  });
}

export function CookieManagerInit() {
  useEffect(() => {
    const token = cookieManager.on("CookieBannerAction", moveFocusAfter);
    cookieManager.init({
      userPreferences: {
        cookieName: CONSENT_COOKIE_NAME,
        cookieExpiry: 365,
        cookieSecure: window.location.protocol === "https:",
      },
      // No analytics cookies are set any more; listed so cookie-manager removes
      // Google Analytics and PostHog (ph_<key>_posthog) cookies left from before
      // when analytics is off.
      cookieManifest: [
        {
          categoryName: "analytics",
          cookies: ["_ga", "_gid", "_gat_UA-", "_gcl_au", "ph_"],
        },
      ],
      additionalOptions: {
        defaultConsent: false,
      },
    });
    return () => cookieManager.off(token);
  }, []);

  return null;
}
