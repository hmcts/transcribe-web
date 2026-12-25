"use client";

import type { JurisdictionRef } from "@/lib/access/types";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";

/**
 * The jurisdiction the Manage area is working in: its code (the chip in the sidebar) and its
 * name (the group heading and the "no access" notice), or null when the active context has
 * none (a global role).
 *
 * The jurisdiction provider's `current` first; until it has loaded (or if it failed), the
 * active assignment's jurisdiction, which the access provider already holds, so the sidebar
 * never shows a heading with no name.
 */
export function useManageJurisdiction(): JurisdictionRef | null {
  const { current } = useJurisdiction();
  const { active } = useAccess();
  if (current) return { code: current.code, name: current.name };
  return active?.jurisdiction ?? null;
}
