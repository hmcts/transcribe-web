import { describe, expect, it } from "vitest";
import { accessValueFor } from "@/lib/access/permissions";
import {
  isPathAllowed,
  landingAfterSwitch,
  ruleFor,
} from "@/lib/access/routes";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

describe("where a tab lands after a switch from Manage (DIAAT-564)", () => {
  const can = (persona: MeResponse) => accessValueFor(persona).can;
  const judge = can(ME.judge);
  const administrator = can(ME.jurisdictionAdministrator);
  const legal = can(ME.legalTextManager);
  const system = can(ME.sysadminOnly);

  it("is a rule of its own: the area opens with admin.access, the sections ask for their own permission", () => {
    expect(ruleFor("/manage")?.anyOf).toEqual(["admin.access"]);
    expect(ruleFor("/manage/people")?.prefix).toBe("/manage");
    expect(isPathAllowed("/manage/people", administrator)).toBe(true);
    expect(isPathAllowed("/manage/people", judge)).toBe(false);
  });

  it("stays on /manage, with its query, while the new context has admin.access", () => {
    expect(landingAfterSwitch("/manage", administrator)).toBe("/manage");
    expect(landingAfterSwitch("/manage", system, "?x=1")).toBe("/manage?x=1");
    expect(landingAfterSwitch("/manage", judge)).toBe("/");
  });

  it("stays on a section page if the new context can still use that section", () => {
    expect(landingAfterSwitch("/manage/people", administrator)).toBe(
      "/manage/people"
    );
    expect(landingAfterSwitch("/manage/lists", legal)).toBe("/manage/lists");
    expect(landingAfterSwitch("/manage/flags", system)).toBe("/manage/flags");
  });

  it("lands on /manage if the new context cannot use the section but can use Manage", () => {
    expect(landingAfterSwitch("/manage/people", legal)).toBe("/manage");
    expect(landingAfterSwitch("/manage/flags", administrator)).toBe("/manage");
  });

  it("lands on the home page if the new context can manage nothing at all", () => {
    expect(landingAfterSwitch("/manage/people", judge)).toBe("/");
    expect(landingAfterSwitch("/manage/requests/r1", judge)).toBe("/");
  });

  it("takes a page about one item to its section's list page if allowed, else /manage", () => {
    expect(landingAfterSwitch("/manage/requests/r1", administrator)).toBe(
      "/manage/requests"
    );
    expect(landingAfterSwitch("/manage/lists/42", legal)).toBe("/manage/lists");
    expect(landingAfterSwitch("/manage/jurisdictions/IAC", administrator)).toBe(
      "/manage"
    );
    expect(landingAfterSwitch("/manage/requests/r1", legal, "?x=1")).toBe(
      "/manage"
    );
  });

  it("lands on /manage for an address under it that is no section", () => {
    expect(landingAfterSwitch("/manage/wording", administrator)).toBe(
      "/manage"
    );
    expect(landingAfterSwitch("/manage/nothing/here", administrator)).toBe(
      "/manage"
    );
  });
});
