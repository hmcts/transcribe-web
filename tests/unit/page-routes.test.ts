import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_NOT_FOUND, PAGE_ROUTES, pageRouteOf } from "@/lib/page-routes";

const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

// The API cannot check a page as it checks a failed call's route: the page is
// sent as its route, so nothing typed into an address goes with it.
describe("pageRouteOf", () => {
  const TYPED = "PA-05217-2025";

  // As Next.js routes app/: a page.js, .jsx, .ts or .tsx file; a (group),
  // @slot or _private folder adds nothing to the address.
  function pages(directory: string, route = ""): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      if (entry.isFile()) {
        return /^page\.[jt]sx?$/.test(entry.name) ? [route || "/"] : [];
      }
      if (!entry.isDirectory() || entry.name === "api") return [];
      if (/^[_@(]/.test(entry.name)) {
        return entry.name.startsWith("_")
          ? []
          : pages(join(directory, entry.name), route);
      }
      const part = entry.name.startsWith("[") ? ":id" : entry.name;
      return pages(join(directory, entry.name), `${route}/${part}`);
    });
  }

  it("knows every page in the app, and only those, whatever is in a part of its address that takes an id", () => {
    const routes = pages(join(process.cwd(), "app"));
    expect([...routes].sort()).toEqual([...PAGE_ROUTES].sort());
    for (const route of routes) {
      expect(pageRouteOf(route.replaceAll(":id", TYPED))).toBe(route);
    }
  });

  it.each([
    [`/recording/jobs/${TYPED}`, "/recording/jobs/:id"],
    [`/recording/jobs/${ID}`, "/recording/jobs/:id"],
    ["/recording/jobs/42/", "/recording/jobs/:id"],
    [`/record?case=${TYPED}#day-2`, "/record"],
    ["/", "/"],
  ])("gives %s as %s", (pathname, route) => {
    expect(pageRouteOf(pathname)).toBe(route);
  });

  // DIAAT-556: the hearing workspace. A hearing's id, a case reference typed in its place and the
  // word `current` are all `:id`, so none is kept; a tab or section that is not one is not a page.
  it.each([
    [`/hearing/${ID}`, "/hearing/:id"],
    [`/hearing/${TYPED}`, "/hearing/:id"],
    ["/hearing/current", "/hearing/:id"],
    [`/hearing/${TYPED}/transcript`, "/hearing/:id/transcript"],
    [`/hearing/${ID}/notes`, "/hearing/:id/notes"],
    [`/hearing/${ID}/notes/${TYPED}`, "/hearing/:id/notes/:id"],
    ["/hearing/current/notes/judge-s-notes?x=1#y", "/hearing/:id/notes/:id"],
    [`/hearing/${ID}/decision/`, "/hearing/:id/decision"],
    [`/hearing/${ID}/details`, "/hearing/:id/details"],
  ])("gives %s as %s", (pathname, route) => {
    expect(pageRouteOf(pathname)).toBe(route);
  });

  it.each([
    "/hearing",
    `/hearing/${ID}/audio`,
    `/hearing/${ID}/transcript/${TYPED}`,
    `/hearing/${ID}/details/${TYPED}`,
    `/hearing/${ID}/notes/${TYPED}/x`,
  ])("gives %s, which is no workspace page, as not found", (pathname) => {
    expect(pageRouteOf(pathname)).toBe(PAGE_NOT_FOUND);
  });

  // DIAAT-563: the Templates pages. A template's id (or whatever is typed where it goes) is never
  // kept, and `/admin/templates/new` is the upload page, not a template called "new".
  it.each([
    ["/admin/templates", "/admin/templates"],
    ["/admin/templates/new", "/admin/templates/new"],
    ["/admin/templates/new?x=1#y", "/admin/templates/new"],
    [`/admin/templates/${ID}`, "/admin/templates/:id"],
    [`/admin/templates/${TYPED}/fields`, "/admin/templates/:id/fields"],
    [`/admin/templates/${ID}/preview`, "/admin/templates/:id/preview"],
    [`/admin/templates/${ID}/publish/`, "/admin/templates/:id/publish"],
  ])("gives %s as %s", (pathname, route) => {
    expect(pageRouteOf(pathname)).toBe(route);
  });

  it.each([
    `/admin/templates/${ID}/history`,
    `/admin/templates/${TYPED}/fields/x`,
    `/admin/templates/${ID}/fields/x`,
  ])("gives %s, which is no page's, as not found", (pathname) => {
    expect(pageRouteOf(pathname)).toBe(PAGE_NOT_FOUND);
  });

  it("lists /admin/templates/new before /admin/templates/:id, which would also match it", () => {
    expect(PAGE_ROUTES.indexOf("/admin/templates/new")).toBeGreaterThan(-1);
    expect(PAGE_ROUTES.indexOf("/admin/templates/new")).toBeLessThan(
      PAGE_ROUTES.indexOf("/admin/templates/:id")
    );
  });

  // DIAAT-564: a static Manage address is itself, an item page is `:id`, and the catch-all
  // under /manage never keeps what was typed. Static entries come first in PAGE_ROUTES.
  it.each([
    ["/manage", "/manage"],
    ["/manage/people", "/manage/people"],
    ["/manage/wording", "/manage/wording"],
    ["/manage/jurisdictions/new", "/manage/jurisdictions/new"],
    [`/manage/jurisdictions/${TYPED}`, "/manage/jurisdictions/:id"],
    [`/manage/requests/${ID}`, "/manage/requests/:id"],
    [`/manage/requests/${ID}?x=1#y`, "/manage/requests/:id"],
    [`/manage/lists/${ID}`, "/manage/lists/:id"],
    [`/manage/${TYPED}`, "/manage/:id"],
    ["/manage/Requests", "/manage/:id"],
  ])("gives %s as %s", (pathname, route) => {
    expect(pageRouteOf(pathname)).toBe(route);
  });

  it.each([
    `/manage/${TYPED}/x`,
    "/manage/people/x",
    `/manage/accounts/${ID}`,
  ])("gives %s, which is no page's, as not found", (pathname) => {
    expect(pageRouteOf(pathname)).toBe(PAGE_NOT_FOUND);
  });

  it("lists every static /manage address before a dynamic one that would also match it", () => {
    const manage = PAGE_ROUTES.filter((route) => route.startsWith("/manage"));
    const wouldMatch = (dynamic: string, address: string) => {
      const wanted = dynamic.split("/");
      const parts = address.split("/");
      return (
        wanted.length === parts.length &&
        wanted.every((part, i) => part === ":id" || part === parts[i])
      );
    };
    for (const [at, route] of manage.entries()) {
      if (!route.includes(":id")) continue;
      for (const later of manage.slice(at + 1)) {
        expect(!later.includes(":id") && wouldMatch(route, later)).toBe(false);
      }
    }
  });

  it.each([
    `/${TYPED}`,
    `/hearings/${TYPED}`,
    `/recording/jobs/${TYPED}/day-2`,
    "/Record",
  ])("gives an address that is no page's, %s, as not found, keeping none of it", (pathname) => {
    expect(pageRouteOf(pathname)).toBe(PAGE_NOT_FOUND);
  });
});
