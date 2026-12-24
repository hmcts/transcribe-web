"use client";

import { useRuntimeFlag, useRuntimeFlags } from "@/providers/runtime-flags";

/**
 * `redesign_manage` (DIAAT-564, D18) as every Manage screen must read it: the value as the
 * header link and the home page resolve it (the API's, else the deploy default), and whether the
 * runtime flags have been read yet.
 *
 * The flags arrive after sign-in, so until `loaded` is true `enabled` is only a default:
 * a screen that branches on it shows its loading state first, and never flashes the old
 * Admin tabs or a not-found page (BD-1, parity item 19). With no provider (tests, isolated
 * renders) nothing has been read, so `loaded` is false there.
 *
 * If the first read fails, `loaded` becomes true and `enabled` is the deploy default (off unless
 * NEXT_PUBLIC_REDESIGN is `true`): `/admin`
 * must not hang on a flags API that is down, as it never read the flags before this unit
 * (BD-manageother-3-4). `known` is false then: nobody has said whether the redesign is on, so a
 * screen must not say that it is off.
 *
 * `justSaved` is the redesign switch's new value in the render that follows a save in this tab, else
 * null (`redesignJustSaved` in providers/runtime-flags.tsx).
 */
export function useManageFlag(): {
  enabled: boolean;
  loaded: boolean;
  known: boolean;
  justSaved: boolean | null;
} {
  const enabled = useRuntimeFlag("redesign_manage");
  const { redesignManageLoaded, redesignManageSettled, redesignJustSaved } =
    useRuntimeFlags();
  return {
    enabled,
    loaded: redesignManageSettled,
    known: redesignManageLoaded,
    justSaved: redesignJustSaved,
  };
}
