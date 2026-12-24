import { describe, expect, it } from "vitest";
import {
  isNoContextPage,
  isNoMaterialPage,
  isPublicContentPage,
  NO_CONTEXT_PAGES,
  NO_MATERIAL_PAGES,
  PUBLIC_CONTENT_PAGES,
} from "@/lib/public-pages";

describe("the pages that open before the usual gates (D26)", () => {
  it("opens exactly privacy, cookies, the accessibility statement and the signed-out page signed out", () => {
    expect([...PUBLIC_CONTENT_PAGES].sort()).toEqual([
      "/accessibility",
      "/cookies",
      "/privacy",
      "/signed-out",
    ]);
  });

  describe("isPublicContentPage", () => {
    it.each([
      "/privacy",
      "/cookies",
      "/accessibility",
      "/cookies/x",
      "/privacy/",
    ])("is true for %s", (path) =>
      expect(isPublicContentPage(path)).toBe(true));

    it.each([
      "/",
      "/help",
      "/support",
      "/account",
      "/your-details",
      "/admin",
      "/unauthorised",
      "/coming-soon",
      "/cookiesx",
      "/privacy-notice",
      "/x/privacy",
      "",
      null,
    ])("is false for %s", (path) =>
      expect(isPublicContentPage(path)).toBe(false));
  });

  describe("isNoContextPage (signed in, no working context)", () => {
    it.each([
      "/help",
      "/privacy",
      "/cookies",
      "/accessibility",
      "/coming-soon",
      "/help/x",
    ])("is true for %s", (path) => expect(isNoContextPage(path)).toBe(true));

    // /support and /unauthorised were retired (DIAAT-553): they redirect before the page.
    it.each([
      "/",
      "/support",
      "/unauthorised",
      "/account",
      "/your-details",
      "/admin",
      "/record",
      "/helpful",
      null,
    ])("is false for %s", (path) => expect(isNoContextPage(path)).toBe(false));

    it("holds every public content page", () => {
      for (const page of PUBLIC_CONTENT_PAGES)
        expect(NO_CONTEXT_PAGES).toContain(page);
    });
  });

  describe("isNoMaterialPage (does not wait for a jurisdiction's material)", () => {
    it.each([
      "/privacy",
      "/cookies",
      "/accessibility",
      "/coming-soon",
      "/admin",
      "/admin/users",
      "/manage",
      "/manage/people",
      "/manage/requests/abc",
    ])("is true for %s", (path) => expect(isNoMaterialPage(path)).toBe(true));

    // Help's topics read hasHearingRecordings, wording and flags from the material.
    it.each([
      "/help",
      "/help/x",
      "/support",
      "/unauthorised",
      "/",
      "/account",
      "/your-details",
      "/adminx",
      "/managex",
      null,
    ])("is false for %s", (path) => expect(isNoMaterialPage(path)).toBe(false));

    it("is the no-context list without Help, plus the admin and Manage areas", () => {
      expect([...NO_MATERIAL_PAGES].sort()).toEqual(
        [
          ...NO_CONTEXT_PAGES.filter((page) => page !== "/help"),
          "/admin",
          "/manage",
        ].sort()
      );
    });
  });
});
