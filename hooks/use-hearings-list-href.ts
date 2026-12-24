"use client";

import { DECISIONS_HREF } from "@/lib/navigation";
import { RECORDING_HOME } from "@/lib/recording/routes";
import { ROUTES } from "@/lib/routes";
import type { WorkspaceSubject } from "@/lib/workspace/tabs";
import { useRedesignFlag } from "@/providers/runtime-flags";

// DIAAT-547, D18: where the workspace's "Hearings" links go (the breadcrumb, the page after a
// delete). With `redesign_hearings` on it is the redesigned list. Off, a dictation-only judge on
// the live draft (`/hearing/current`) has no `recording.own`, so `/recording` is a dead end for
// them: they go to the dictation home page. Everyone else goes to `/recording`, as before.

/** The Hearings list for `subject`, given whether `redesign_hearings` is on. */
export function hearingsListHrefFor(
  redesignHearings: boolean,
  subject: WorkspaceSubject
): string {
  if (redesignHearings) return ROUTES.hearings;
  return subject === "current" ? DECISIONS_HREF : RECORDING_HOME;
}

/**
 * Where "upload again" / "add a recording" goes: Add a recording with `redesign_add_recording`
 * on, else the old upload page (`/recording`).
 */
export function uploadAgainHrefFor(redesignAddRecording: boolean): string {
  return redesignAddRecording ? ROUTES.addRecording : RECORDING_HOME;
}

/** The Hearings list a workspace link goes to, following `redesign_hearings`. */
export function useHearingsListHref(subject: WorkspaceSubject): string {
  return hearingsListHrefFor(useRedesignFlag("redesign_hearings"), subject);
}

/** Where Upload again / Add a recording goes, following `redesign_add_recording`. */
export function useUploadAgainHref(): string {
  return uploadAgainHrefFor(useRedesignFlag("redesign_add_recording"));
}
