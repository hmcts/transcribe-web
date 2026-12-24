"use client";

import { useEffect, useState } from "react";
import {
  redesignDefault,
  setRedesignRootClass,
} from "@/lib/flags/redesign-flags";
import {
  fetchRuntimeFlags,
  type RuntimeFlags,
  resolveNamedFlag,
} from "@/lib/flags/runtime-flags";

/**
 * A redesign flag for a screen drawn before a context exists (DIAAT-547): the
 * picker, no access, deactivated and could-not-load screens. `AccessProvider`
 * draws them above `RuntimeFlagsProvider`, so `useRedesignFlag` is not available.
 *
 * While `signedIn` it reads `GET /api/flags` once (it answers a signed-in user with
 * or without a context); until then, when that read fails, and when signed out, it is
 * the deploy-time default. It never reads the flags for a signed-out visitor.
 *
 * For `redesign_shell` it also sets or removes `bn` on <html>, because
 * `RedesignClass` sits inside `RuntimeFlagsProvider` and never runs on these screens.
 * Other flags own their own wrapper (the picker wraps itself in a `bn` scope).
 */
export function usePreContextRedesign(
  name: string,
  signedIn: boolean
): boolean {
  const [on] = usePreContextFlags([name], signedIn);
  useEffect(() => {
    if (name === "redesign_shell") setRedesignRootClass(on);
  }, [name, on]);
  return on;
}

/**
 * Several flags for a pre-context screen from one read of `GET /api/flags`, in the order of
 * `names` (the picker needs `redesign_front_door` and `union_roles`, DIAAT-555). The same rules
 * as `usePreContextRedesign`: the deploy-time default until the read finishes, when it fails,
 * and while signed out. It does not touch `bn` on <html>.
 */
export function usePreContextFlags(
  names: readonly string[],
  signedIn: boolean
): boolean[] {
  const [flags, setFlags] = useState<RuntimeFlags | null>(null);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    void fetchRuntimeFlags().then((next) => {
      if (!cancelled && next) setFlags(next);
    });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  return names.map((name) =>
    signedIn ? resolveNamedFlag(flags, name) : redesignDefault(name)
  );
}
