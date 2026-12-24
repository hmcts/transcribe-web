import { describe, expect, it } from "vitest";
import {
  canRemoveAssignment,
  canTestAssignment,
  chipText,
  emptyText,
  initialsOf,
  personTitle,
  statusOf,
} from "@/lib/manage/people";

// manageother-8: what the People table works out for a row, apart from drawing it.

const IAC = { code: "IAC", name: "Immigration and Asylum Chamber" };
const ET = { code: "ET", name: "Employment Tribunal" };

describe("personTitle and initialsOf", () => {
  it("uses the name, else the email, as the title", () => {
    expect(personTitle({ name: "Anna Judge", email: "a@x.test" })).toBe(
      "Anna Judge"
    );
    expect(personTitle({ name: null, email: "a@x.test" })).toBe("a@x.test");
    expect(personTitle({ name: "  ", email: "a@x.test" })).toBe("a@x.test");
  });

  it("takes up to two initials, from the name or the start of the email", () => {
    expect(initialsOf({ name: "Anna Judge", email: "a@x.test" })).toBe("AJ");
    expect(initialsOf({ name: "Prince", email: "p@x.test" })).toBe("P");
    expect(initialsOf({ name: "Anna Maria Judge", email: "a@x.test" })).toBe(
      "AM"
    );
    expect(initialsOf({ name: null, email: "anna.judge@x.test" })).toBe("AJ");
    expect(initialsOf({ name: null, email: "bob@x.test" })).toBe("B");
  });
});

describe("chipText", () => {
  it("is the role's label, with the jurisdiction only when it is not the page's own", () => {
    expect(
      chipText({ role: "LegalTextManager", jurisdiction: IAC }, "IAC")
    ).toBe("Legal text manager");
    expect(chipText({ role: "Judge", jurisdiction: ET }, "IAC")).toBe(
      "Judge in ET"
    );
    expect(chipText({ role: "Judge", jurisdiction: null }, "IAC")).toBe(
      "Judge in All jurisdictions"
    );
    expect(chipText({ role: "Judge", jurisdiction: IAC }, null)).toBe(
      "Judge in IAC"
    );
  });
});

describe("what can be changed on a chip", () => {
  const rules = {
    assignable: ["Judge", "LegalTextManager"],
    testerRoles: ["Judge"],
    scope: ["IAC"],
  };

  it("removes only an assignable role in the caller's jurisdiction", () => {
    expect(
      canRemoveAssignment({ role: "Judge", jurisdiction: IAC }, rules)
    ).toBe(true);
    expect(
      canRemoveAssignment({ role: "Judge", jurisdiction: ET }, rules)
    ).toBe(false);
    expect(
      canRemoveAssignment({ role: "Judge", jurisdiction: null }, rules)
    ).toBe(false);
    expect(
      canRemoveAssignment(
        { role: "JurisdictionAdministrator", jurisdiction: IAC },
        rules
      )
    ).toBe(false);
  });

  it("puts in the test group only a removable role the API says can be in it", () => {
    expect(canTestAssignment({ role: "Judge", jurisdiction: IAC }, rules)).toBe(
      true
    );
    expect(
      canTestAssignment({ role: "LegalTextManager", jurisdiction: IAC }, rules)
    ).toBe(false);
    expect(canTestAssignment({ role: "Judge", jurisdiction: ET }, rules)).toBe(
      false
    );
    expect(
      canTestAssignment(
        { role: "Judge", jurisdiction: IAC },
        { ...rules, testerRoles: [] }
      )
    ).toBe(false);
  });
});

describe("statusOf and emptyText", () => {
  it("reads a pending account as not signed in yet, whatever is_active says", () => {
    expect(statusOf({ pending: true, is_active: false })).toBe("pending");
    expect(statusOf({ pending: true, is_active: true })).toBe("pending");
    expect(statusOf({ pending: false, is_active: true })).toBe("active");
    expect(statusOf({ pending: false, is_active: false })).toBe("deactivated");
  });

  it("says what narrowed an empty list, the search first", () => {
    expect(emptyText({ search: "x", testGroupOnly: true })).toBe(
      "Nobody matches that search."
    );
    expect(emptyText({ search: "", testGroupOnly: true })).toBe(
      "Nobody is in the test group yet."
    );
    expect(emptyText({ search: "", testGroupOnly: false })).toBe(
      "No users yet."
    );
  });
});
