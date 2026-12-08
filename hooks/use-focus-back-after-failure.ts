import { useCallback, useEffect, useRef } from "react";

/**
 * A control that is disabled while it saves loses keyboard focus in the
 * browser. When the save fails the control is still there for another try, so
 * focus goes back to it once it is enabled again, unless the person has moved
 * somewhere else in the meantime (DIAAT-458).
 *
 * Returns what to call with the control when its save has failed.
 */
export function useFocusBackAfterFailure(
  pending: boolean
): (control: HTMLElement) => void {
  const failed = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const control = failed.current;
    if (pending || !control) return;
    failed.current = null;
    const active = document.activeElement;
    if (control.isConnected && (!active || active === document.body)) {
      control.focus();
    }
  }, [pending]);
  return useCallback((control: HTMLElement) => {
    failed.current = control;
  }, []);
}
