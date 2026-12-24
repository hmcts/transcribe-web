"use client";

import type React from "react";
import { useLegacyRedirect } from "@/hooks/use-legacy-redirect";

/**
 * Wraps a legacy page (DIAAT-553): sends the visitor to `to` once `when` is on,
 * keeping the query and hash, and renders nothing while it does. Until then, and
 * with the flag off, it renders the page. `when` is a redesign flag name, or
 * `null` for a redirect that is always on. `oncePerLoad` is for a page that can hold work: a flag
 * turned on while it is open does not take the page away.
 */
export function LegacyRedirect({
  to,
  when,
  oncePerLoad,
  children,
}: {
  to: string;
  when: string | null;
  oncePerLoad?: boolean;
  children: React.ReactNode;
}) {
  const { redirecting } = useLegacyRedirect({ to, when, oncePerLoad });
  return redirecting ? null : children;
}
