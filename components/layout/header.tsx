"use client";

import LegacyHeader from "@/components/layout/legacy-header";
import { AppHeader } from "@/components/shell/app-header";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * The top bar of every signed-in page: the redesigned one with `redesign_shell` on, today's
 * (`legacy-header.tsx`) with it off (D18). Both stay until a person retires the old one after
 * cutover.
 */
export default function Header() {
  return useRedesignFlag("redesign_shell") ? <AppHeader /> : <LegacyHeader />;
}
