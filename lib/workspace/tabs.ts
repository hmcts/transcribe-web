import type { Permission } from "@/lib/access/types";
import { ROUTES, type WorkspaceTab } from "@/lib/routes";

// DIAAT-556, SD-2 and SD-3: which tabs a hearing's workspace offers, which one it opens on, and
// how the address names them. Pure functions: the table test (tests/unit/workspace/tabs.test.ts)
// holds every case, so Phase 2c changes only what is passed in.

export type { WorkspaceTab };

/** In the order the tab bar shows them. */
export const WORKSPACE_TABS: readonly WorkspaceTab[] = [
  "transcript",
  "notes",
  "decision",
  "details",
];

export const TAB_LABELS: Record<WorkspaceTab, string> = {
  transcript: "Transcript",
  notes: "Notes",
  decision: "Decision",
  details: "Details",
};

/** The id that names the user's one live dictation draft instead of a hearing (SD-2). */
export const CURRENT_HEARING_ID = "current";

/**
 * What the workspace is open on:
 *  - `recording`: a hearing that is a recording (Phase 2a: a recording and nothing else);
 *  - `current`: the live dictation draft (no hearing record exists for it yet);
 *  - `hearing`: a hearing entity that may hold a recording and a dictation (Phase 2c, D30).
 */
export type WorkspaceSubject = "recording" | "current" | "hearing";

/**
 * The subject an address names. With `hearing_records` on (Phase 2c, workspace-26) every id but
 * `current` is a hearing entity's, which may hold a recording and a dictation; without it, in
 * Phase 2a, it is a recording hearing's. `current` is the live draft either way, until a draft is
 * linked to a hearing (see `lib/workspace/draft-link.ts`).
 */
export function subjectOf(
  hearingId: string,
  hearingRecords = false
): WorkspaceSubject {
  if (hearingId === CURRENT_HEARING_ID) return "current";
  return hearingRecords ? "hearing" : "recording";
}

export interface TabFlags {
  /** `decision_tab` (D33). */
  decisionTab: boolean;
  /** `dictation_enabled`: Notes and Details are dictation's. */
  dictationEnabled: boolean;
}

/**
 * The tabs that apply (SD-3), in order. The Transcript tab needs `recording.own`; Notes and
 * Details need `dictation.use` and the dictation flag; Decision needs its flag and `hearing.own`
 * (a Judge's: decision-11, DA-4; a recording-only judge has it too, D34). A tab that does not
 * apply is not in the list, so it is not a link and its address is sent to the default tab.
 */
export function availableTabs(
  subject: WorkspaceSubject,
  flags: TabFlags,
  can: (permission: Permission) => boolean
): WorkspaceTab[] {
  const recording = subject !== "current" && can("recording.own");
  const dictation =
    subject !== "recording" && can("dictation.use") && flags.dictationEnabled;
  const decision = flags.decisionTab && can("hearing.own");
  return WORKSPACE_TABS.filter((tab) => {
    switch (tab) {
      case "transcript":
        return recording;
      case "notes":
      case "details":
        return dictation;
      case "decision":
        return decision;
    }
  });
}

export interface DefaultTabFacts {
  /** The hearing has a decision (never in Phase 2a). */
  hasDecision?: boolean;
  /** The hearing has a recording whose transcription is COMPLETED. */
  recordingCompleted?: boolean;
  /** The live draft, which lands on Notes. */
  current?: boolean;
}

/**
 * The tab a hearing opens on (prototype lines 2330-2368): Decision if it has one, else
 * Transcript if its recording is COMPLETED, else Notes, else Transcript, each only if it
 * applies; the first tab that applies when none of those does; Transcript when nothing does.
 */
export function defaultTab(
  available: readonly WorkspaceTab[],
  facts: DefaultTabFacts = {}
): WorkspaceTab {
  const wanted: WorkspaceTab[] = facts.current
    ? ["notes"]
    : [
        ...(facts.hasDecision ? (["decision"] as const) : []),
        ...(facts.recordingCompleted ? (["transcript"] as const) : []),
        "notes",
        "transcript",
      ];
  return (
    wanted.find((tab) => available.includes(tab)) ??
    available[0] ??
    "transcript"
  );
}

/** The address of a tab: `/hearing/<id>/<tab>`, or `/hearing/<id>/notes/<section>`. */
export function tabHref(
  hearingId: string,
  tab: WorkspaceTab,
  section?: string
): string {
  return ROUTES.workspace(hearingId, tab, section);
}

export type TabSelection =
  /** No tab in the address: `/hearing/<id>`. */
  | { kind: "none" }
  | { kind: "tab"; tab: WorkspaceTab; section?: string }
  /** A part of the address that is no tab (Next shows not-found first; this is the safe answer). */
  | { kind: "unknown" };

/**
 * The tab an address names, from the segments below `app/hearing/[hearingId]`
 * (`useSelectedLayoutSegments()`): `[]`, `["transcript"]`, `["notes", "<section>"]`.
 * Only Notes takes a section.
 */
export function parseTabSegments(segments: readonly string[]): TabSelection {
  const [first, second, ...rest] = segments;
  if (first === undefined) return { kind: "none" };
  const tab = WORKSPACE_TABS.find((each) => each === first);
  if (!tab || rest.length > 0) return { kind: "unknown" };
  if (second === undefined) return { kind: "tab", tab };
  if (tab !== "notes") return { kind: "unknown" };
  return { kind: "tab", tab, section: decodeSegment(second) };
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
