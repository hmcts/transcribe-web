import type { StatusBadgeStatus } from "@/components/ui/status-badge";
import type { DecisionState } from "@/lib/decision/types";
import { statusOf } from "@/lib/hearings/status";
import { counted, countUnit } from "@/lib/recording/recording-label";
import type { Hearing } from "@/lib/recording/types";

// DIAAT-556 (workspace-3), D3: the word and the notes the workspace header shows for a hearing.
//
// The word is the Hearings list's own (`lib/hearings/status.ts`), so a hearing never says one thing
// in the list and another when it is opened. The notes keep the live roll-up of its days
// (`lib/recording/hearing-rows.ts`: "N of M days complete", "N failed") rather than flattening it.

export interface StatusNote {
  text: string;
  /** `error` is shown with an icon as well as colour (AC-X11). */
  tone: "neutral" | "error";
}

export interface HeaderStatus {
  status: StatusBadgeStatus;
  notes: StatusNote[];
}

/** What the page knows beside the recording and the stored decision. */
export interface HeaderWork {
  /** Any words or answers in the hearing's Notes and Details. */
  started?: boolean;
}

/** The passages to check over the days, as the list counts them; null until every day is read. */
function passagesToCheck(hearing: Hearing | null): number | null {
  const days = hearing?.days ?? [];
  if (days.length === 0) return null;
  let sum = 0;
  for (const day of days) {
    if (day.status !== "COMPLETED" || !day.accuracy) return null;
    sum += day.accuracy.lowConfidenceCount;
  }
  return sum;
}

/**
 * The word is decided as the Hearings list decides it (`statusOf`), so a hearing has one status
 * wherever it is shown: work with no stored decision is "Drafting decision", then passages to
 * check are "Needs review" once the transcript is on the page.
 *
 * With a stored decision (`decision-14`, DIAAT-542 AC 4.3.3) its state decides the word as D3 orders
 * it; without one, as below. D3 order, for the words that apply to a recording hearing: a current failure outranks
 * Transcribing ("Needs attention"); else a day still being prepared or transcribed is
 * "Transcribing"; else "Draft" (a completed recording with no decision). The live hearing-list
 * words stay beside the badge: "N of M days complete" once some, but not all, days are done, and
 * "N failed". `null` is the live dictation draft, which is a Draft.
 */
export function headerStatus(
  hearing: Hearing | null,
  decision: DecisionState | null = null,
  work: HeaderWork = {}
): HeaderStatus {
  const base = recordingStatus(hearing);
  // A stored decision's state joins the D3 order through the shared mapping (`statusOf`): Issued
  // first, then Needs attention, then Ready to issue, Drafting decision. Text, never colour alone.
  const status = statusOf({
    decision:
      decision === null || decision === "none"
        ? work.started
          ? "draft"
          : "none"
        : decision,
    recording:
      base.status === "attention"
        ? "failed"
        : base.status === "transcribing"
          ? "processing"
          : hearing?.days.length
            ? "ready"
            : "none",
    reviewCount: passagesToCheck(hearing),
  });
  return { status, notes: base.notes };
}

function recordingStatus(hearing: Hearing | null): HeaderStatus {
  const days = hearing?.days ?? [];
  if (days.length === 0) return { status: "draft", notes: [] };

  const unit = countUnit(days);
  const complete = days.filter((day) => day.status === "COMPLETED").length;
  const failed = days.filter((day) => day.status === "FAILED").length;
  const running = days.some(
    (day) => day.status === "PENDING" || day.status === "PROCESSING"
  );

  const notes: StatusNote[] = [];
  if (complete > 0 && complete < days.length) {
    notes.push({
      text: `${complete} of ${counted(days.length, unit)} complete`,
      tone: "neutral",
    });
  }
  if (failed > 0) {
    notes.push({ text: `${counted(failed, unit)} failed`, tone: "error" });
  }

  const status: StatusBadgeStatus =
    failed > 0 ? "attention" : running ? "transcribing" : "draft";
  return { status, notes };
}
