import { describe, expect, it } from "vitest";
import type { AdminJurisdiction } from "@/lib/admin-jurisdictions-api";
import {
  conflictMessage,
  downConfirm,
  isDirty,
  isGoingLive,
  isStaleVersion,
  movesLiveDown,
  mustNameCaseReference,
  otherProblems,
  readinessChecklist,
  savedMessage,
  signOffComplete,
  stageNoticeWho,
  valuesOf,
} from "@/lib/manage/jurisdiction-edit";

// manageother-18: the Edit page's rules, without the page.

const BASE: AdminJurisdiction = {
  code: "ET",
  name: "Employment Tribunal",
  stage: "draft",
  enabled: true,
  settings: { wording: {}, features: { hearing_recordings: false } },
  member_count: 0,
  version: "v1",
};

describe("valuesOf and isDirty", () => {
  it("reads blank display name and service as none, and a missing stage as Live (an API before stages)", () => {
    const { stage: _stage, ...before } = BASE;
    expect(
      valuesOf({ ...before, display_name: null, service: null })
    ).toMatchObject({
      displayName: "",
      service: "",
      stage: "live",
      recordings: false,
    });
  });

  it("is clean for the stored values, and ignores blank wording and key order", () => {
    const stored = valuesOf({
      ...BASE,
      settings: { wording: { a: "x", b: "y" } },
    });
    expect(isDirty({ ...stored }, stored)).toBe(false);
    expect(
      isDirty({ ...stored, wording: { b: "y", a: "x", c: "  " } }, stored)
    ).toBe(false);
    expect(isDirty({ ...stored, wording: { a: "x", b: "z" } }, stored)).toBe(
      true
    );
    expect(isDirty({ ...stored, name: "Other" }, stored)).toBe(true);
    expect(isDirty({ ...stored, signOffConfirmed: true }, stored)).toBe(true);
  });
});

describe("going Live and the sign-off", () => {
  const stored = BASE;
  it("is going Live only from another stage, and only when stages are reported", () => {
    const values = { ...valuesOf(stored), stage: "live" as const };
    expect(isGoingLive(stored, values, true)).toBe(true);
    expect(isGoingLive(stored, values, false)).toBe(false);
    expect(isGoingLive({ ...stored, stage: "live" }, values, true)).toBe(false);
    expect(isGoingLive(stored, { ...values, stage: "test" }, true)).toBe(false);
  });

  it("needs a name and the box", () => {
    const v = valuesOf(stored);
    expect(signOffComplete(v)).toBe(false);
    expect(signOffComplete({ ...v, signOffName: "A Lead" })).toBe(false);
    expect(signOffComplete({ ...v, signOffConfirmed: true })).toBe(false);
    expect(
      signOffComplete({ ...v, signOffName: " A Lead ", signOffConfirmed: true })
    ).toBe(true);
  });
});

describe("moving a Live jurisdiction down or off", () => {
  const live: AdminJurisdiction = { ...BASE, stage: "live" };
  it("asks for Live to Test, to Draft and switched off, but not for other edits", () => {
    const v = valuesOf(live);
    expect(movesLiveDown(live, v)).toBe(false);
    expect(movesLiveDown(live, { ...v, stage: "test" })).toBe(true);
    expect(movesLiveDown(live, { ...v, stage: "draft" })).toBe(true);
    expect(movesLiveDown(live, { ...v, enabled: false })).toBe(true);
    expect(movesLiveDown(live, { ...v, name: "x" })).toBe(false);
  });

  it("does not ask for one that is not reachable already, or is not Live", () => {
    const v = valuesOf(BASE);
    expect(movesLiveDown(BASE, { ...v, enabled: false })).toBe(false);
    const off: AdminJurisdiction = { ...live, enabled: false };
    expect(movesLiveDown(off, { ...valuesOf(off), stage: "draft" })).toBe(
      false
    );
  });

  it("words the confirm as the prototype does", () => {
    const live: AdminJurisdiction = { ...BASE, stage: "live" };
    const v = valuesOf(live);
    expect(downConfirm(live, { ...v, stage: "test" })).toEqual({
      title: "Move ET to Test?",
      body: "Only its administrators and test group will see Employment Tribunal. Its judges and legal text managers lose access straight away. Their work is kept.",
      confirm: "Move to Test",
    });
    expect(downConfirm(live, { ...v, stage: "draft" })).toMatchObject({
      title: "Move ET to Draft?",
      confirm: "Move to Draft",
    });
    expect(downConfirm(live, { ...v, enabled: false })).toMatchObject({
      title: "Switch ET off?",
      confirm: "Switch it off",
    });
  });
});

