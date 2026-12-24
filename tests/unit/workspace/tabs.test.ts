import { describe, expect, it } from "vitest";
import type { Permission } from "@/lib/access/types";
import {
  availableTabs,
  CURRENT_HEARING_ID,
  defaultTab,
  parseTabSegments,
  subjectOf,
  TAB_LABELS,
  type TabFlags,
  tabHref,
  WORKSPACE_TABS,
  type WorkspaceSubject,
  type WorkspaceTab,
} from "@/lib/workspace/tabs";

// DIAAT-556, SD-2 and SD-3: the tabs that apply, the tab a hearing opens on, and the address.

const ON: TabFlags = { decisionTab: false, dictationEnabled: true };
const canOf =
  (...granted: Permission[]) =>
  (permission: Permission) =>
    granted.includes(permission);
const JUDGE = canOf("recording.own", "dictation.use", "hearing.own");
const RECORDING_ONLY = canOf("recording.own", "hearing.own");
const DICTATION_ONLY = canOf("dictation.use", "hearing.own");
// The permissions of the old tab rule, without `hearing.own` (the Decision tab's, decision-11).
const NO_HEARING_OWN = canOf("recording.own", "dictation.use");
const NOBODY = canOf();

describe("subjectOf", () => {
  it("is the live draft for the word current, a recording hearing for any other id", () => {
    expect(subjectOf(CURRENT_HEARING_ID)).toBe("current");
    expect(subjectOf("6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f")).toBe("recording");
    // A case reference is never an id (SD-2): it is just an id nobody has.
    expect(subjectOf("PA-05217-2025")).toBe("recording");
  });

  it("is a hearing entity for any id but current once hearing_records is on (Phase 2c, workspace-26)", () => {
    expect(subjectOf(CURRENT_HEARING_ID, true)).toBe("current");
    expect(subjectOf("6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f", true)).toBe(
      "hearing"
    );
    expect(subjectOf("6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f", false)).toBe(
      "recording"
    );
    // A case reference is still never an id.
    expect(subjectOf("PA-05217-2025", true)).toBe("hearing");
  });

  it("changes only what the id means: the tabs of the same judge differ by the branch", () => {
    const id = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";
    expect(availableTabs(subjectOf(id, false), ON, JUDGE)).toEqual([
      "transcript",
    ]);
    expect(availableTabs(subjectOf(id, true), ON, JUDGE)).toEqual([
      "transcript",
      "notes",
      "details",
    ]);
    // `current` is the same in both.
    expect(
      availableTabs(subjectOf(CURRENT_HEARING_ID, true), ON, JUDGE)
    ).toEqual(availableTabs(subjectOf(CURRENT_HEARING_ID, false), ON, JUDGE));
  });
});

describe("availableTabs", () => {
  type Row = [
    string,
    WorkspaceSubject,
    Partial<TabFlags>,
    (permission: Permission) => boolean,
    WorkspaceTab[],
  ];
  const rows: Row[] = [
    // Phase 2a (SD-3): a recording shows Transcript only, the live draft Notes and Details only.
    ["2a recording, judge", "recording", {}, JUDGE, ["transcript"]],
    [
      "2a recording, recording only",
      "recording",
      {},
      RECORDING_ONLY,
      ["transcript"],
    ],
    ["2a recording, dictation only", "recording", {}, DICTATION_ONLY, []],
    ["2a current, judge", "current", {}, JUDGE, ["notes", "details"]],
    [
      "2a current, dictation only",
      "current",
      {},
      DICTATION_ONLY,
      ["notes", "details"],
    ],
    ["2a current, recording only", "current", {}, RECORDING_ONLY, []],
    [
      "2a current, dictation switched off",
      "current",
      { dictationEnabled: false },
      JUDGE,
      [],
    ],
    [
      "2a recording, dictation switched off",
      "recording",
      { dictationEnabled: false },
      JUDGE,
      ["transcript"],
    ],
    ["nobody", "recording", {}, NOBODY, []],
    // Decision only with decision_tab (D33) and hearing.own (DA-4).
    [
      "decision on, recording",
      "recording",
      { decisionTab: true },
      JUDGE,
      ["transcript", "decision"],
    ],
    [
      "decision on, current",
      "current",
      { decisionTab: true },
      JUDGE,
      ["notes", "decision", "details"],
    ],
    [
      "decision on, recording only",
      "recording",
      { decisionTab: true },
      RECORDING_ONLY,
      ["transcript", "decision"],
    ],
    ["decision on, nobody", "current", { decisionTab: true }, NOBODY, []],
    // The Decision tab is `hearing.own`'s (DA-4): recording and dictation alone do not offer it.
    [
      "decision on, no hearing.own, current",
      "current",
      { decisionTab: true },
      NO_HEARING_OWN,
      ["notes", "details"],
    ],
    [
      "decision on, no hearing.own, hearing",
      "hearing",
      { decisionTab: true },
      NO_HEARING_OWN,
      ["transcript", "notes", "details"],
    ],
    // Phase 2c: a hearing entity may hold both, so the tabs always show.
    [
      "2c hearing, judge",
      "hearing",
      {},
      JUDGE,
      ["transcript", "notes", "details"],
    ],
    [
      "2c hearing, judge, decision on",
      "hearing",
      { decisionTab: true },
      JUDGE,
      ["transcript", "notes", "decision", "details"],
    ],
    [
      "2c hearing, recording only",
      "hearing",
      {},
      RECORDING_ONLY,
      ["transcript"],
    ],
    [
      "2c hearing, dictation only",
      "hearing",
      {},
      DICTATION_ONLY,
      ["notes", "details"],
    ],
    [
      "2c hearing, dictation off",
      "hearing",
      { dictationEnabled: false },
      JUDGE,
      ["transcript"],
    ],
  ];
  it.each(rows)("%s", (_name, subject, flags, can, expected) => {
    expect(availableTabs(subject, { ...ON, ...flags }, can)).toEqual(expected);
  });

  it("keeps the tab bar's order", () => {
    expect(WORKSPACE_TABS).toEqual([
      "transcript",
      "notes",
      "decision",
      "details",
    ]);
    const all = availableTabs(
      "hearing",
      { decisionTab: true, dictationEnabled: true },
      JUDGE
    );
    expect(all).toEqual([...WORKSPACE_TABS]);
  });
});

