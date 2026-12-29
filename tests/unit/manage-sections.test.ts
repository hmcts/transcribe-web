import { describe, expect, it } from "vitest";
import { accessValueFor } from "@/lib/access/permissions";
import type { MeResponse } from "@/lib/access/types";
import {
  canUseSection,
  hasAnyManageSection,
  MANAGE_SECTIONS,
  manageSegments,
  sectionById,
  sectionOfPath,
  sectionsFor,
} from "@/lib/manage/sections";
import { ME } from "../access-helpers";

// DIAAT-564 M-1, S-6.1: which Manage sections a caller sees. Permissions only.

const idsFor = (persona: MeResponse) =>
  sectionsFor(accessValueFor(persona).can).map((section) => section.id);

describe("the Manage section table", () => {
  it("is in sidebar order, one row for each section, with its own route", () => {
    expect(MANAGE_SECTIONS.map((section) => section.id)).toEqual([
      "templates",
      "lists",
      "people",
      "requests",
      "jurisdictions",
      "accounts",
      "admins",
      "flags",
      "feedback",
    ]);
    expect(MANAGE_SECTIONS.map((section) => section.href)).toEqual([
      "/manage/templates",
      "/manage/lists",
      "/manage/people",
      "/manage/requests",
      "/manage/jurisdictions",
      "/manage/accounts",
      "/manage/admins",
      "/manage/flags",
      "/manage/feedback",
    ]);
  });

  it("works in this jurisdiction for the first four and for the whole service after", () => {
    expect(
      MANAGE_SECTIONS.map((section) => [section.id, section.scope])
    ).toEqual([
      ["templates", "jurisdiction"],
      ["lists", "jurisdiction"],
      ["people", "jurisdiction"],
      ["requests", "jurisdiction"],
      ["jurisdictions", "service"],
      ["accounts", "service"],
      ["admins", "service"],
      ["flags", "service"],
      ["feedback", "service"],
    ]);
  });

  it("labels the sections as the prototype does", () => {
    expect(MANAGE_SECTIONS.map((section) => section.label)).toEqual([
      "Templates",
      "Content lists",
      "People",
      "Access requests",
      "Jurisdictions",
      "All accounts",
      "Super administrators",
      "Feature flags",
      "Feedback",
    ]);
  });
});

describe("sectionsFor", () => {
  it.each([
    ["a judge", ME.judge, []],
    ["a legal text manager", ME.legalTextManager, ["lists"]],
    [
      "a jurisdiction administrator",
      ME.jurisdictionAdministrator,
      ["templates", "people", "requests"],
    ],
    [
      "a jurisdiction super administrator (not the approver: only an administrator is)",
      ME.jurisdictionSuperAdministrator,
      ["jurisdictions", "accounts"],
    ],
    [
      "a system administrator",
      ME.sysadminOnly,
      ["admins", "flags", "feedback"],
    ],
    ["someone with no access", ME.noAccess, []],
    // The same user acting in each of their roles: the sidebar follows the one active role.
    ["a multi-role user acting as a judge", ME.sysadminMultiAsJudge, []],
    [
      "a multi-role user acting as a super administrator",
      ME.sysadminMultiAsSuper,
      ["jurisdictions", "accounts"],
    ],
    [
      "a multi-role user acting as a system administrator",
      ME.sysadminMultiAsSystem,
      ["admins", "flags", "feedback"],
    ],
  ])("for %s shows %j", (_name, persona, shown) => {
    expect(idsFor(persona)).toEqual(shown);
  });

  it("shows the sections of every role's permissions merged, in sidebar order (the DIAAT-555 case)", () => {
    const merged = new Set<string>([
      ...ME.jurisdictionAdministrator.permissions,
      ...ME.legalTextManager.permissions,
      ...ME.jurisdictionSuperAdministrator.permissions,
      ...ME.sysadminOnly.permissions,
    ]);
    const sections = sectionsFor((permission) => merged.has(permission)).map(
      (section) => section.id
    );
    expect(sections).toEqual([
      "templates",
      "lists",
      "people",
      "requests",
      "jurisdictions",
      "accounts",
      "admins",
      "flags",
      "feedback",
    ]);
  });

  it("shows Jurisdictions for either of its two permissions", () => {
    const jurisdictions = sectionById("jurisdictions");
    if (!jurisdictions) throw new Error("no Jurisdictions section");
    for (const permission of [
      "jurisdictions.manage",
      "jurisdiction.create",
    ] as const) {
      expect(
        canUseSection(jurisdictions, (asked) => asked === permission)
      ).toBe(true);
    }
    expect(canUseSection(jurisdictions, () => false)).toBe(false);
  });
});

describe("hasAnyManageSection", () => {
  it.each([
    [ME.judge, false],
    [ME.noAccess, false],
    [ME.legalTextManager, true],
    [ME.jurisdictionAdministrator, true],
    [ME.sysadminOnly, true],
  ])("is %#: admin.access and at least one section", (persona, expected) => {
    expect(hasAnyManageSection(accessValueFor(persona).can)).toBe(expected);
  });

  it("is false for a section permission without admin.access", () => {
    expect(
      hasAnyManageSection((permission) => permission === "users.manage")
    ).toBe(false);
  });

  it("is false for admin.access alone", () => {
    expect(
      hasAnyManageSection((permission) => permission === "admin.access")
    ).toBe(false);
  });
});

describe("sectionOfPath and manageSegments", () => {
  it.each([
    ["/manage/people", "people"],
    ["/manage/requests/abc", "requests"],
    ["/manage/lists/7?x=1", "lists"],
    ["/manage/jurisdictions/new", "jurisdictions"],
    ["/manage/people/", "people"],
    ["/admin/templates", "templates"],
    ["/admin/templates/iac-dr/fields", "templates"],
  ])("puts %s in %s", (path, id) => {
    expect(sectionOfPath(path)?.id).toBe(id);
  });

  it.each([
    "/manage",
    "/manage/wording",
    "/manage/nothing",
    "/admin",
    "/managex/people",
    "/",
  ])("puts %s in no section", (path) => {
    expect(sectionOfPath(path)).toBeUndefined();
  });

  it("gives the parts after /manage, and none outside it", () => {
    expect(manageSegments("/manage")).toEqual([]);
    expect(manageSegments("/manage/requests/abc?x=1")).toEqual([
      "requests",
      "abc",
    ]);
    expect(manageSegments("/admin/people")).toEqual([]);
  });
});
