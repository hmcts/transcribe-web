/**
 * What this tab knows about its session, for the one decision the shared API client has to
 * make on a 401 (DIAAT-565a, BD-shell-19-2).
 *
 * A 401 means the session has ended. Before the tab has ever heard who the user is
 * (`established` is false) there is nothing on the page to lose, so the client sends the
 * browser to sign in at once, as it always did. After that the page may hold unsaved work
 * (a draft, a half-filled form): a hard navigation would throw it away. When something on
 * the page can show "You've been signed out" (`handled`), the client leaves the page where
 * it is and the banner says what happened.
 *
 * Module state, not React state: `lib/api-client.ts` is not a component. `handled` follows
 * the `redesign_shell` flag (set by `StatusBanners`), so with the flag off a 401 still
 * redirects exactly as before.
 */

let established = false;
let handled = false;

/** `me` has loaded once in this tab: the user was signed in. */
export function markSessionEstablished(): void {
  established = true;
}

export function isSessionEstablished(): boolean {
  return established;
}

/** Whether something on the page shows the signed-out banner (so a 401 need not navigate). */
export function setSessionEndHandled(on: boolean): void {
  handled = on;
}

/** Whether the signed-out banner can show now (`StatusBanners` is mounted with the flag on). */
export function isSessionEndHandled(): boolean {
  return handled;
}

/** True when a 401 must not navigate: the tab was signed in and the banner is there. */
export function shouldHoldSessionEnd(): boolean {
  return established && handled;
}

/** For tests. */
export function resetSessionState(): void {
  established = false;
  handled = false;
}
