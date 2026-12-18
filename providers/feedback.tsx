"use client";

import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type FeedbackAbout,
  FeedbackDialog,
} from "@/components/feedback/feedback-dialog";
import { watchFailedCalls } from "@/lib/feedback/failed-calls";
import {
  pageDetailsNow,
  type TechnicalDetails,
} from "@/lib/feedback/technical-details";
import { useFeedbackReports } from "@/providers/runtime-flags";

/**
 * Feedback from inside BenchNotes (DIAAT-461): the one form, mounted here so
 * that neither a page changing its layout nor moving to another page while the
 * screen is recorded resets it, and what the page shown is about. While the
 * flag `feedback_reports` is off no link to the form is shown and no call is
 * watched; a form, recording or report under way when it goes off stays.
 */

export type { FeedbackAbout };

interface FeedbackValue {
  /** Whether a report can be sent: the links to the form show only then. */
  enabled: boolean;
  /** Open the form. Focus goes back to `returnTo`, or to what had it, when it closes. */
  openFeedback: (returnTo?: HTMLElement | null) => void;
  setAbout: (about: FeedbackAbout | null) => void;
  /** The page's details now, as the form takes them, for a report sent from elsewhere (DIAAT-537). */
  pageDetails: () => TechnicalDetails;
}

const OFF: FeedbackValue = {
  enabled: false,
  openFeedback: () => undefined,
  setAbout: () => undefined,
  pageDetails: () => pageDetailsNow(null),
};

const FeedbackContext = createContext<FeedbackValue>(OFF);

// Shown, and not behind another dialog. Where `checkVisibility` is missing
// (older browsers, jsdom), taken as shown.
function isShown(element: HTMLElement | null): element is HTMLElement {
  return (
    element !== null &&
    element !== document.body &&
    element.isConnected &&
    !element.closest('[aria-hidden="true"]') &&
    (element.checkVisibility?.() ?? true)
  );
}

export function FeedbackProvider({
  children,
  webVersion,
}: {
  children: React.ReactNode;
  webVersion: string | null;
}) {
  const enabled = useFeedbackReports();
  const [open, setOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [about, setAbout] = useState<FeedbackAbout | null>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => (enabled ? watchFailedCalls() : undefined), [enabled]);

  const openFeedback = useCallback((target?: HTMLElement | null) => {
    const focused = document.activeElement;
    returnTo.current =
      target ?? (focused instanceof HTMLElement ? focused : null);
    setOpen(true);
  }, []);

  // Radix gives focus back to a dialog's trigger, and this one has none. If what
  // opened the form has gone or been hidden since, the first way in that takes it.
  const focusOpener = useCallback((event: Event) => {
    const opener = returnTo.current;
    returnTo.current = null;
    const candidates = [
      opener,
      ...document.querySelectorAll<HTMLElement>("[data-feedback-entry]"),
    ].filter(isShown);
    for (const candidate of candidates) {
      candidate.focus();
      if (document.activeElement === candidate) {
        event.preventDefault();
        return;
      }
    }
  }, []);
  const pageDetails = useCallback(
    () => pageDetailsNow(webVersion),
    [webVersion]
  );
  const value = useMemo<FeedbackValue>(
    () => ({ enabled, openFeedback, setAbout, pageDetails }),
    [enabled, openFeedback, pageDetails]
  );

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      {/* Switched off, it stays while open or holding anything: a recording, a report being sent, or what was written. */}
      {(enabled || open || holding) && (
        <FeedbackDialog
          open={open}
          onOpenChange={setOpen}
          onHoldingChange={setHolding}
          onCloseAutoFocus={focusOpener}
          about={about}
          webVersion={webVersion}
        />
      )}
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackValue {
  return useContext(FeedbackContext);
}

/** Say which hearing the page is about while it is shown: the form sends it with the page's details. */
export function useFeedbackAbout(about: FeedbackAbout | null): void {
  const { setAbout } = useFeedback();
  const hearingId = about?.hearingId;
  const dayId = about?.dayId ?? null;
  const label = about?.label;
  useEffect(() => {
    if (!hearingId || !label) return;
    setAbout({ hearingId, dayId, label });
    return () => setAbout(null);
  }, [setAbout, hearingId, dayId, label]);
}
