"use client";

import { useCallback, useState } from "react";
import { describeAssignment } from "@/components/access/choose-context";
import type { Assignment } from "@/lib/access/types";
import {
  BLOCK_MESSAGES,
  type SwitchBlock,
  switchBlockFor,
  switchFailedMessage,
} from "@/lib/shell/switch-reasons";
import toast from "@/lib/toast";
import { useAccess } from "@/providers/access";
import { useTranscripts } from "@/providers/transcripts";

/** One toast at a time for each kind, so pressing again replaces the message and does not stack. */
const FAILED_TOAST = "context-switch-failed";
const BLOCKED_TOAST = "context-switch-blocked";

/** The state the header's two controls share while a switch is under way. */
export interface ContextSwitch {
  /** True from the choice until the tab reloads (or the switch fails). */
  switching: boolean;
  /**
   * The words of the last failed switch, until the next choice. `ContextControls` puts them on
   * the page as well as in the toast, which stays until dismissed (D24, BD-shell-16-3).
   */
  failure: string | null;
  /** Work as `target`: saves first, reloads the tab, and on a refusal stays and says why. */
  choose: (target: Assignment) => void;
}

/**
 * Switch the session's context from the header (the save-first guard, the reload and the 409
 * handling stay in `AccessProvider.switchContext`). A refusal or failure is shown as an error
 * toast, which does not auto-dismiss (D24), and as a line on the page (`failure`), and the tab
 * stays where it was.
 */
export function useContextSwitch(): ContextSwitch {
  const { active, switchContext } = useAccess();
  const [switching, setSwitching] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const choose = useCallback(
    (target: Assignment) => {
      if (switching) return;
      const here = active ? describeAssignment(active) : null;
      const where = here ? `${here.where}: ${here.as}` : "this context";
      setSwitching(true);
      setFailure(null);
      switchContext(target).catch((error: unknown) => {
        const words = switchFailedMessage(error, where);
        setFailure(words);
        toast.error(words, { id: FAILED_TOAST });
        setSwitching(false);
      });
      // On success the tab is reloading: it stays busy, so a second change cannot race it.
    },
    [active, switching, switchContext]
  );

  return { switching, failure, choose };
}

/**
 * What stops a switch before it starts, and how to say so (551a: the control stays in place,
 * is `aria-disabled`, and a message names the reason and the action; it is not silently
 * disabled and it is not hidden). `reason` is the words, or null when nothing stops a switch.
 */
export function useSwitchBlock(): {
  block: SwitchBlock | null;
  reason: string | null;
  /** Show the reason now (the person tried to switch). */
  announce: () => void;
} {
  const { isRecording, selectedRecordingMode, isProcessingTranscription } =
    useTranscripts();
  const block = switchBlockFor({
    isRecording,
    selectedRecordingMode,
    isProcessingTranscription,
  });
  const reason = block ? BLOCK_MESSAGES[block] : null;
  const announce = useCallback(() => {
    if (reason) toast.warning(reason, { id: BLOCKED_TOAST });
  }, [reason]);
  return { block, reason, announce };
}
