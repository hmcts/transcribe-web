import { CircleAlert } from "lucide-react";
import "./status-badge.css";
import { StatusBadge } from "@/components/ui/status-badge";
import type { HearingStatus } from "@/lib/hearings/types";
import type { DayStatusNote } from "@/lib/recording/hearing-rows";

// DIAAT-549b: the status badge. The word is always visible; the dot is
// decoration; nothing animates (AC-X12 reserves pulsing for the live-recording
// indicator, so the prototype's pulsing Transcribing dot is not copied).
//
// The badge itself is the shell's kit `StatusBadge` (components/ui/status-badge.tsx);
// this file only adds the "Status: " lead-in for screen readers and keeps the hearings
// vocabulary (`HEARING_STATUS_LABEL`) and tone table, which a test compares with the kit's
// so there is only ever one set of words and colours.

export type HearingStatusTone =
  | "neutral"
  | "blue"
  | "amber"
  | "green"
  | "red"
  | "outline";

/** P:1719-1722. Draft is neutral, Issued is the outlined one. */
export const HEARING_STATUS_TONE: Record<HearingStatus, HearingStatusTone> = {
  draft: "neutral",
  transcribing: "blue",
  review: "amber",
  drafting: "blue",
  ready: "green",
  issued: "outline",
  attention: "red",
};

export function HearingStatusBadge({ status }: { status: HearingStatus }) {
  // The kit badge shows Draft for a value outside the seven, never blank.
  return <StatusBadge status={status} srPrefix="Status: " />;
}

/**
 * The line under the badge for a hearing of several days: "2 of 3 days
 * complete", "1 day failed". It is a note, not a badge label, so the badge's
 * name stays just the status word. Failures carry an icon as well as colour.
 * Pass what `dayStatusNotes(row)` gives.
 */
export function HearingStatusNotes({
  notes,
}: {
  notes: readonly DayStatusNote[];
}) {
  if (notes.length === 0) return null;
  return (
    <div>
      {notes.map((note) => (
        <p
          key={`${note.tone}:${note.text}`}
          className="hn-status-note"
          data-tone={note.tone}
        >
          {note.tone === "error" ? <CircleAlert aria-hidden="true" /> : null}
          <span>{note.text}</span>
        </p>
      ))}
    </div>
  );
}
