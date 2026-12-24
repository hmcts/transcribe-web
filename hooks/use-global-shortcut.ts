import { useEffect, useRef } from "react";

// DIAAT-550c (shell-14): a modifier-plus-key shortcut for the whole page. It is a modifier
// shortcut on purpose (AC-X5, WCAG 2.1.4): no single-key shortcut anywhere.

/**
 * Every open modal on the page: Radix dialogs and sheets, alert dialogs, anything `aria-modal`,
 * and a native `<dialog open>`. One selector for the shortcut and for `RouteFocus`, so they
 * cannot drift.
 */
export const OPEN_MODAL =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [aria-modal="true"], dialog[open]';

/**
 * Whether a modal other than `except` is open. The feedback dialog does not say whether it is
 * open (`useFeedback()` exposes only `enabled`, `openFeedback` and `setAbout`), so it is found
 * the same way as any other modal: an open Radix dialog, or an `aria-modal` element, in the
 * document.
 */
export function isOtherModalOpen(except?: Element | null): boolean {
  if (typeof document === "undefined") return false;
  return Array.from(document.querySelectorAll(OPEN_MODAL)).some(
    (element) => !except?.contains(element) && element !== except
  );
}

export interface GlobalShortcutOptions {
  /** The key, case-insensitive ("k"). */
  key: string;
  /** Called on a match; the browser's own action is already prevented. */
  onTrigger: () => void;
  /** Off, the listener is removed and the browser's own shortcut is left alone. */
  enabled?: boolean;
  /** Return true to ignore this press (and leave the browser's own action alone). */
  ignore?: (event: KeyboardEvent) => boolean;
}

/**
 * Ctrl or Cmd plus `key`, with no Shift or Alt (Alt+number is the workspace's). The press is
 * `preventDefault`ed only when it is acted on. Holding the keys down does not repeat it.
 */
export function useGlobalShortcut({
  key,
  onTrigger,
  enabled = true,
  ignore,
}: GlobalShortcutOptions): void {
  const latest = useRef({ onTrigger, ignore });
  latest.current = { onTrigger, ignore };

  useEffect(() => {
    if (!enabled) return;
    const wanted = key.toLowerCase();
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return;
      }
      if (event.key.toLowerCase() !== wanted) return;
      if (latest.current.ignore?.(event)) return;
      event.preventDefault();
      if (event.repeat) return;
      latest.current.onTrigger();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [key, enabled]);
}