describe("the readiness checklist", () => {
  const stored: AdminJurisdiction = {
    ...BASE,
    problems: [
      "Add the screen wording for: Under the service name.",
      "Add what a case reference is called.",
      "Assign at least one jurisdiction admin.",
    ],
  };
  const done = (list: ReturnType<typeof readinessChecklist>) =>
    Object.fromEntries(list.map((item) => [item.key, item.done]));

  it("follows the API's problems for the administrator, and the form for the rest", () => {
    expect(done(readinessChecklist(stored, valuesOf(stored), true))).toEqual({
      administrator: false,
      caseReference: false,
      signOff: false,
    });
    const ready = { ...stored, problems: [] };
    expect(done(readinessChecklist(ready, valuesOf(ready), true))).toEqual({
      administrator: true,
      caseReference: false,
      signOff: false,
    });
  });

  it("counts a case reference name that is typed, held in the new setting, or migrated from the old key", () => {
    const typed = {
      ...valuesOf(stored),
      caseReferenceName: " Appeal number ",
    };
    expect(done(readinessChecklist(stored, typed, true)).caseReference).toBe(
      true
    );
    const newSetting = {
      ...stored,
      settings: {
        ...stored.settings,
        case_reference: { name: "Appeal number" },
      },
      resolved_settings: {},
    } as AdminJurisdiction;
    expect(
      done(readinessChecklist(newSetting, valuesOf(newSetting), true))
        .caseReference
    ).toBe(true);
    const migrated = {
      ...stored,
      settings: { wording: { "records.column_title": "Claim number" } },
      resolved_settings: { case_reference_name: "Claim number" },
    } as AdminJurisdiction;
    expect(
      done(readinessChecklist(migrated, valuesOf(migrated), true)).caseReference
    ).toBe(true);
    // A blank in the new setting is none.
    const blank = {
      ...stored,
      settings: { ...stored.settings, case_reference: { name: "  " } },
      resolved_settings: {},
    } as AdminJurisdiction;
    expect(
      done(readinessChecklist(blank, valuesOf(blank), true)).caseReference
    ).toBe(false);
  });

  it("counts the sign-off only when going Live with it complete", () => {
    const live = { ...valuesOf(stored), stage: "live" as const };
    expect(done(readinessChecklist(stored, live, true)).signOff).toBe(false);
    expect(
      done(
        readinessChecklist(
          stored,
          { ...live, signOffName: "A Lead", signOffConfirmed: true },
          true
        )
      ).signOff
    ).toBe(true);
  });

  it("lists the API's problems that the checklist has no item for", () => {
    expect(otherProblems(stored)).toEqual([
      "Add the screen wording for: Under the service name.",
    ]);
    expect(otherProblems(BASE)).toEqual([]);
  });

  it("says who sees a Draft and a Test jurisdiction, and nothing for a Live one", () => {
    expect(stageNoticeWho("draft")).toBe("Only its administrators can see it.");
    expect(stageNoticeWho("test")).toBe(
      "Its administrators and test group can see it."
    );
    expect(stageNoticeWho("live")).toBeNull();
  });
});

describe("the words of a refusal and of a save", () => {
  it("tells a stale version (409) from a code that already exists", () => {
    expect(isStaleVersion({ status: 409, code: "edit_conflict" })).toBe(true);
    expect(isStaleVersion({ status: 409 })).toBe(true);
    expect(isStaleVersion({ status: 409, code: "already_exists" })).toBe(false);
    expect(isStaleVersion({ status: 400 })).toBe(false);
    expect(isStaleVersion(null)).toBe(false);
  });

  it("names the code", () => {
    expect(conflictMessage("ET")).toBe(
      "ET was changed by someone else meanwhile; load it again"
    );
    expect(savedMessage("ET", "live")).toBe("ET saved. It’s live.");
    expect(savedMessage("ET", "test")).toBe("ET saved.");
  });
});

describe("when the case reference name must be given (BD-22)", () => {
  const draft = BASE;
  const values = valuesOf(draft);
  it("is required only when the save moves the jurisdiction out of Draft", () => {
    expect(mustNameCaseReference(draft, values, true)).toBe(false);
    expect(
      mustNameCaseReference(draft, { ...values, stage: "test" }, true)
    ).toBe(true);
    expect(
      mustNameCaseReference(draft, { ...values, stage: "live" }, true)
    ).toBe(true);
  });

  it("is never required of a Test or Live jurisdiction, or on an API without stages", () => {
    const live = { ...draft, stage: "live" as const };
    expect(mustNameCaseReference(live, valuesOf(live), true)).toBe(false);
    expect(
      mustNameCaseReference(live, { ...valuesOf(live), stage: "draft" }, true)
    ).toBe(false);
    const test = { ...draft, stage: "test" as const };
    expect(
      mustNameCaseReference(test, { ...valuesOf(test), stage: "live" }, true)
    ).toBe(false);
    expect(
      mustNameCaseReference(draft, { ...values, stage: "live" }, false)
    ).toBe(false);
  });
});
