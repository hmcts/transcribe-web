"use client";

import { useCallback } from "react";
import { ChangeCaseReference } from "@/components/recording/transcript/change-case-reference";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { holdJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import type { HearingSummary } from "@/lib/recording/types";

const NOT_CHANGED = "The case reference could not be changed. Try again.";

/**
 * "Change case reference" under the header's title (DIAAT-556, S-3.2, D41). The control is the
 * live one (`ChangeCaseReference`, DIAAT-459) with its checks and messages; what is new is where
 * it sits and that Escape cancels.
 *
 * It saves as `HearingDetailView` does: `PATCH /api/hearings/<id>/case-reference`, and the API
 * writes the `hearing.edit` history row (`detail.kind = case_reference`), also when it refuses.
 * The workspace's hearing takes the answer, so the title, the breadcrumb, the page title and the
 * feedback form's label all follow. Offered for a recording hearing and, from `hearing_records`,
 * for a hearing entity, which saves through `PATCH /api/hearing-records/<id>` (D41, workspace-26:
 * one stored reference, the header and the Details "Case number" answer both read and write it; the
 * API records the change in the same history). Not for the live dictation, which has none.
 */
export function HeaderCaseReference() {
  const workspace = useWorkspace();
  const state = workspace?.state ?? null;
  const hearingId = workspace?.hearingId;
  const noteHistoryChange = workspace?.noteHistoryChange;
  const applyHearing = state?.applyHearing;
  const hearingRef = state?.hearingRef;
  const saveEntityReference = workspace?.saveCaseReference;

  const save = useCallback(
    async (caseReference: string) => {
      if (!(hearingId && applyHearing && hearingRef)) return;
      const request = (async () => {
        const response = await recordingFetch(
          apiPath(`/api/hearings/${hearingId}/case-reference`),
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ caseReference }),
          }
        );
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.error ?? NOT_CHANGED);
        // Read the hearing as it is now, not as it was when Save was pressed: a poll or a
        // transcript load may have changed a day meanwhile.
        applyHearing({
          ...hearingRef.current,
          caseReference: (body.hearing as HearingSummary).caseReference,
        });
      })();
      try {
        // A language or jurisdiction switch waits for the change (DIAAT-458).
        await holdJurisdictionSwitch(request);
      } finally {
        // Made or refused, the API recorded it: an open History reads its rows again.
        noteHistoryChange?.();
      }
    },
    [hearingId, applyHearing, hearingRef, noteHistoryChange]
  );

  // A hearing entity (workspace-26): one stored reference, whether or not it holds a recording.
  if (saveEntityReference) {
    return (
      <div data-slot="change-case-reference" className="mt-1">
        <ChangeCaseReference
          caseReference={workspace?.caseReference ?? ""}
          onSave={saveEntityReference}
          variant="workspace"
        />
      </div>
    );
  }
  if (!(state && hearingRef)) return null;
  return (
    <div data-slot="change-case-reference" className="mt-1">
      <ChangeCaseReference
        caseReference={state.hearing.caseReference}
        onSave={save}
        variant="workspace"
      />
    </div>
  );
}
