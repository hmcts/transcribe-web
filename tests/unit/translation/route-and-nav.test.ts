import { describe, expect, it } from "vitest";
import { isPathAllowed, ruleFor } from "@/lib/access/routes";
import type { Permission } from "@/lib/access/types";
import { ROUTES } from "@/lib/routes";
import { navItemsFor } from "@/lib/shell/nav";

const canOnly =
  (...granted: Permission[]) =>
  (permission: Permission) =>
    granted.includes(permission);

const items = (can: (p: Permission) => boolean, on: boolean) =>
  navItemsFor({
    can,
    dictationEnabled: true,
    hasHearingRecordings: true,
    recordingsLabel: "Recordings",
    flag: (name) => name === "live_translation" && on,
  });

describe("live translation route", () => {
  it("needs translation.use", () => {
    expect(ROUTES.translation).toBe("/translation");
    expect(ruleFor("/translation")?.anyOf).toEqual(["translation.use"]);
    expect(isPathAllowed("/translation", canOnly("translation.use"))).toBe(
      true
    );
    expect(isPathAllowed("/translation", canOnly("dictation.use"))).toBe(false);
  });

  it("is in the nav only with the flag on and the permission held", () => {
    const find = (list: ReturnType<typeof items>) =>
      list.find((item) => item.id === "translation");
    const item = find(items(canOnly("translation.use"), true));
    expect(item).toMatchObject({
      label: "Live translation",
      href: "/translation",
    });
    expect(item?.matches("/translation")).toBe(true);
    expect(find(items(canOnly("translation.use"), false))).toBeUndefined();
    expect(find(items(canOnly("dictation.use"), true))).toBeUndefined();
  });
});
