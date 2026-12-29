"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPendingRequests } from "@/lib/admin-access-requests-api";
import { useAccess } from "@/providers/access";

/**
 * The window event that says "the list of waiting access requests changed" (one was decided).
 * The Approvals screen fires it after a decision; the count beside Manage listens for it.
 */
export const REQUESTS_CHANGED_EVENT = "manage:requests-changed";

/** Tell every count on the page to read again. Safe to call from any client code. */
export function notifyRequestsChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(REQUESTS_CHANGED_EVENT));
}

// Two navigation lists can be on the page at once (the bar and the open Menu). They ask for the
// same number, so a read that is already under way is shared rather than repeated. It is shared
// only within one working context (jurisdiction and role): the count is the caller's requests in
// that context, so a read begun for another context is not an answer to this one.
let inFlight: { key: string; promise: Promise<number> } | null = null;

function readCount(key: string): Promise<number> {
  if (inFlight?.key !== key) {
    const promise: Promise<number> = fetchPendingRequests()
      .then((requests) => requests.length)
      .finally(() => {
        if (inFlight?.promise === promise) inFlight = null;
      });
    inFlight = { key, promise };
  }
  return inFlight.promise;
}

/**
 * How many access requests are waiting for the caller's decision (S-6.1, "pending requests: the
 * count appears on Manage in the top bar"), or `null` when there is nothing to show.
 *
 * - Only for a caller who has `access.approve`. For anyone else nothing is requested and the
 *   answer is `null`; the API is never called.
 * - The count is the number of requests the API returns for the caller's jurisdictions.
 * - It is read when the component mounts, when the tab becomes visible again, when the working
 *   context changes, and when `manage:requests-changed` fires. There is no timer (AC-X12).
 * - A failed read keeps the last number, or `null` if there was none: the header never shows an
 *   error for this.
 *
 * `enabled: false` is for a caller that has the number from elsewhere: the hook then asks for
 * nothing and returns `null`.
 */
export function usePendingRequestCount({
  enabled = true,
}: {
  enabled?: boolean;
} = {}): number | null {
  const { can, active } = useAccess();
  const allowed = enabled && can("access.approve");
  const [count, setCount] = useState<number | null>(null);
  // Only the latest read may set the number, and nothing may set it after unmount or after the
  // caller stopped being allowed.
  const latest = useRef(0);
  const contextKey = `${active?.jurisdiction?.code ?? ""}/${active?.role ?? ""}`;

  const refresh = useCallback(() => {
    const mine = ++latest.current;
    readCount(contextKey).then(
      (n) => {
        if (latest.current === mine) setCount(n);
      },
      () => {
        // Keep what was shown. No error in the header.
      }
    );
  }, [contextKey]);

  useEffect(() => {
    // A new context (or a caller no longer allowed) starts with no number: the one on show
    // belongs to the context before, and a failed read must not keep it.
    setCount(null);
    if (!allowed) {
      latest.current++;
      return;
    }
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(REQUESTS_CHANGED_EVENT, refresh);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(REQUESTS_CHANGED_EVENT, refresh);
    };
  }, [allowed, refresh]);

  return allowed ? count : null;
}
