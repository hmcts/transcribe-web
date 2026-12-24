"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import {
  JurisdictionSwitchError,
  onBeforeJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { WORKSPACE_BASE } from "@/lib/routes";

/** Every address of the live dictation: moving inside it never asks (SD-22). */
const CURRENT_HEARING = `${WORKSPACE_BASE}/current`;

/**
 * How long "Pause and leave" waits before it goes. The speech service finalises the last
 * utterance a moment after a pause, and the page saves what arrives in the two seconds after
 * (`lateFinalisationWindowRef` in `use-dictation.tsx`); leaving sooner would unmount the page and
 * could lose those last words.
 */
export const PAUSE_SETTLE_MS = 2200;

const LEAVE_MESSAGE =
  "You are still recording. Pause and leave? Everything up to now is saved, and you can carry on later.";

/** A link inside the hearing being dictated (`/hearing/current/...`): the tabs and the sections. */
export function staysInCurrentHearing(to: URL): boolean {
  return (
    to.pathname === CURRENT_HEARING ||
    to.pathname.startsWith(`${CURRENT_HEARING}/`)
  );
}

type Asking =
  | { kind: "link"; href: string }
  | {
      kind: "switch";
      resolve: () => void;
      reject: (error: Error) => void;
    };

/**
 * The leave guard of the dictation dock (S-3.12, prototype lines 2845-2857).
 *
 * While recording, a link in the app that leaves `/hearing/current/*`, and a jurisdiction switch,
 * ask first: "You're still recording", "Keep recording" or "Pause and leave". The tabs of the same
 * hearing and its sections never ask. Back and Forward and closing the tab keep the guards they
 * have (the browser's prompt in `providers/transcripts.tsx` and `use-dictation.tsx`): a named
 * dialog cannot answer a popstate or unload synchronously.
 *
 * `pause` stops the recording. Render `dialog` once, anywhere.
 */
export function useRecordingLeaveGuard({
  isRecordingActive,
  pause,
}: {
  isRecordingActive: boolean;
  pause: () => void;
}): { dialog: React.ReactNode } {
  const router = useRouter();
  const [asking, setAsking] = useState<Asking | null>(null);
  // Where focus was when the question came, to put it back on "Keep recording": a Radix dialog
  // given no trigger of its own has nowhere to return focus to.
  const opener = useRef<Element | null>(null);
  const refocus = useRef(false);
  const open = useCallback((answer: Asking) => {
    opener.current = document.activeElement;
    setAsking(answer);
  }, []);
  // The switch handler outlives a render: it must judge the recording as it is when asked.
  const recording = useRef(isRecordingActive);
  recording.current = isRecordingActive;

  useLeaveGuard(isRecordingActive, LEAVE_MESSAGE, {
    // Back and Forward are guarded by the transcripts provider while recording.
    history: false,
    allow: staysInCurrentHearing,
    ask: (href) => open({ kind: "link", href }),
  });

  // A jurisdiction switch reloads the tab: with a recording under way, the judge is asked, and
  // keeping the recording stops the switch (with the words "Pause dictation, then switch.").
  useEffect(
    () =>
      onBeforeJurisdictionSwitch(
        () =>
          new Promise<void>((resolve, reject) => {
            if (!recording.current) {
              resolve();
              return;
            }
            open({ kind: "switch", resolve, reject });
          })
      ),
    [open]
  );

  // Gone while the dialog was open (an unmount): a switch waiting for an answer is let go.
  const askingRef = useRef<Asking | null>(null);
  askingRef.current = asking;
  useEffect(
    () => () => {
      const waiting = askingRef.current;
      if (waiting?.kind === "switch") {
        waiting.reject(new JurisdictionSwitchError("dictating"));
      }
    },
    []
  );

  const keep = useCallback(() => {
    const current = askingRef.current;
    if (current?.kind === "switch") {
      current.reject(new JurisdictionSwitchError("dictating"));
    }
    refocus.current = true;
    setAsking(null);
  }, []);

  // Keep recording (or Escape): focus goes back to what asked, once the dialog is closed.
  useEffect(() => {
    if (asking !== null || !refocus.current) return;
    refocus.current = false;
    const target = opener.current;
    opener.current = null;
    if (target instanceof HTMLElement && target.isConnected) target.focus();
  }, [asking]);

  const leave = useCallback(async () => {
    const answer = asking;
    if (!answer) return;
    pause();
    await new Promise((done) => setTimeout(done, PAUSE_SETTLE_MS));
    if (answer.kind === "switch") {
      answer.resolve();
    } else {
      router.push(answer.href);
    }
    setAsking(null);
  }, [asking, pause, router]);

  const dialog = (
    <ConfirmDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) keep();
      }}
      title="You're still recording"
      description={
        asking?.kind === "switch"
          ? "Pause before you change jurisdiction. Everything up to now is saved."
          : "Pause and leave? Everything up to now is saved, and you can carry on later."
      }
      cancelLabel="Keep recording"
      confirmLabel={
        asking?.kind === "switch" ? "Pause and switch" : "Pause and leave"
      }
      onConfirm={leave}
    />
  );

  return { dialog };
}
