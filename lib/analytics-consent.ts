/**
 * The analytics preference from the cookie banner (@hmcts/cookie-manager), shared
 * by the cookie settings page and `lib/analytics`. The relay checks the same
 * cookie on the server (transcribe-api `runtime/browser_telemetry.py`).
 */

export const CONSENT_COOKIE_NAME = "judicial-transcribe-cookie-preferences";

export type AnalyticsConsent = "on" | "off";

export function readAnalyticsConsent(
  cookies: string = typeof document === "undefined" ? "" : document.cookie
): AnalyticsConsent {
  const match = cookies.match(
    new RegExp(`(?:^|;\\s*)${CONSENT_COOKIE_NAME}=([^;]+)`)
  );
  if (!match) return "off";
  try {
    const prefs = JSON.parse(decodeURIComponent(match[1]));
    return prefs?.analytics === "on" ? "on" : "off";
  } catch {
    return "off";
  }
}

export function hasAnalyticsConsent(): boolean {
  return readAnalyticsConsent() === "on";
}

const CONSENT_COOKIE_EXPIRY_DAYS = 365;

/**
 * Save the analytics choice in the same cookie and format as
 * @hmcts/cookie-manager (`{"analytics":"on"|"off"}`, 365 days, `secure` only on
 * https). The preference is read whenever an analytics event is sent, so it
 * takes effect immediately.
 */
export function writeAnalyticsConsent(value: AnalyticsConsent): void {
  if (typeof document === "undefined") return;
  const expires = new Date();
  expires.setDate(expires.getDate() + CONSENT_COOKIE_EXPIRY_DAYS);
  const secure = window.location.protocol === "https:" ? ";secure" : "";
  // biome-ignore lint/suspicious/noDocumentCookie: synchronous write needed; same as @hmcts/cookie-manager
  document.cookie = `${CONSENT_COOKIE_NAME}=${JSON.stringify({ analytics: value })};expires=${expires.toUTCString()};path=/${secure}`;
}

/** Hide the cookie banner if it is showing (the visitor is choosing on the settings page). */
export function hideCookieBanner(): void {
  if (typeof document === "undefined") return;
  for (const banner of document.querySelectorAll<HTMLElement>(
    ".cookie-banner"
  )) {
    banner.hidden = true;
  }
}
