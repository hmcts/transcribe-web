"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import {
  getHearingRecord,
  HearingRecordsError,
} from "@/lib/hearings/records-api";
import { ROUTES } from "@/lib/routes";
import {
  forgetDraftLink,
  readDraftLink,
  rememberDraftLink,
} from "@/lib/workspace/draft-link";
import type { WorkspaceTab } from "@/lib/workspace/tabs";

/**
 * `/hearing/current` goes to the hearing its draft is linked to (workspace-26, D2, D20): only a link
 * that already exists is followed (nothing here makes one), only with `hearing_records` on, only
 * once the draft has been looked for and the page holds nothing a navigation would lose (a
 * recording, words, answers, or a draft offered for restore), and only once per load. The hearing
 * is asked for first: if it is not the user's, or is gone (404), the page stays; any other failure
 * puts the link back and stays. The link is single-use: it is forgotten as soon as it has been
 * read (or when the page on `current` first holds work), so a later visit to `current`, a
 * brand-new draft with no hearing, is not sent to the old hearing. Without a link, or with a draft
 * that has no hearing yet, the page stays on `current`.
 */
export function useLinkedDraftRedirect({
  enabled,
  settled,
  holdsWork,
  tab,
}: {
  enabled: boolean;
  /** The draft has been looked for. */
  settled: boolean;
  holdsWork: boolean;
  tab: WorkspaceTab;
}): void {
  const router = useRouter();
  const tried = useRef(false);
  // Read when the answer comes back, not when the question was asked: work begun meanwhile stays.
  const holds = useRef(holdsWork);
  holds.current = holdsWork;
  const tabRef = useRef(tab);
  tabRef.current = tab;

  useEffect(() => {
    if (!enabled || !settled || tried.current) return;
    if (holdsWork) {
      // The page on `current` holds work of its own (a new draft): a pointer left from an earlier
      // draft is not this one's, and must not send a later visit away.
      tried.current = true;
      forgetDraftLink();
      return;
    }
    tried.current = true;
    const hearingId = readDraftLink();
    if (!hearingId) return;
    // Single use (BD-workspace-26-4): the pointer belongs to the draft it was written for, and that
    // draft's content has moved into the hearing. Once it has been read it is spent, so a later,
    // brand-new draft on `current` stays on `current`.
    forgetDraftLink();
    getHearingRecord(hearingId).then(
      () => {
        if (!holds.current) {
          router.replace(ROUTES.workspace(hearingId, tabRef.current));
        }
      },
      (error: unknown) => {
        // Not the user's or gone (404): nothing to follow, the link stays spent. Any other
        // failure: the hearing could not be asked for, so the judge's way to it is given back.
        if (!(error instanceof HearingRecordsError && error.status === 404)) {
          rememberDraftLink(hearingId);
        }
      }
    );
  }, [enabled, settled, holdsWork, router]);
}
