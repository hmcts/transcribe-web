import { adminRequest, queryString } from "@/lib/admin-request";
import type { FeedbackKind, Impact } from "@/lib/feedback/send-feedback";

/** Feedback reports kept by the API (DIAAT-461; feedback.read). */

export const FEEDBACK_PAGE_SIZE = 50;

export interface KeptFeedback {
  id: string;
  received_at: string;
  /** The sender's name (null if their account has none), and their email address only if they said they may be contacted. */
  sender: { name: string | null; email: string | null };
  may_contact: boolean;
  kind: FeedbackKind;
  impact: Impact | null;
  description: string;
  recording: {
    mime_type: string;
    duration_seconds: number;
    with_voice: boolean;
  } | null;
  /** Null if the sender chose not to send the page's details. */
  technical: { page?: string } | null;
}

export interface FeedbackCounts {
  all: number;
  problem: number;
  idea: number;
  praise: number;
}

export interface KeptFeedbackPage {
  reports: KeptFeedback[];
  counts: FeedbackCounts;
  page: number;
  page_size: number;
  retention_days: number;
}

/** `GET /api/admin/feedback`: newest first, one kind if given. */
export async function fetchFeedback(
  kind: FeedbackKind | null,
  page: number
): Promise<KeptFeedbackPage> {
  const body = await adminRequest<KeptFeedbackPage>(
    `/admin/feedback${queryString({ kind, page, page_size: FEEDBACK_PAGE_SIZE })}`,
    { method: "GET", cache: "no-store" }
  );
  if (
    !body ||
    !Array.isArray(body.reports) ||
    !body.counts ||
    !body.reports.every(isReport)
  ) {
    throw new Error("The feedback from the API was not in the expected shape");
  }
  return body;
}

function isReport(report: unknown): boolean {
  const each = report as Partial<KeptFeedback> | null;
  return (
    typeof each?.id === "string" &&
    typeof each.received_at === "string" &&
    (typeof each.sender?.name === "string" || each.sender?.name === null)
  );
}

/** Where a report's recording plays from: the API's audited route, which answers byte ranges. */
export function feedbackRecordingUrl(id: string): string {
  return `/api/admin/feedback/${encodeURIComponent(id)}/recording`;
}
