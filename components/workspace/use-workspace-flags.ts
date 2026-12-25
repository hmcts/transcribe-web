"use client";

import { useState } from "react";
import {
  useDecisionTab,
  useDictationEnabled,
  useFlagsRead,
  useHearingWorkspace,
  useRedesignFlag,
} from "@/providers/runtime-flags";

export interface WorkspaceFlags {
  hearingWorkspace: boolean;
  decisionTab: boolean;
  dictationEnabled: boolean;
  /**
   * `hearing_records` (D30): the hearing entity and the durable store of its notes and answers.
   * The API holds it off in production until the retention rule is agreed (D38).
   */
  hearingRecords: boolean;
}

/**
 * The flags the workspace decides by, as the first read of them said, or `null` until there has
 * been one (SD-23). They are then fixed for as long as the page is open: the runtime flags are read
 * again whenever the browser tab becomes visible, and a page that moved or lost its tabs on every
 * flip could end a recording that is under way. (A dictation switched off while the page is open is
 * said by `DictationSwitchedOff`, which reads the live flag.)
 */
export function useWorkspaceFlags(): WorkspaceFlags | null {
  const read = useFlagsRead();
  const live: WorkspaceFlags = {
    hearingWorkspace: useHearingWorkspace(),
    decisionTab: useDecisionTab(),
    dictationEnabled: useDictationEnabled(),
    hearingRecords: useRedesignFlag("hearing_records"),
  };
  const [fixed, setFixed] = useState<WorkspaceFlags | null>(null);
  if (fixed === null && read) setFixed(live);
  return fixed;
}
