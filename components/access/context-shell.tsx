"use client";

import type React from "react";
import { BareShell } from "@/components/shell/bare-shell";

/**
 * The page around the screens a user sees before they are in a working context.
 * Kept under this name for `providers/access.tsx`; the shell is `BareShell`.
 */
export function ContextShell({ children }: { children: React.ReactNode }) {
  return <BareShell>{children}</BareShell>;
}
