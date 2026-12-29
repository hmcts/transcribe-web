"use client";

import type React from "react";
import { ContextShell } from "@/components/access/context-shell";
import { usePreContextRedesign } from "@/lib/flags/pre-context-flags";

/**
 * The page around a screen drawn before a context exists (loading, could not load, signing
 * in, choose, no access, deactivated), and the answer to "redesigned or not?" for it.
 *
 * These screens sit above `RuntimeFlagsProvider`, so `useRedesignFlag` is not available to
 * them: `usePreContextRedesign("redesign_shell", signedIn)` is the deploy default until the
 * user is known to be signed in, then the runtime flag (one call to `GET /api/flags`). It also
 * keeps `bn` on <html> for them. This component is rendered only while one of these screens
 * is up, so once the app is drawn the flag is read by `RedesignClass` and this goes away
 * (`bn` stays where it was left).
 *
 * `children` is told which look to draw. With the flag off that is today's screens, word for
 * word (DIAAT-547, D18).
 */
export function PreContextScreen({
  signedIn,
  children,
}: {
  /** Whether the API has said who this is (so the flags may be read). */
  signedIn: boolean;
  children: (redesign: boolean) => React.ReactNode;
}) {
  const redesign = usePreContextRedesign("redesign_shell", signedIn);
  return <ContextShell>{children(redesign)}</ContextShell>;
}
