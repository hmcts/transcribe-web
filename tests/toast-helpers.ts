import { act } from "@testing-library/react";
import { afterAll, afterEach, vi } from "vitest";

import { toastStore } from "@/lib/toast";

/**
 * Keeps one test's toasts out of the next.
 *
 * The toast store (`lib/toast.ts`) is module-wide, like the sonner one it replaced, so a
 * toast a test leaves behind (the restored-draft offer never expires) would be rendered
 * by the next test's `<ToastHost />`. Each test starts with an empty store, and the file
 * ends once the host's two regions hold no toast. The host clears its expiry timers when
 * a toast leaves, so there is no late timer to outlive the test environment (the reason
 * the sonner version waited 300 ms); the name is kept for the files that call it.
 */
export function waitForToastsToGo() {
  afterEach(() => {
    act(() => {
      toastStore.reset();
    });
  });
  afterAll(async () => {
    vi.useRealTimers();
    await vi.waitFor(() => {
      if (toastStore.getSnapshot().length > 0) throw new Error("toasts remain");
      if (document.querySelector("#toasts [data-toast]")) {
        throw new Error("a toast is still rendered");
      }
    });
  });
}
