import { JurisdictionSwitchError } from "@/lib/jurisdiction-switch";

/**
 * Why a jurisdiction or role switch stopped, in words, and what to do about it
 * (DIAAT-551a, shell-16-switcher-role).
 *
 * The six steps of the live guard framework (`lib/jurisdiction-switch.ts`, plus `recording`
 * from the feedback screen recording) keep their live wording exactly; the two reasons the
 * header now shows *before* anything is tried (a dictation that is live, an upload or
 * submission being handled) are added. The old `switchFailedMessage` in
 * `components/access/context-switcher.tsx` calls `switchFailedMessage` here, so the two
 * headers say the same thing.
 */

/** The steps the guard framework refuses at. */
export type SwitchStep = JurisdictionSwitchError["step"];

/** A refusal the header knows before it tries: nothing is sent, nothing changes. */
export type SwitchBlock = "dictation_live" | "busy_upload";

/** The words for the two refusals the header shows up front. */
export const BLOCK_MESSAGES: Record<SwitchBlock, string> = {
  dictation_live: "Pause dictation, then switch.",
  // The live `busy` text: an upload, submission or save still being handled.
  busy_upload:
    "Wait for what you are submitting, uploading or saving to finish, then switch.",
};

/** The live words for each step. `where` names the context the person is still in. */
export function stepMessage(step: SwitchStep, where: string): string {
  switch (step) {
    case "busy":
      return BLOCK_MESSAGES.busy_upload;
    case "unsaved_changes":
      return "Save or discard your changes, then switch.";
    case "recording":
      return "Stop or discard your screen recording, then switch.";
    case "dictating":
      return BLOCK_MESSAGES.dictation_live;
    case "restore_pending":
      return "Restore or discard the unsaved work found from earlier, then switch.";
    case "switch":
      return `Your work is saved, but the change did not work, so you are still working in ${where}. Try again.`;
    default:
      return `Your work could not be saved, so you are still working in ${where}. Try again.`;
  }
}

/** Why a switch stopped, from whatever was thrown (anything but a guard refusal is a failed save). */
export function switchFailedMessage(error: unknown, where: string): string {
  const step = error instanceof JurisdictionSwitchError ? error.step : "save";
  return stepMessage(step, where);
}

/**
 * What stops a switch before it starts: a dictation that is live (a mode chosen or audio
 * running) or an upload or submission being processed (DIAAT-332). Null when nothing does.
 * Dictation wins, because pausing it is the action; the upload has nothing to pause.
 */
export function switchBlockFor(state: {
  isRecording: boolean;
  selectedRecordingMode: unknown;
  isProcessingTranscription: boolean;
}): SwitchBlock | null {
  if (state.isRecording || state.selectedRecordingMode) return "dictation_live";
  if (state.isProcessingTranscription) return "busy_upload";
  return null;
}
