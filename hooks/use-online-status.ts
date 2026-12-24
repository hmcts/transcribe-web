"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the browser thinks it is online: `navigator.onLine`, kept current by the `online`
 * and `offline` events (DIAAT-565a). It is a hint, not proof: `navigator.onLine` is true
 * behind a captive portal and on a network with no route to the API, so nothing should be
 * blocked on it. True on the server and until the first client render says otherwise.
 */
function subscribe(onChange: () => void): () => void {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

const getSnapshot = (): boolean =>
  typeof navigator === "undefined" ? true : navigator.onLine !== false;

const getServerSnapshot = (): boolean => true;

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
