"use client";

import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * Whether New hearing is on: `redesign_new_hearing` and `hearing_records` and `hearing_workspace`
 * (the rule is in `lib/hearings/new-hearing-flags.ts`).
 */
export function useNewHearingOn(): boolean {
  const page = useRedesignFlag("redesign_new_hearing");
  const records = useRedesignFlag("hearing_records");
  const workspace = useRedesignFlag("hearing_workspace");
  return page && records && workspace;
}
