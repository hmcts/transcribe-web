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

  it.each([
    `/${TYPED}`,
    `/hearings/${TYPED}`,
    `/recording/jobs/${TYPED}/day-2`,
    "/Record",
  ])("gives an address that is no page's, %s, as not found, keeping none of it", (pathname) => {
    expect(pageRouteOf(pathname)).toBe(PAGE_NOT_FOUND);
  });
});
