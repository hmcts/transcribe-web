/**
 * A recording's audit history (DIAAT-395), as the browser reads it from this
 * app's `/api/hearings/{id}/history` route: who did what to the hearing and its
 * days, when, in which role, and how it ended. No transcript text is ever in it.
 */
export interface HistoryEntry {
  id: string;
  timestamp: string;
  action: string;
  actor_label: string;
  actor_role: string | null;
  outcome: string;
  // DIAAT-428: the recording day the row is about, if it is about one.
  job_id?: string | null;
  // DIAAT-459: what a hearing.edit changed, "hearing_date", "case_reference", "template", "workspace_created" or "workspace_cleared".
  kind?: string | null;
}

export interface HistoryPage {
  items: HistoryEntry[];
  total: number;
}

export const HISTORY_PAGE_SIZE = 20;

/**
 * What a hearing.edit changed. A kind this release does not know (or a row with
 * none) gets a neutral sentence, never a claim about the hearing date.
 */
function describeHearingEdit(kind?: string | null): string {
  switch (kind) {
    case "case_reference":
      return "Case reference changed";
    case "template":
      return "Template changed";
    case "hearing_date":
      return "Hearing date changed";
    case "workspace_created":
      return "Workspace created";
    case "workspace_cleared":
      return "Workspace cleared";
    default:
      return "Hearing changed";
  }
}

/** What an audit action reads as. An action this release does not know is shown as the API sent it. */
export function describeHistoryAction(
  action: string,
  kind?: string | null
): string {
  switch (action) {
    case "job.submit":
      return "Recording submitted";
    case "transcript.view":
      return "Transcript viewed";
    case "transcript.edit":
      return "Transcript edited";
    case "transcript.rename_speaker":
      return "Speaker renamed";
    case "transcript.rollback":
      return "Edit rolled back";
    case "transcript.accept":
      return "Segment accepted";
    case "audio.export":
      return "Audio exported";
    case "transcript.export":
      return "Transcript exported";
    case "job.delete":
      return "Recording deleted";
    case "hearing.add_recording":
      return "Recording added";
    case "hearing.edit":
      return describeHearingEdit(kind);
    case "hearing.delete":
      return "Hearing deleted";
    case "decision.ready":
      return "Marked as ready to issue";
    case "decision.issue":
      return "Marked as issued";
    case "decision.reopen":
      return "Made a new version of the decision";
    case "decision.export":
      return "Downloaded the decision";
    case "decision.restore":
      return "Restored a version of the decision";
    default:
      return action;
  }
}

/** An outcome (`success`, `denied`, ...) as a short word. */
export function describeOutcome(outcome: string): string {
  const text = outcome.replace(/[_.]/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : outcome;
}
