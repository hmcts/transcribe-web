"use client";

import { Info } from "lucide-react";
import { DiscardVersionAction } from "@/components/admin/templates/discard-version-dialog";
import { Notice } from "@/components/ui/notice";
import {
  inProgressText,
  inProgressTitle,
  liveLine,
  type VersionState,
} from "@/lib/template-versioning";
import type { AdminTemplate } from "@/lib/templates-api";

/**
 * What the frame says about versions (DIAAT-563 T-13, S-6.11; prototype line 3371), on every
 * step, only under `template_versioning` (the frame passes a state only then):
 *
 * - a version in progress: a blue info notice (`role="status"`) saying which version this is,
 *   where it is, and that judges keep the live one, with **Discard version {n}…**;
 * - a Live template with nothing in progress: a quiet line saying that a save makes the next
 *   version as a draft.
 */
export function VersionNotice({
  template,
  state,
}: {
  template: AdminTemplate;
  state: VersionState;
}) {
  if (state.kind === "in-progress") {
    return (
      <Notice
        variant="blue"
        title={inProgressTitle(state)}
        data-slot="version-notice"
        actions={
          <DiscardVersionAction
            template={template}
            state={state}
            placement="notice"
          />
        }
      >
        {inProgressText(state)}
      </Notice>
    );
  }
  return (
    <p
      data-slot="version-line"
      className="flex items-start gap-2 text-sm text-muted-foreground"
    >
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {liveLine(state)}
    </p>
  );
}
