import { isPathActive } from "@/lib/navigation";

/**
 * Which pages open without the usual gates (D26, DIAAT-567).
 *
 * Pure functions on a path, so the proxy, the client providers and the tests
 * all read the same lists. Other areas add their pages here (`/signed-out` is here).
 *
 * There are three lists, and they are different on purpose:
 *
 *  - PUBLIC_CONTENT_PAGES: open with no session at all. Everything else is
 *    behind the login gate (proxy.ts).
 *  - NO_CONTEXT_PAGES: open to someone who is signed in but is not in a
 *    working context yet (no role, or has not chosen where to work). The
 *    access provider renders these in the normal layout instead of its
 *    choose or no-access screen. `/help` is here, not in the list above.
 *  - NO_MATERIAL_PAGES: pages that do not wait for the tab's jurisdiction
 *    material. `/help` is not here: its topics read `hasHearingRecordings`,
 *    wording and flags from that material, so it must wait for it.
 */

/** Open signed out. `/help` is deliberately not here (D26 does not list it). */
export const PUBLIC_CONTENT_PAGES: readonly string[] = [
  "/privacy",
  "/cookies",
  "/accessibility",
  // Where sign-out lands (shell-20-signed-out). The logout route has just deleted the session
  // cookie, so the proxy marks it signed out and the public shell wraps it. NO_CONTEXT_PAGES and
  // NO_MATERIAL_PAGES spread this list, so it is in all three (a dev-login run never sets
  // `x-signed-out` and reads the second).
  "/signed-out",
];

/** Open to a signed-in user with no working context. */
export const NO_CONTEXT_PAGES: readonly string[] = [
  ...PUBLIC_CONTENT_PAGES,
  "/help",
  "/coming-soon",
];

/** Do not wait for a jurisdiction's material: the no-context pages bar Help. */
export const NO_MATERIAL_PAGES: readonly string[] = [
  ...NO_CONTEXT_PAGES.filter((page) => page !== "/help"),
  // The admin area manages users and jurisdictions by permission, so it opens
  // with or without a jurisdiction. Its legal wording tab is the exception
  // (DIAAT-342): it edits the tab's jurisdiction, so it waits for it itself.
  "/admin",
  // DIAAT-564: the same for Manage (`redesign_manage`); Templates and Content lists wait
  // for the jurisdiction themselves.
  "/manage",
];

// Segment-aware, as isPathActive: "/cookies/x" is the page, "/cookiesx" is not.
function matches(pathname: string | null, pages: readonly string[]): boolean {
  return pages.some((page) => isPathActive(pathname, page));
}

/** A page anyone may read without signing in. */
export function isPublicContentPage(pathname: string | null): boolean {
  return matches(pathname, PUBLIC_CONTENT_PAGES);
}

/** A page a signed-in user with no working context may read. */
export function isNoContextPage(pathname: string | null): boolean {
  return matches(pathname, NO_CONTEXT_PAGES);
}

/** A page that renders without the tab's jurisdiction material. */
export function isNoMaterialPage(pathname: string | null): boolean {
  return matches(pathname, NO_MATERIAL_PAGES);
}
