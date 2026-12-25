"use client";

import { useRuntimeFlag, useRuntimeFlags } from "@/providers/runtime-flags";

/**
 * `templates_redesign` (DIAAT-563, D18) as every Templates screen must read it: the value (the
 * API's, else the deploy default, else off) and whether the flags have been read yet.
 *
 * The flags arrive after sign-in and are `null` until then, so until `loaded` is true `enabled`
 * is only the default: a screen that branches on it shows its loading state first and never
 * flashes the live editor and then redirects. A failed read makes `loaded` true and leaves the
 * flag off (the live editor), so an API that is down cannot hold the page.
 */
export function useTemplatesRedesign(): { enabled: boolean; loaded: boolean } {
  const enabled = useRuntimeFlag("templates_redesign");
  const { flagsRead } = useRuntimeFlags();
  return { enabled, loaded: flagsRead };
}
