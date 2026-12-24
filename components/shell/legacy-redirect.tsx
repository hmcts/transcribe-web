"use client";

import type React from "react";
import { useLegacyRedirect } from "@/hooks/use-legacy-redirect";

/**
 * Wraps a legacy page (DIAAT-553): sends the visitor to `to` once `when` is on,
 * keeping the query and hash, and renders nothing while it does. Until then, and
 * with the flag off, it renders the page. `when` is a redesign flag name, or
 * `null` for a redirect that is always on.
 */
export function LegacyRedirect({
  to,
  when,
  children,
}: {
  to: string;
  when: string | null;
  children: React.ReactNode;
}) {
  const { redirecting } = useLegacyRedirect({ to, when });
  return redirecting ? null : children;
}
