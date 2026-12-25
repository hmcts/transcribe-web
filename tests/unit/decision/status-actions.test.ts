import { describe, expect, it } from "vitest";
import { STATUS_LABELS } from "@/components/ui/status-badge";
import {
  headerAction,
  NEW_VERSION_BODY,
  NEW_VERSION_TITLE,
  newVersionDoneText,
  railContent,
} from "@/lib/decision/status-actions";
import type { DecisionState } from "@/lib/decision/types";
import { journeySteps } from "@/lib/workspace/journey";
import { headerStatus } from "@/lib/workspace/status";

// DIAAT-542 (decision-14): what the rail and the header offer for each state. A table of
// (state, has gaps) to the rail's content and (state, which tab) to the header's action.

const GAP = {
  tag: "Appellant",
  label: "Appellant name",
  kind: "question",
} as const;

describe("railContent: (state, has gaps) to the rail's button and line", () => {
  it.each<[DecisionState, boolean, string, boolean, boolean]>([
    // state, gaps, label, primary, has a paragraph
    ["none", true, "Mark as ready to issue", false, false],
    ["none", false, "Mark as ready to issue", true, false],
    ["draft", true, "Mark as ready to issue", false, false],
    ["draft", false, "Mark as ready to issue", true, false],
    ["ready", false, "Mark as issued", true, true],
    // A ready decision with gaps cannot exist (the server reads it back as draft); the rail still
    // follows the state it was given and never invents a readiness of its own.
    ["ready", true, "Mark as issued", true, true],
    ["issued", false, "Make a new version", false, false],
    ["issued", true, "Make a new version", false, false],
  ])("%s, gaps %s -> %s (primary %s, line %s)", (state, gaps, label, primary, line) => {
    const content = railContent({ state, gaps: gaps ? [GAP] : [] });
    expect(content.action.label).toBe(label);
    expect(content.action.primary).toBe(primary);
    expect(content.paragraph !== null).toBe(line);
  });

  it("says the ready line in the spec's words", () => {
    expect(railContent({ state: "ready", gaps: [] }).paragraph).toBe(
      "Download it for signing, or send it on. Mark it as issued once it has gone out."
    );
  });

  it("has no action that is a disabled primary: the model has no disabled flag at all", () => {
    for (const state of ["none", "draft", "ready", "issued"] as const) {
      for (const gaps of [[], [GAP]]) {
        expect(Object.keys(railContent({ state, gaps }).action).sort()).toEqual(
          ["kind", "label", "primary"]
        );
      }
    }
  });
});

describe("headerAction: (state, on the Decision tab) to the header's one action", () => {
  it.each<[DecisionState | null, boolean, string | null, boolean | null]>([
    // state, on the Decision tab, label, primary
    ["issued", false, "Download decision", false],
    ["issued", true, "Download decision", false],
    ["ready", false, "Mark as issued", true],
    ["ready", true, "Mark as issued", true],
    ["draft", false, "Continue decision", true],
    ["draft", true, null, null],
    ["none", false, "Open decision", true],
    ["none", true, null, null],
    [null, false, null, null],
    [null, true, null, null],
  ])("%s, on the tab %s -> %s", (state, onDecisionTab, label, primary) => {
    const action = headerAction({ state, onDecisionTab });
    expect(action?.label ?? null).toBe(label);
    expect(action?.primary ?? null).toBe(primary);
  });

  it("makes Open decision and Continue decision links, and the rest buttons", () => {
    expect(headerAction({ state: "none", onDecisionTab: false })?.link).toBe(
      true
    );
    expect(headerAction({ state: "draft", onDecisionTab: false })?.link).toBe(
      true
    );
    expect(headerAction({ state: "ready", onDecisionTab: false })?.link).toBe(
      false
    );
    expect(headerAction({ state: "issued", onDecisionTab: false })?.link).toBe(
      false
    );
  });
});

describe("the new version dialog's words", () => {
  it("names the thing and says what is kept", () => {
    expect(NEW_VERSION_TITLE).toBe("Make a new version?");
    expect(NEW_VERSION_BODY).toBe(
      "The issued decision is kept. You'll edit a new draft copy of it."
    );
    expect(newVersionDoneText(5)).toBe(
      "New draft made from the issued decision. Saved as version 5."
    );
    // A number is never invented.
    expect(newVersionDoneText(null)).not.toMatch(/version \d/);
  });
});

describe("the badge words come from the decision state (D3)", () => {
  it.each<[DecisionState | null, string]>([
    [null, "Draft"],
    ["none", "Draft"],
    ["draft", "Drafting decision"],
    ["ready", "Ready to issue"],
    ["issued", "Issued"],
  ])("%s -> %s", (state, word) => {
    expect(STATUS_LABELS[headerStatus(null, state).status]).toBe(word);
  });
});

describe("the journey's Decision and Issued steps", () => {
  const steps = (
    state: DecisionState,
    subject: "hearing" | "current" = "hearing"
  ) =>
    journeySteps({
      subject,
      hearing: null,
      decisionTab: true,
      dictation: false,
      decisionDone: state === "ready" || state === "issued",
      issued: state === "issued",
    }).map((step) => `${step.id}:${step.done ? "done" : "todo"}`);

  it.each<[DecisionState, string[]]>([
    ["none", ["record:todo", "decision:todo", "issued:todo"]],
    ["draft", ["record:todo", "decision:todo", "issued:todo"]],
    ["ready", ["record:todo", "decision:done", "issued:todo"]],
    ["issued", ["record:todo", "decision:done", "issued:done"]],
  ])("%s", (state, expected) => {
    expect(steps(state)).toEqual(expected);
  });

  it("adds neither step for the live draft, where nothing can be stored", () => {
    expect(steps("none", "current").join()).not.toMatch(/decision|issued/);
  });
});
