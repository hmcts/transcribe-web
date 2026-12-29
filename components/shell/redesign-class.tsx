"use client";

import { useEffect } from "react";
import { setRedesignRootClass } from "@/lib/flags/redesign-flags";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * Keeps `bn` on <html> in step with the `redesign_shell` flag (DIAAT-547).
 * app/layout.tsx renders the class from the deploy-time default; this switches it
 * when the runtime flag differs (on where the default is off, or the reverse).
 * Mount it inside `RuntimeFlagsProvider`. Screens drawn before a context exists
 * (above the provider) get the class from `usePreContextRedesign` instead.
 */
export function RedesignClass(): null {
  const on = useRedesignFlag("redesign_shell");
  useEffect(() => {
    setRedesignRootClass(on);
  }, [on]);
  return null;
}
