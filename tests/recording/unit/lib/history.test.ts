import { describe, expect, it } from "vitest";
import { describeHistoryAction } from "@/lib/recording/history";

describe("describeHistoryAction: decision actions", () => {
  it.each([
    ["decision.ready", "Marked as ready to issue"],
    ["decision.issue", "Marked as issued"],
    ["decision.reopen", "Made a new version of the decision"],
    ["decision.export", "Downloaded the decision"],
    ["decision.restore", "Restored a version of the decision"],
  ])("labels %s", (action, label) => {
    expect(describeHistoryAction(action)).toBe(label);
  });
});

describe("describeHistoryAction: hearing.edit kinds", () => {
  it.each([
    ["case_reference", "Case reference changed"],
    ["template", "Template changed"],
    ["hearing_date", "Hearing date changed"],
    ["workspace_created", "Workspace created"],
    ["workspace_cleared", "Workspace cleared"],
  ])("labels kind %s", (kind, label) => {
    expect(describeHistoryAction("hearing.edit", kind)).toBe(label);
  });

  it.each([
    ["something_new"],
    [""],
    [null],
    [undefined],
  ])("never reads kind %j as a hearing date change", (kind) => {
    const label = describeHistoryAction("hearing.edit", kind);
    expect(label).toBe("Hearing changed");
    expect(label).not.toMatch(/date/i);
  });
});
