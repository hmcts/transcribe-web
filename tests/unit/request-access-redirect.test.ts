import { describe, expect, it, vi } from "vitest";

// content-8: the old Request access address keeps working (a bookmark, the account menu's
// link until the shell unit moves it) by sending the visitor to Your access.

const redirect = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  })
);
vi.mock("next/navigation", () => ({ redirect }));

import RequestAccessPage from "@/app/request-access/page";
import { pageRouteOf } from "@/lib/page-routes";
import { ROUTES } from "@/lib/routes";

describe("/request-access", () => {
  it("redirects to /account", () => {
    expect(() => RequestAccessPage()).toThrow("NEXT_REDIRECT /account");
    expect(redirect).toHaveBeenCalledWith("/account");
    expect(redirect).toHaveBeenCalledWith(ROUTES.yourAccess);
  });

  it("is still a listed page, as is /account, so page views keep their route", () => {
    expect(pageRouteOf("/request-access")).toBe("/request-access");
    expect(pageRouteOf("/account")).toBe("/account");
    expect(pageRouteOf("/account/")).toBe("/account");
  });
});
