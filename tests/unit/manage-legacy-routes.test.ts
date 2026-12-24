import { describe, expect, it } from "vitest";
import { manageHrefFor } from "@/lib/manage/legacy-routes";
import { legacyRouteOf, targetOf } from "@/lib/routes/redirects";

// DIAAT-564 M-1, D18: where an old /admin address goes.

describe("manageHrefFor", () => {
  it.each([
    ["?tab=document-content", "/manage/lists"],
    ["?tab=templates", "/manage/templates"],
    ["?tab=users", "/manage/people"],
    ["?tab=approvals", "/manage/requests"],
    ["?tab=jurisdictions", "/manage/jurisdictions"],
    ["?tab=user-accounts", "/manage/accounts"],
    ["?tab=super-admins", "/manage/admins"],
    ["?tab=feature-flags", "/manage/flags"],
    ["?tab=feedback", "/manage/feedback"],
  ])("sends %s to %s", (search, to) => {
    expect(manageHrefFor(search)).toBe(to);
    // With or without its `?`.
    expect(manageHrefFor(search.slice(1))).toBe(to);
  });

  it("sends the approvers' email link, with the request, to that request (DIAAT-398)", () => {
    expect(manageHrefFor("?tab=approvals&request=abc")).toBe(
      "/manage/requests/abc"
    );
    expect(manageHrefFor("?request=abc&tab=approvals")).toBe(
      "/manage/requests/abc"
    );
  });

  it("passes the request through as one opaque path segment, whatever it holds", () => {
    expect(manageHrefFor("?tab=approvals&request=6f1c2d3e-4b5a")).toBe(
      "/manage/requests/6f1c2d3e-4b5a"
    );
    expect(
      manageHrefFor(
        `?tab=approvals&request=${encodeURIComponent("../../people?x=1#y")}`
      )
    ).toBe("/manage/requests/..%2F..%2Fpeople%3Fx%3D1%23y");
  });

  it("sends an empty request to the list of requests", () => {
    expect(manageHrefFor("?tab=approvals&request=")).toBe("/manage/requests");
  });

  it("ignores a request on any other tab", () => {
    expect(manageHrefFor("?tab=users&request=abc")).toBe("/manage/people");
    expect(manageHrefFor("?request=abc")).toBe("/manage");
  });

  it.each([
    "",
    "?",
    "?tab=",
    "?tab=nothing",
    "?tab=constructor",
    "?tab=__proto__",
    "?x=1",
  ])("sends %j, with no tab or an unknown one, to /manage", (search) => {
    expect(manageHrefFor(search)).toBe("/manage");
  });

  it("drops every other parameter", () => {
    expect(manageHrefFor("?tab=users&q=smith&page=2")).toBe("/manage/people");
  });

  it("is the target of the registry row for /admin, which leaves it to this function", () => {
    const row = legacyRouteOf("/admin");
    expect(row?.when).toBe("redesign_manage");
    expect(row && targetOf(row, "/admin")).toBeNull();
  });
});