describe("defaultTab", () => {
  const ALL: WorkspaceTab[] = ["transcript", "notes", "decision", "details"];
  type Row = [
    string,
    WorkspaceTab[],
    Parameters<typeof defaultTab>[1],
    WorkspaceTab,
  ];
  const rows: Row[] = [
    [
      "a decision wins",
      ALL,
      { hasDecision: true, recordingCompleted: true },
      "decision",
    ],
    [
      "a completed recording: Transcript",
      ALL,
      { recordingCompleted: true },
      "transcript",
    ],
    ["no recording done: Notes", ALL, {}, "notes"],
    ["Notes does not apply: Transcript", ["transcript"], {}, "transcript"],
    [
      "a decision that does not apply (flag off) is skipped",
      ["transcript", "notes"],
      { hasDecision: true, recordingCompleted: true },
      "transcript",
    ],
    [
      "the live draft lands on Notes",
      ["notes", "details"],
      { current: true },
      "notes",
    ],
    [
      "the live draft, with only Details",
      ["details"],
      { current: true },
      "details",
    ],
    [
      "a completed recording that has no Transcript tab",
      ["notes", "details"],
      { recordingCompleted: true },
      "notes",
    ],
    ["nothing applies: Transcript", [], {}, "transcript"],
  ];
  it.each(rows)("%s", (_name, available, facts, expected) => {
    expect(defaultTab(available, facts)).toBe(expected);
  });
  it("opens a recording hearing on Transcript in 2a, finished or not", () => {
    expect(defaultTab(["transcript"], { recordingCompleted: true })).toBe(
      "transcript"
    );
    expect(defaultTab(["transcript"], { recordingCompleted: false })).toBe(
      "transcript"
    );
  });
});

describe("tabHref", () => {
  it("is /hearing/<id>/<tab>, with a Notes section after it", () => {
    expect(tabHref("abc", "transcript")).toBe("/hearing/abc/transcript");
    expect(tabHref("current", "details")).toBe("/hearing/current/details");
    expect(tabHref("current", "notes", "judge s notes")).toBe(
      "/hearing/current/notes/judge%20s%20notes"
    );
  });
  it("gives a section only to Notes", () => {
    expect(tabHref("abc", "details", "x")).toBe("/hearing/abc/details");
  });
  it("has a label for every tab", () => {
    expect(TAB_LABELS).toEqual({
      transcript: "Transcript",
      notes: "Notes",
      decision: "Decision",
      details: "Details",
    });
  });
});

describe("parseTabSegments", () => {
  it.each([
    [[], { kind: "none" }],
    [["transcript"], { kind: "tab", tab: "transcript" }],
    [["notes"], { kind: "tab", tab: "notes" }],
    [
      ["notes", "section-2"],
      { kind: "tab", tab: "notes", section: "section-2" },
    ],
    [
      ["notes", "judge%20s%20notes"],
      { kind: "tab", tab: "notes", section: "judge s notes" },
    ],
    [["notes", "100%"], { kind: "tab", tab: "notes", section: "100%" }],
    [["decision"], { kind: "tab", tab: "decision" }],
    [["details"], { kind: "tab", tab: "details" }],
    [["audio"], { kind: "unknown" }],
    [["Transcript"], { kind: "unknown" }],
    [["transcript", "x"], { kind: "unknown" }],
    [["details", "x"], { kind: "unknown" }],
    [["notes", "a", "b"], { kind: "unknown" }],
  ] as const)("reads %j", (segments, expected) => {
    expect(parseTabSegments(segments)).toEqual(expected);
  });
});
