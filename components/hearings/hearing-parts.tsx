import { AudioWaveform, FileText, Mic } from "lucide-react";
import type { ReactNode } from "react";
import "./status-badge.css";
import type { HearingListItem } from "@/lib/hearings/types";

// DIAAT-548a: the three state icons of a hearing row, in the order Recording,
// Notes, Decision (P:1727-1738). Each is a role="img" with an accessible name
// and a title. The state is also shown without colour: every state but "off"
// has a corner glyph, and "off" is faded with a dashed outline. The prototype
// uses colour and title only; this is a required deviation (WCAG 1.4.1).

export type PartState = "off" | "busy" | "ok" | "warn" | "bad";

export interface PartView {
  part: "recording" | "notes" | "decision";
  state: PartState;
  /** The accessible name and the title. */
  name: string;
}

type PartsInput = Pick<HearingListItem, "recording" | "notes" | "decision">;

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function recordingPart(recording: PartsInput["recording"]): PartView {
  const part = "recording" as const;
  const days = recording.days ?? 0;
  const failed = recording.daysFailed ?? 0;
  if (recording.state === "none") {
    return { part, state: "off", name: "No recording" };
  }
  // Some days failed and some did not: say how many are complete.
  if (days > 1 && failed > 0 && failed < days) {
    return {
      part,
      state: "warn",
      name: `Recording: ${recording.daysComplete ?? 0} of ${days} days complete, ${failed} failed`,
    };
  }
  if (recording.state === "failed") {
    return { part, state: "bad", name: "Recording: failed" };
  }
  if (recording.state === "processing") {
    return {
      part,
      state: "busy",
      // No percentage when the source does not give one: never invent it.
      name:
        typeof recording.progress === "number"
          ? `Recording: transcribing ${Math.round(recording.progress)}%`
          : "Recording: transcribing",
    };
  }
  const review = recording.reviewCount ?? 0;
  // A ready transcript whose count the API has not worked out yet: say so, in text, and do not
  // call it "ready" (that would read as "nothing to check").
  if (review === 0 && recording.passagesPending) {
    return { part, state: "busy", name: "Recording: checking passages" };
  }
  if (review > 0) {
    return {
      part,
      state: "warn",
      name: `Recording: ${plural(review, "passage", "passages")} to check`,
    };
  }
  return { part, state: "ok", name: "Recording: transcript ready" };
}

function notesPart(notes: PartsInput["notes"]): PartView {
  const part = "notes" as const;
  if (notes.words !== null && notes.words > 0) {
    return {
      part,
      state: "ok",
      name: `Notes: ${plural(notes.words, "word", "words")}`,
    };
  }
  // Phase 1: a listed dictation has its dictated text but no word count.
  if (notes.words === null && notes.present) {
    return { part, state: "ok", name: "Notes: dictated" };
  }
  return { part, state: "off", name: "No notes yet" };
}

function decisionPart(decision: PartsInput["decision"]): PartView {
  const part = "decision" as const;
  switch (decision.state) {
    case "issued":
      return { part, state: "ok", name: "Decision issued" };
    case "ready":
      return { part, state: "ok", name: "Decision ready" };
    case "draft":
      return {
        part,
        state: "busy",
        name:
          typeof decision.missing === "number"
            ? `Decision draft, ${decision.missing > 0 ? `${decision.missing} to finish` : "nothing left to finish"}`
            : "Decision draft",
      };
    default:
      // Phase 1: a dictation with a generated document and not issued.
      return decision.hasDocument
        ? { part, state: "ok", name: "Decision document ready" }
        : { part, state: "off", name: "No decision yet" };
  }
}

/** The three icons' states and names, from a hearing's data. Pure. */
export function hearingPartViews(
  item: PartsInput
): [PartView, PartView, PartView] {
  return [
    recordingPart(item.recording),
    notesPart(item.notes),
    decisionPart(item.decision),
  ];
}

const GLYPH: Record<Exclude<PartState, "off">, ReactNode> = {
  ok: <path d="M20 6 9 17l-5-5" />,
  busy: <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />,
  warn: <path d="M12 5v8M12 18.5h.01" />,
  bad: <path d="M18 6 6 18M6 6l12 12" />,
};

const ICON = {
  recording: AudioWaveform,
  notes: Mic,
  decision: FileText,
} as const;

export function HearingParts({ item }: { item: PartsInput }) {
  return (
    <div
      className="hn-parts"
      role="group"
      aria-label="Recording, notes, decision"
    >
      {hearingPartViews(item).map(({ part, state, name }) => {
        const Icon = ICON[part];
        return (
          <span
            key={part}
            className="hn-part"
            data-part={part}
            data-state={state}
            role="img"
            aria-label={name}
            title={name}
          >
            <Icon aria-hidden="true" />
            {state === "off" ? null : (
              <span
                className="hn-part-glyph"
                data-glyph={state}
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {GLYPH[state]}
                </svg>
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}
