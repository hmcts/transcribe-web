/**
 * The words on the cookie banner, in one place (BD-content-6-1).
 *
 * TODO(copy owner): the copy owner and the accessibility lead confirm these labels. They say
 * "analytics", not "analytics cookies": BenchNotes sets no analytics cookies today (OBS-3), so
 * the 567 analyst's "Accept analytics cookies / Reject analytics cookies / View cookies" would
 * be untrue. If analytics cookies return, change the strings here and nowhere else. No legal
 * text is written here.
 */
export const COOKIE_BANNER_COPY = {
  regionLabel: "Cookies on BenchNotes",
  heading: "Cookies on BenchNotes",
  essential: "We use some essential cookies to make this service work.",
  analytics:
    "We'd also like to measure how the service is used, so we can make improvements. This does not set any analytics cookies.",
  accept: "Accept analytics",
  reject: "Reject analytics",
  viewSettings: "View cookie settings",
  settingsLinkText: "change your cookie settings",
  hide: "Hide cookie message",
  settingsHref: "/cookies",
} as const;

/** "You've accepted analytics. You can change your cookie settings at any time." */
export function confirmationLead(choice: "accepted" | "rejected"): string {
  return `You've ${choice} analytics. You can`;
}
