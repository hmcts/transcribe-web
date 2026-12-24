import type { HearingListItem } from "@/lib/hearings/types";

/**
 * What a hearing's row says under its reference, on Today and in the Hearings list: the hearing
 * types, then the template; else what the hearing holds. A hearing set up with New hearing has
 * neither a recording nor, until one is chosen, a template.
 */
export function rowSubLine(item: HearingListItem): string {
  const parts = [
    ...item.hearingTypes,
    ...(item.templateName ? [item.templateName] : []),
  ];
  if (parts.length > 0) return parts.join(" · ");
  if (item.source === "dictation") return "Dictation";
  return item.recording.state === "none" ? "No recording yet" : "Recording";
}
