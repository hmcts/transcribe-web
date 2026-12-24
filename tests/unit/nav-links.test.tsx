import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// DIAAT-550b, S-0.2, AC-X4: what the redesigned navigation offers each kind of person, from
// permissions and flags only, and what it does while a session is live.

let mockPathname = "/";
let mockPersona: MeResponse = ME.judge;
let mockIsRecording = false;
let mockMode: string | null = null;
let mockProcessing = false;
let mockDictation = true;
let mockFlags: Record<string, boolean> = {};

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isRecording: mockIsRecording,
    selectedRecordingMode: mockMode,
    isProcessingTranscription: mockProcessing,
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => mockDictation,
  useRedesignFlag: (name: string) => mockFlags[name] ?? false,
}));

import { NavBadge, waitingRequestsLabel } from "@/components/shell/nav-badge";
import { NavLinks, useShellNav } from "@/components/shell/nav-links";

afterEach(() => {
  mockPathname = "/";
  mockPersona = ME.judge;
  mockIsRecording = false;
  mockMode = null;
  mockProcessing = false;
  mockDictation = true;
  mockFlags = {};
});

function links(): [string, string][] {
  const nav = screen.queryByRole("navigation", { name: "Main" });
  if (!nav) return [];
  return within(nav)
    .getAllByRole("link")
    .map((a) => [a.textContent ?? "", a.getAttribute("href") ?? ""]);
}

