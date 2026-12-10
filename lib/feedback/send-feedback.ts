import {
  CONTEXT_CHANGED,
  FEEDBACK_REPORTS_DISABLED,
} from "@/lib/access/refusals";
import { apiClient } from "@/lib/api-client";
import type { TechnicalDetails } from "@/lib/feedback/technical-details";

/**
 * Sending a problem, an idea or praise to `POST /api/feedback` (DIAAT-461).
 * The JSON goes as application/octet-stream, as a template save's does: Front
 * Door's firewall reads a JSON body and blocks a judge's text when it looks
 * like code ("select the reason from", "--", <u>). A screen recording follows
 * the JSON in the same body, after a newline: JSON.stringify writes none of its
 * own, so the first one ends the report.
 */

export const FEEDBACK_CONTENT_TYPE = "application/octet-stream";

export type FeedbackKind = "problem" | "idea" | "praise";
/** A problem's answer to "Can you carry on with your work?". */
export type Impact = "stuck" | "slowed_down" | "minor";

export const DESCRIPTION_MAX_CHARACTERS = 1000;

export interface RecordingDescription {
  mime_type: "video/webm" | "video/mp4";
  duration_seconds: number;
  with_voice: boolean;
}

export interface FeedbackReport {
  kind: FeedbackKind;
  description: string;
  impact?: Impact;
  may_contact: boolean;
  /** The page's details, left out when the sender unticks "Send these details". */
  hearing?: { hearing_id: string; day_id?: string };
  technical?: TechnicalDetails;
  recording?: RecordingDescription;
}

/** What the API says of a report it accepted: the ticket it is to be, and the ticket and alert once there are any. */
export interface Accepted {
  id: string;
  issueType: "Bug" | "Story" | "Task";
  priority: "Highest" | "High" | "Low" | null;
  ticket: string | null;
  teamAlerted: boolean;
}

export type SendResult =
  | ({ sent: true } & Accepted)
  | {
      sent: false;
      reason:
        | "too_many"
        | "too_large"
        | "switched_off"
        | "hearing_not_found"
        | "context_changed"
        | "failed";
    };

const ISSUE_TYPES = ["Bug", "Story", "Task"] as const;
const PRIORITIES = ["Highest", "High", "Low"] as const;

function acceptedFrom(data: unknown): Accepted | null {
  if (typeof data !== "object" || data === null) return null;
  const answer = data as Record<string, unknown>;
  const { id, issue_type, priority, ticket, team_alerted } = answer;
  const issueType = ISSUE_TYPES.find((each) => each === issue_type);
  const known = PRIORITIES.find((each) => each === priority) ?? null;
  if (
    typeof id !== "string" ||
    !issueType ||
    (priority !== null && known === null) ||
    (ticket !== null && typeof ticket !== "string") ||
    typeof team_alerted !== "boolean"
  ) {
    return null;
  }
  return { id, issueType, priority: known, ticket, teamAlerted: team_alerted };
}

/**
 * The text as the API stores it. Text pasted from a word processor can hold
 * line and page breaks as control characters, which the API refuses: they
 * become new lines, and any other control character (C0, DEL or C1) is dropped.
 */
export function storableText(text: string): string {
  let stored = "";
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    const control =
      (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
      (code >= 0x7f && code <= 0x9f);
    if (code === 0x0b || code === 0x0c) stored += "\n";
    else if (code >= 0xd800 && code <= 0xdfff) stored += "�";
    else if (!control) stored += character;
  }
  return stored;
}

/** The text's length as the API counts it: characters, not UTF-16 code units, once trimmed. */
export function characterCount(text: string): number {
  return Array.from(storableText(text).trim()).length;
}

/** Whether there is something to read: the API refuses only spaces and invisible characters. */
export function hasReadableText(text: string): boolean {
  return /[^\s\p{Cf}]/u.test(storableText(text));
}

export async function sendFeedback(
  report: FeedbackReport,
  recording?: Blob
): Promise<SendResult> {
  const json = JSON.stringify(report);
  const body = recording
    ? new Blob([json, "\n", recording], { type: FEEDBACK_CONTENT_TYPE })
    : json;
  const response = await apiClient.request<unknown>("/feedback", {
    method: "POST",
    body,
    headers: { "Content-Type": FEEDBACK_CONTENT_TYPE },
  });
  const accepted = response.error ? null : acceptedFrom(response.data);
  if (accepted) return { sent: true, ...accepted };
  if (response.status === 429) return { sent: false, reason: "too_many" };
  if (response.status === 413) return { sent: false, reason: "too_large" };
  if (response.status === 403 && response.code === FEEDBACK_REPORTS_DISABLED) {
    return { sent: false, reason: "switched_off" };
  }
  if (response.status === 404 && report.hearing) {
    return { sent: false, reason: "hearing_not_found" };
  }
  // A tab still showing another context: only a report naming a hearing is refused.
  if (
    response.status === 409 &&
    response.code === CONTEXT_CHANGED &&
    report.hearing
  ) {
    return { sent: false, reason: "context_changed" };
  }
  return { sent: false, reason: "failed" };
}
