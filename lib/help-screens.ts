// Which redesigned screens have shipped, as far as Help is concerned
// (content-3, DIAAT-567c, D18, D33, D34, D14).
//
// Help describes a screen only when it exists for the user. A topic or a quick
// start step that talks about the Details tab, Notes, the Decision tab or Ask is
// shown only when its entry here is true AND its permission and flag conditions
// hold. Deriving it from the screens' own flags, rather than a boolean each unit
// flips by hand, means Help cannot describe a screen a rollback has switched off.
//
// Wired to the screens' own flags (content-4, D18). A screen counts as shipped for
// Help when every flag in its row of SCREEN_FLAGS is on (runtime value, else the
// deploy default; providers/runtime-flags.tsx). A row that is `null` means the screen
// is never described.
//
// Wired for the workspace (DIAAT-547): details, notes and transcript need
// `hearing_workspace`; decision needs `hearing_workspace` and `decision_tab` (D33).
// Ask is `null`: it has its own setting (`hearing_assistant`), and Help has no wording for it yet.
//
// Decision also needs the `hearing.own` permission (`SCREEN_PERMISSIONS`, decision-21): the flags say the
// tab exists in this build, the permission says this user can open it.

import { useMemo } from "react";

import type { Permission } from "@/lib/access/types";
import { resolveNamedFlag } from "@/lib/flags/runtime-flags";
import { useAccess } from "@/providers/access";
import { useRuntimeFlags } from "@/providers/runtime-flags";

export const SCREEN_NAMES = [
  "hearings",
  "details",
  "notes",
  "transcript",
  "decision",
  "ask",
] as const;

export type ScreenName = (typeof SCREEN_NAMES)[number];

export type ShippedScreens = Readonly<Record<ScreenName, boolean>>;

/** The flags that must all be on for a screen; null = Help has nothing written about it, so never described. */
export const SCREEN_FLAGS: Readonly<
  Record<ScreenName, readonly string[] | null>
> = {
  hearings: ["redesign_hearings"],
  details: ["hearing_workspace"],
  notes: ["hearing_workspace"],
  transcript: ["hearing_workspace"],
  decision: ["hearing_workspace", "decision_tab"],
  // Ask is built (DIAAT-531) and has its own setting, but Help has no wording for it yet.
  ask: null,
};

/**
 * The permission a screen also needs before Help describes it (decision-21, DIAAT-538). The Decision tab
 * is the judge's own (`hearing.own`): a user who cannot open it is not told about it, whatever the flags.
 */
export const SCREEN_PERMISSIONS: Readonly<
  Partial<Record<ScreenName, Permission>>
> = {
  decision: "hearing.own",
};

/** Which screens are shipped, given a way to read a named flag and a permission. Pure, for the hook and tests. */
export function shippedScreensFrom(
  flag: (name: string) => boolean,
  rules: Readonly<Record<ScreenName, readonly string[] | null>> = SCREEN_FLAGS,
  can: (permission: Permission) => boolean = () => true,
  permissions: Readonly<
    Partial<Record<ScreenName, Permission>>
  > = SCREEN_PERMISSIONS
): ShippedScreens {
  const shipped = {} as Record<ScreenName, boolean>;
  for (const name of SCREEN_NAMES) {
    const flags = rules[name];
    const needs = permissions[name];
    shipped[name] =
      (flags?.every(flag) ?? false) && (needs === undefined || can(needs));
  }
  return shipped;
}

/** Which redesigned screens Help may describe, from the flags as they stand now. */
export function useShippedScreens(): ShippedScreens {
  const flags = useRuntimeFlags();
  const { can } = useAccess();
  return useMemo(
    () =>
      shippedScreensFrom(
        (name) => resolveNamedFlag(flags, name),
        SCREEN_FLAGS,
        can
      ),
    [flags, can]
  );
}