describe("NavLinks", () => {
  describe("with the Today and Hearings flags on", () => {
    const flags = { redesign_today: true, redesign_hearings: true };

    it("shows a judge Today and Hearings, and no Manage", () => {
      mockFlags = flags;
      render(<NavLinks />);
      expect(links()).toEqual([
        ["Today", "/today"],
        ["Hearings", "/hearings"],
      ]);
    });

    it.each([
      ["a legal text manager", ME.legalTextManager],
      ["a jurisdiction administrator", ME.jurisdictionAdministrator],
      ["a jurisdiction super administrator", ME.jurisdictionSuperAdministrator],
      ["a system administrator with no jurisdiction", ME.sysadminOnly],
    ])("shows %s Manage only", (_who, persona) => {
      mockFlags = flags;
      mockPersona = persona;
      render(<NavLinks />);
      expect(links()).toEqual([["Manage", "/admin"]]);
    });

    it("shows a user who holds the judge's and the administrator's permissions all three", () => {
      mockFlags = flags;
      mockPersona = {
        ...ME.judge,
        permissions: [...ME.judge.permissions, "admin.access"],
      };
      render(<NavLinks />);
      expect(links()).toEqual([
        ["Today", "/today"],
        ["Hearings", "/hearings"],
        ["Manage", "/admin"],
      ]);
    });

    it("follows the Manage flag for where Manage goes", () => {
      mockFlags = { ...flags, redesign_manage: true };
      mockPersona = ME.jurisdictionAdministrator;
      render(<NavLinks />);
      expect(links()).toEqual([["Manage", "/manage"]]);
    });

    it("shows a user with no role nothing, and renders no empty landmark", () => {
      mockFlags = flags;
      mockPersona = ME.noAccess;
      render(<NavLinks />);
      expect(screen.queryByRole("navigation")).toBeNull();
    });
  });

  describe("with the Hearings flag off (the live items, in the live conditions)", () => {
    it("shows a judge Decisions and the jurisdiction's word for recordings", () => {
      render(<NavLinks />);
      const shown = links();
      expect(shown[0]).toEqual(["Decisions", "/decisions"]);
      expect(shown[1]?.[1]).toBe("/recording");
      expect(shown).toHaveLength(2);
    });

    it("leaves Decisions out when dictation is switched off", () => {
      mockDictation = false;
      render(<NavLinks />);
      expect(links().map(([label]) => label)).not.toContain("Decisions");
    });
  });

  describe("the current item", () => {
    it.each([
      ["/today", "Today"],
      ["/hearings", "Hearings"],
      ["/hearings/new", "Hearings"],
      ["/hearing/h-1/transcript", "Hearings"],
    ])("marks %s as %s with aria-current=page and nothing else", (path, label) => {
      mockFlags = { redesign_today: true, redesign_hearings: true };
      mockPersona = {
        ...ME.judge,
        permissions: [...ME.judge.permissions, "admin.access"],
      };
      mockPathname = path;
      render(<NavLinks />);
      const current = screen
        .getAllByRole("link")
        .filter((a) => a.getAttribute("aria-current") === "page");
      expect(current.map((a) => a.textContent)).toEqual([label]);
    });

    it("marks Today on /today, where its page is served, and nothing on the welcome page at /", () => {
      mockFlags = { redesign_today: true, redesign_hearings: true };
      mockPathname = "/today";
      const { unmount } = render(<NavLinks />);
      const today = screen.getByRole("link", { name: "Today" });
      expect(today.getAttribute("href")).toBe("/today");
      expect(today.getAttribute("aria-current")).toBe("page");
      unmount();
      mockPathname = "/";
      render(<NavLinks />);
      expect(
        screen.getAllByRole("link").some((a) => a.hasAttribute("aria-current"))
      ).toBe(false);
    });

    it("has a 2 px line, and an underline that survives forced colours (class strings; the browser script checks the computed style)", () => {
      mockFlags = { redesign_today: true, redesign_hearings: true };
      mockPathname = "/today";
      render(<NavLinks />);
      const link = screen.getByRole("link", { name: "Today" });
      expect(link.className).toContain(
        "aria-[current=page]:shadow-[inset_0_-2px_0_currentColor]"
      );
      expect(link.className).toContain(
        "forced-colors:aria-[current=page]:underline"
      );
    });

    it("marks Manage on /admin and on /manage/anything", () => {
      mockPersona = ME.jurisdictionAdministrator;
      for (const path of ["/admin", "/manage/users"]) {
        mockPathname = path;
        const { unmount } = render(<NavLinks />);
        expect(
          screen
            .getByRole("link", { name: "Manage" })
            .getAttribute("aria-current")
        ).toBe("page");
        unmount();
      }
    });

    it("marks none on a page that is not in the navigation", () => {
      mockPersona = ME.jurisdictionAdministrator;
      mockPathname = "/help";
      render(<NavLinks />);
      expect(
        screen.getAllByRole("link").some((a) => a.hasAttribute("aria-current"))
      ).toBe(false);
    });
  });

  describe("while a session is live", () => {
    it.each([
      ["dictation is in progress", () => (mockIsRecording = true)],
      ["a recording session is selected", () => (mockMode = "mic")],
    ])("renders no links when %s", (_what, start) => {
      mockFlags = { redesign_today: true, redesign_hearings: true };
      mockPersona = {
        ...ME.judge,
        permissions: [...ME.judge.permissions, "admin.access"],
      };
      start();
      render(<NavLinks />);
      expect(screen.queryByRole("navigation")).toBeNull();
      expect(screen.queryAllByRole("link")).toEqual([]);
    });

    it("keeps the links while an upload is processed (only the switcher goes)", () => {
      mockProcessing = true;
      render(<NavLinks />);
      expect(links().length).toBeGreaterThan(0);
    });
  });

  it("calls onNavigate when a link is followed (the Menu closes)", () => {
    const onNavigate = vi.fn();
    render(<NavLinks onNavigate={onNavigate} />);
    fireEvent.click(screen.getAllByRole("link")[0] as HTMLElement);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith(
      (screen.getAllByRole("link")[0] as HTMLElement).getAttribute("href")
    );
  });

  describe("the count beside Manage", () => {
    it("is named and shown for the number of waiting requests", () => {
      mockPersona = ME.jurisdictionAdministrator;
      render(<NavLinks counts={{ waitingRequests: 3 }} />);
      const badge = screen.getByLabelText("3 access requests waiting");
      expect(badge.textContent).toBe("3");
      expect(
        screen.getByRole("link", { name: "Manage 3 access requests waiting" })
      ).toBeTruthy();
    });

    it("says '1 access request waiting' for one", () => {
      mockPersona = ME.jurisdictionAdministrator;
      render(<NavLinks counts={{ waitingRequests: 1 }} />);
      expect(screen.getByLabelText("1 access request waiting")).toBeTruthy();
      expect(waitingRequestsLabel(1)).toBe("1 access request waiting");
    });

    it("is not shown for 0, nor without a count", () => {
      mockPersona = ME.jurisdictionAdministrator;
      const zero = render(<NavLinks counts={{ waitingRequests: 0 }} />);
      expect(zero.container.querySelector("[data-nav-badge]")).toBeNull();
      zero.unmount();
      const none = render(<NavLinks />);
      expect(none.container.querySelector("[data-nav-badge]")).toBeNull();
    });

    it("is not offered to someone without access.approve, whatever the count", () => {
      mockPersona = ME.jurisdictionSuperAdministrator;
      render(<NavLinks counts={{ waitingRequests: 5 }} />);
      expect(screen.queryByLabelText(/access requests? waiting/)).toBeNull();
      expect(screen.getByRole("link", { name: "Manage" })).toBeTruthy();
    });

    it("NavBadge shows nothing for a slot it does not know", () => {
      const { container } = render(
        <NavBadge badge={"other" as never} count={4} />
      );
      expect(container.textContent).toBe("");
    });
  });
});

describe("useShellNav: where the brand goes", () => {
  function Probe() {
    return <span data-testid="home">{useShellNav().homeHref}</span>;
  }
  const home = (persona: MeResponse, flags: Record<string, boolean> = {}) => {
    mockPersona = persona;
    mockFlags = flags;
    const { unmount } = render(<Probe />);
    const value = screen.getByTestId("home").textContent;
    unmount();
    return value;
  };

  it("is Today for a judge, Manage or the admin area for an administrator, Your access for a user with a role and no permissions", () => {
    expect(home(ME.judge)).toBe("/");
    expect(home(ME.jurisdictionAdministrator)).toBe("/admin");
    expect(home(ME.jurisdictionAdministrator, { redesign_manage: true })).toBe(
      "/manage"
    );
    expect(home(ME.sysadminOnly)).toBe("/admin");
    expect(home({ ...ME.legalTextManager, permissions: ["app.access"] })).toBe(
      "/account"
    );
    expect(home(ME.noAccess)).toBe("/");
  });
});
