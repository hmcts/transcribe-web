"use client";

import { useCallback } from "react";
import { DICTATION_HREF } from "@/lib/navigation";
import { hearingPath, jobPath } from "@/lib/recording/routes";
import { ROUTES, type WorkspaceTab } from "@/lib/routes";
import { useHearingWorkspace } from "@/providers/runtime-flags";

// DIAAT-556, D18: where a link to a hearing, or to starting a dictation, goes. With
// `hearing_workspace` on it is the workspace; off (and until the flags have been read: the hook
// reads the flag's default then) it is the old page, so the links never change with the flag off.
// A link that was drawn before the flags were read, or while the flag was off, still works with
// it on: the old pages send the visitor on (hooks/use-cutover-redirect.ts).

/** The address of a hearing: `/hearing/<id>/<tab>` with the workspace on, else its old page. */
export function hearingHrefFor(
  workspaceOn: boolean,
  hearingId: string,
  tab?: WorkspaceTab
): string {
  return workspaceOn ? hearingPath(hearingId, tab) : jobPath(hearingId);
}

/**
 * The address that starts a dictation: the workspace's draft with the workspace on, else
 * `/record?mode=mic` (`mode=mic` is meaningful to the old page only).
 */
export function dictationHrefFor(workspaceOn: boolean): string {
  return workspaceOn ? ROUTES.workspaceCurrent("notes") : DICTATION_HREF;
}

/** `(hearingId, tab?) => href` for a link to a hearing, following `hearing_workspace`. */
export function useHearingHref(): (
  hearingId: string,
  tab?: WorkspaceTab
) => string {
  const workspaceOn = useHearingWorkspace();
  return useCallback(
    (hearingId, tab) => hearingHrefFor(workspaceOn, hearingId, tab),
    [workspaceOn]
  );
}

/** The address that starts a dictation, following `hearing_workspace`. */
export function useDictationHref(): string {
  return dictationHrefFor(useHearingWorkspace());
}
