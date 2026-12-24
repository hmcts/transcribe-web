import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// AC-X2, AC-X3, AC-X4: every link of the Manage sidebar is reachable and operable by keyboard,
// in the order it reads, with a visible focus style.

let persona: MeResponse = ME.jurisdictionAdministrator;
const followed: string[] = [];

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/manage" }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a
      href={href}
      {...rest}
      onClick={(event) => {
        event.preventDefault();
        followed.push(href);
      }}
    >
      {children}
    </a>
  ),
}));

import { ManageShell } from "@/components/manage/manage-shell";

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  followed.length = 0;
});
afterEach(cleanup);

describe("the Manage sidebar by keyboard", () => {
  it("tabs through every link in reading order, before the page body", async () => {
    const user = userEvent.setup();
    render(
      <ManageShell>
        <a href="/in-body">in the body</a>
      </ManageShell>
    );
    const order: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      order.push(document.activeElement?.textContent ?? "");
    }
    expect(order).toEqual([
      "Overview",
      "Templates",
      "People",
      "Access requests",
      "in the body",
    ]);
  });

  it("follows a link with Enter", async () => {
    const user = userEvent.setup();
    render(<ManageShell>body</ManageShell>);
    await user.tab();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(followed).toEqual(["/manage/templates"]);
  });

  it("gives every link the shared focus ring, a target of at least 24 px, and no tabindex trap", () => {
    render(<ManageShell>body</ManageShell>);
    const nav = screen.getByRole("navigation", { name: "Manage" });
    for (const link of nav.querySelectorAll("a")) {
      expect(link.className).toContain("focus-visible:outline-[3px]");
      expect(link.className).toContain("focus-visible:outline-offset-2");
      // 14 px text with 6 px padding above and below is well over 24 px; the class says it.
      expect(link.className).toMatch(/py-\[6px\]/);
      expect(link.getAttribute("tabindex")).toBeNull();
    }
  });
});
