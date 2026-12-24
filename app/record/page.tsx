"use client";

import { DictationWorkspace } from "@/components/workspace/dictation/dictation-workspace";

/**
 * The dictation page. Its body and state live in `DictationWorkspace`, which the hearing
 * workspace mounts too (`/hearing/current`); this keeps the address and the import that the
 * record-page suites use.
 */
export default function RecordPage() {
  return <DictationWorkspace layout="legacy" />;
}
