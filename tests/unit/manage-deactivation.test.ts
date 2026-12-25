import { describe, expect, it } from "vitest";
import { ROLE_GRANTS } from "@/lib/access/assignable-roles";
import {
  canDeactivateHere,
  deactivateDialogText,
  reactivatedText,
  removeRoleDialogText,
} from "@/lib/manage/deactivation";
import { personLabels, resultsStatus } from "@/lib/manage/people";

// manageother-32 (D35): when People offers Deactivate, and what the dialogs say.

const IAC = { code: "IAC", name: "Immigration and Asylum Chamber" };
const at = (role: string) => ({ id: `as-${role}`, jurisdiction: IAC, role });
const base: Parameters<typeof canDeactivateHere>[0] = {
  id: "u-1",
  pending: false,
  is_active: true,
  assignments: [],
};
const assignable = ["Judge", "LegalTextManager"];

describe("canDeactivateHere", () => {
  const cases: [string, Partial<typeof base>, string | undefined, boolean][] = [
    ["a Judge wholly here", { assignments: [at("Judge")] }, "me", true],
    ["a person with no roles", {}, "me", true],
    [
      "two roles the caller may give",
      { assignments: [at("Judge"), at("LegalTextManager")] },
      "me",
      true,
    ],
    [
      "a visible administrator role",
      { assignments: [at("Judge"), at("JurisdictionAdministrator")] },
      "me",
      false,
    ],
    [
      "the caller's own row",
      { id: "me", assignments: [at("Judge")] },
      "me",
      false,
    ],
    ["someone who has not signed in", { pending: true }, "me", false],
    ["someone already deactivated", { is_active: false }, "me", false],
    [
      "a caller whose id is not known",
      { assignments: [at("Judge")] },
      undefined,
      true,
    ],
  ];
  it.each(cases)("%s", (_name, over, myId, expected) => {
    expect(canDeactivateHere({ ...base, ...over }, { assignable, myId })).toBe(
      expected
    );
  });

  it("offers nothing when the API has not said what the caller may give, and someone holds a role", () => {
    expect(
      canDeactivateHere(
        { ...base, assignments: [at("Judge")] },
        { assignable: [], myId: "me" }
      )
    ).toBe(false);
  });
});

describe("the dialog words", () => {
  it("names the person and says the deactivation is everywhere", () => {
    const text = deactivateDialogText("Anna Judge");
    expect(text.title).toBe("Deactivate Anna Judge?");
    expect(text.description).toBe(
      "They won’t be able to use BenchNotes until they’re reactivated. Their roles are kept. This switches off their account everywhere, in every jurisdiction."
    );
    expect(reactivatedText("Anna Judge")).toBe(
      "Reactivated Anna Judge. Their roles are back."
    );
  });

  it("asks about someone else's role in the third person", () => {
    expect(
      removeRoleDialogText({
        person: { name: "Anna Judge", email: "a@x.test" },
        assignment: { role: "Judge", jurisdiction: IAC },
        isMe: false,
        jurisdictionName: IAC.name,
      })
    ).toEqual({
      title: "Remove Judge?",
      description:
        "Anna Judge will no longer be a judge in Immigration and Asylum Chamber.",
    });
  });

  it("asks about the caller's own role in the first person, with what it gives", () => {
    const text = removeRoleDialogText({
      person: { name: "Some One", email: "s@x.test" },
      assignment: { role: "Judge", jurisdiction: IAC },
      isMe: true,
      jurisdictionName: IAC.name,
    });
    expect(text.title).toBe("Remove your own Judge role?");
    expect(text.description).toBe(
      `You’ll lose access to ${ROLE_GRANTS.Judge} in Immigration and Asylum Chamber straight away. Another administrator would have to give it back.`
    );
  });

  it("does not guess what a role the web has no line for gives, and falls back to the code", () => {
    const text = removeRoleDialogText({
      person: { name: null, email: "s@x.test" },
      assignment: { role: "SomethingNew", jurisdiction: IAC },
      isMe: true,
      jurisdictionName: null,
    });
    expect(text.description).toContain("what that role lets you do in IAC");
  });
});

describe("telling people apart", () => {
  it("adds the email only where two people on the page share a name", () => {
    const labelOf = personLabels([
      { id: "1", name: "Sam Judge", email: "sam1@x.test" },
      { id: "2", name: " sam judge ", email: "sam2@x.test" },
      { id: "3", name: "Anna Judge", email: "anna@x.test" },
      { id: "4", name: null, email: "none@x.test" },
    ]);
    expect(labelOf({ name: "Sam Judge", email: "sam1@x.test" })).toBe(
      "Sam Judge (sam1@x.test)"
    );
    expect(labelOf({ name: " sam judge ", email: "sam2@x.test" })).toBe(
      "sam judge (sam2@x.test)"
    );
    expect(labelOf({ name: "Anna Judge", email: "anna@x.test" })).toBe(
      "Anna Judge"
    );
    expect(labelOf({ name: null, email: "none@x.test" })).toBe("none@x.test");
  });

  it("says what a search found", () => {
    expect(resultsStatus(0)).toBe("No people match");
    expect(resultsStatus(1)).toBe("1 person matches");
    expect(resultsStatus(7)).toBe("7 people match");
  });
});
