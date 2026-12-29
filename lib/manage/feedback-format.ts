import type { KeptFeedback, KeptFeedbackPage } from "@/lib/admin-feedback-api";
import type { FeedbackKind } from "@/lib/feedback/send-feedback";

/**
 * The words Manage > Feedback uses for a report's time, a recording's length and what a
 * finished load says to a screen reader. Shared by the live panel (Admin tab) and the
 * restyled table (manageother-27), so the two cannot drift while both are mounted.
 */

export type FeedbackFilter = "all" | FeedbackKind;

function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

/** "Just now", "Today, 10:14", "Yesterday, 16:02" or "7 Dec 2026". */
export function receivedLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  if (Math.abs(now.getTime() - at.getTime()) < 60_000) return "Just now";
  const time = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (sameDay(at, now)) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(at, yesterday)) return `Yesterday, ${time}`;
  return at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "0:48 with voice". */
export function recordingLabel(
  recording: NonNullable<KeptFeedback["recording"]>
): string {
  const total = Math.round(recording.duration_seconds);
  const length = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  return recording.with_voice ? `${length} with voice` : length;
}

/** What a finished load says to a screen reader: "3 reports." or "51 to 60 of 60 reports." */
export function loadedSummary(
  page: KeptFeedbackPage,
  filter: FeedbackFilter
): string {
  const total = page.counts[filter];
  if (page.reports.length === 0) return "No reports to show.";
  if (total <= page.page_size) {
    return total === 1 ? "1 report." : `${total} reports.`;
  }
  const first = (page.page - 1) * page.page_size + 1;
  return `${first} to ${first + page.reports.length - 1} of ${total} reports.`;
}
