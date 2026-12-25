"use client";

import { useCallback } from "react";
import { ROUTES } from "@/lib/routes";
import { useRuntimeFlags } from "@/providers/runtime-flags";

/** Where the redesign switch is while the redesign is off: the Feature flags tab of the live Admin page. */
export const ADMIN_FLAGS_HREF = `${ROUTES.admin}?tab=feature-flags`;

/** Where it is while the redesign is on: the Feature flags page of Manage. */
export const MANAGE_FLAGS_HREF = `${ROUTES.manage}/flags`;

/**
 * What to do after the redesign switch was saved (DIAAT-547), so nobody is locked out of the switch.
 *
 * The Manage pages exist only while the redesign is on and the Admin tabs only while it is off, and
 * the switch is on both, so a change takes the person to the page where the switch now is.
 *
 * This does not navigate. It pins the saved value (`pinRedesign`), so every screen reads it even if the
 * API, which may be another replica for a few seconds, still answers the old one, and reads the flags
 * again. The gate around the page then sees the new value and makes the one move, with its message:
 *
 *  - turned OFF on Manage: `ManageFlagGate`, to the Feature flags tab of Admin;
 *  - turned ON in Admin: `AdminToManage`, to the Feature flags page of Manage;
 *  - turned the other way on the same page (the page was showing a stale state): neither, so it stays.
 *
 * A second navigation from here would race the gate's, and the later one wins.
 * Call it only after the save succeeded: a failed save stays where it is and says so.
 */
export function useAfterRedesignSaved() {
  const { pinRedesign, reload } = useRuntimeFlags();
  return useCallback(
    (value: boolean) => {
      pinRedesign(value);
      void reload();
    },
    [pinRedesign, reload]
  );
}
