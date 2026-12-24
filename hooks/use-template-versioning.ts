"use client";

import { type VersionState, versionStateOf } from "@/lib/template-versioning";
import type { AdminTemplate } from "@/lib/templates-api";
import { useTemplateVersioning } from "@/providers/runtime-flags";

/**
 * The versioning state of a template (templates-25): null unless `template_versioning` is on
 * and the template is Live or has a version in progress. The flag is read as the provider's
 * combined `templateVersioning`, which is off while `templates_redesign` is off.
 */
export function useVersionState(
  template: AdminTemplate | null
): VersionState | null {
  const enabled = useTemplateVersioning();
  return template ? versionStateOf(template, enabled) : null;
}
