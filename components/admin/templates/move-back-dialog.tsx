"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { moveBackText, moveBackTitle } from "@/lib/template-publish";
import type { TemplateStage } from "@/lib/templates-api";

/**
 * Taking a Live template away from judges asks first (DIAAT-563 T-10, prototype line 3709): it
 * names the template and where it goes, and says that hearings already using it keep it (no
 * count: there is no data for one yet, SD-6). Cancel, "Keep it live", takes focus first, so
 * Enter does not move it by accident; Esc closes it and focus returns to Save.
 */
export function MoveBackDialog({
  open,
  onOpenChange,
  name,
  to,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  /** Test or Draft. */
  to: Exclude<TemplateStage, "live">;
  onConfirm: () => void | Promise<void>;
}) {
  const word = to === "test" ? "Test" : "Draft";
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={moveBackTitle(name, to)}
      description={moveBackText(to)}
      cancelLabel="Keep it live"
      confirmLabel={`Move to ${word}`}
      onConfirm={onConfirm}
    />
  );
}
