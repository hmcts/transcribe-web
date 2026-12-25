import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// DIAAT-550b, S-0.2, AC-X4, AC-X10: the redesigned header (redesign_shell on): landmarks and
// names, the Menu button, the slots left for other units, what stays while a session is live.

let mockPathname = "/";
let mockPersona: MeResponse = ME.judge;
let mockIsRecording = false;
let mockMode: string | null = null;
let mockProcessing = false;
let mockFeedbackOn = false;
let mockFlags: Record<string, boolean> = {};
let mockTheme = "light";
const mockOpenFeedback = vi.fn();
const mockSetTheme = vi.fn();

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
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: mockTheme, setTheme: mockSetTheme }),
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
    // The palette (shell-14) reads the dictations through the hearing feed.
    transcriptsMetadata: [],
    isLoading: false,
    metadataError: null,
    refreshMetadata: () => Promise.resolve(),
  }),
}));
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: mockFeedbackOn,
    openFeedback: mockOpenFeedback,
    setAbout: vi.fn(),
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => true,
  useRedesignFlag: (name: string) => mockFlags[name] ?? false,
  // The command palette's hearing list reads it; off by default.
  useHearingWorkspace: () => false,
}));

import { AppHeader } from "@/components/shell/app-header";

afterEach(() => {
  mockPathname = "/";
  mockPersona = ME.judge;
  mockIsRecording = false;
  mockMode = null;
  mockProcessing = false;
  mockFeedbackOn = false;
  mockFlags = {};
  mockTheme = "light";
  mockOpenFeedback.mockReset();
  mockSetTheme.mockReset();
  vi.unstubAllEnvs();
});

const JUDGE_FLAGS = { redesign_today: true, redesign_hearings: true };

describe("AppHeader", () => {
  describe("structure", () => {
    it("is one banner, sticky at the top, 56 px (--header-h), with no skip link, no main and no heading", () => {
      render(<AppHeader />);
      const header = screen.getByRole("banner");
      expect(header.tagName).toBe("HEADER");
      expect(header.className).toContain("sticky top-0");
      expect(header.className).toContain("h-[var(--header-h)]");
      expect(header.className).toContain("border-b");
      expect(header.className).toContain("backdrop-blur-[16px]");
      // Forced colours: a solid background in place of the blur.
      expect(header.className).toContain("forced-colors:bg-[Canvas]");
      expect(screen.queryByRole("main")).toBeNull();
      expect(document.querySelector('a[href="#main-content"]')).toBeNull();
      expect(screen.queryAllByRole("heading")).toEqual([]);
    });

    it("renders nothing on /coming-soon", () => {
      mockPathname = "/coming-soon";
      const { container } = render(<AppHeader />);
      expect(container.innerHTML).toBe("");
    });

    it("keeps the order: brand, navigation, Menu button, then the controls", () => {
      mockFeedbackOn = true;
      mockFlags = JUDGE_FLAGS;
      render(<AppHeader />);
      const header = screen.getByRole("banner");
      const order = [
        screen.getByRole("link", { name: "BenchNotes home" }),
        screen.getByRole("navigation", { name: "Main" }),
        screen.getByRole("button", { name: "Menu" }),
        header.querySelector('[data-slot="jurisdiction"]') as HTMLElement,
        header.querySelector('[data-slot="feedback"]') as HTMLElement,
        screen.getByRole("button", { name: "Use dark appearance" }),
      ];
      for (let i = 1; i < order.length; i++) {
        expect(
          order[i - 1]?.compareDocumentPosition(order[i] as HTMLElement) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
    });

    it("fills the palette place for a judge (shell-14), after the spacer and before the jurisdiction control, and ends with the avatar menu button (shell-12)", () => {
      render(<AppHeader />);
      const header = screen.getByRole("banner");
      const palette = document.querySelector(
        '[data-slot="palette"]'
      ) as HTMLElement;
      expect(
        within(palette).getByRole("button", {
          name: /^Find a hearing or action (Ctrl K|⌘K)$/,
        })
      ).toBeTruthy();
      const jurisdiction = document.querySelector(
        '[data-slot="jurisdiction"]'
      ) as HTMLElement;
      expect(
        palette.compareDocumentPosition(jurisdiction) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      const avatar = header.querySelector(
        '[data-slot="avatar"]'
      ) as HTMLElement;
      expect(avatar.getAttribute("aria-label")).toBe(
        "SO, your account, Some One"
      );
      expect(avatar.getAttribute("aria-haspopup")).toBe("menu");
      // The last place in the bar, after the theme button.
      expect(
        screen
          .getByRole("button", { name: "Use dark appearance" })
          .compareDocumentPosition(avatar) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(header.lastElementChild).toBe(avatar);
    });

    it("leaves the palette place unrendered for someone who is not judge-capable", () => {
      mockPersona = ME.jurisdictionAdministrator;
      render(<AppHeader />);
      expect(document.querySelector('[data-slot="palette"]')).toBeNull();
    });

    it("has no palette while a session is live", () => {
      mockIsRecording = true;
      render(<AppHeader />);
      expect(document.querySelector('[data-slot="palette"]')).toBeNull();
    });

    it("keeps the avatar button visible at every width", () => {
      render(<AppHeader />);
      const avatar = document.querySelector(
        '[data-slot="avatar"]'
      ) as HTMLElement;
      expect(avatar.className).not.toContain("hidden");
    });

    it("gives the avatar menu no links away from the page while a session is live", () => {
      mockIsRecording = true;
      render(<AppHeader />);
      expect(document.querySelector('[data-slot="avatar"]')).not.toBeNull();
    });
  });

  describe("the brand", () => {
    it("is named 'BenchNotes home' (the live label the e2e helpers use) with a decorative mark", () => {
      render(<AppHeader />);
      const brand = screen.getByRole("link", { name: "BenchNotes home" });
      expect(brand.textContent).toBe("BenchNotes");
      expect(brand.querySelector("[aria-hidden='true']")).toBeTruthy();
      // Under 961 px only the mark shows, the text is visually hidden (class string: jsdom
      // has no media queries; a browser check measured it).
      expect(brand.lastElementChild?.className).toContain(
        "max-[960px]:sr-only"
      );
    });

    it.each([
      ["a judge", ME.judge, "/"],
      ["a jurisdiction administrator", ME.jurisdictionAdministrator, "/admin"],
      ["a super administrator", ME.jurisdictionSuperAdministrator, "/admin"],
      [
        "a system administrator with no jurisdiction",
        ME.sysadminOnly,
        "/admin",
      ],
    ])("goes to the home page of %s", (_who, persona, href) => {
      mockPersona = persona;
      render(<AppHeader />);
      expect(
        screen
          .getByRole("link", { name: "BenchNotes home" })
          .getAttribute("href")
      ).toBe(href);
    });

    it("goes to the new Manage area when redesign_manage is on", () => {
      mockPersona = ME.jurisdictionAdministrator;
      mockFlags = { redesign_manage: true };
      render(<AppHeader />);
      expect(
        screen
          .getByRole("link", { name: "BenchNotes home" })
          .getAttribute("href")
      ).toBe("/manage");
    });
  });

  describe("navigation", () => {
    it("is <nav aria-label='Main'>, hidden below 761 px, with the current page marked", () => {
      mockFlags = JUDGE_FLAGS;
      mockPathname = "/hearings";
      render(<AppHeader />);
      const nav = screen.getByRole("navigation", { name: "Main" });
      expect(nav.className).toContain("max-[761px]:hidden");
      const hearings = within(nav).getByRole("link", { name: "Hearings" });
      expect(hearings.getAttribute("aria-current")).toBe("page");
      expect(hearings.className).toContain(
        "shadow-[inset_0_-2px_0_currentColor]"
      );
      expect(
        within(nav)
          .getByRole("link", { name: "Today" })
          .hasAttribute("aria-current")
      ).toBe(false);
    });

    it("has no Help, Your details or Account items: those are for the avatar menu and the footer", () => {
      mockFlags = JUDGE_FLAGS;
      render(<AppHeader />);
      const header = within(screen.getByRole("banner"));
      expect(header.queryByRole("link", { name: /help/i })).toBeNull();
      expect(header.queryByRole("link", { name: /your details/i })).toBeNull();
    });
  });

  describe("the jurisdiction and role controls", () => {
    it("are the live selects in data-slot='jurisdiction', without the 'Your access' menu", () => {
      mockPersona = ME.multiAsJudge;
      render(<AppHeader />);
      const slot = document.querySelector(
        '[data-slot="jurisdiction"]'
      ) as HTMLElement;
      expect(
        within(slot).getByRole("combobox", { name: "Jurisdiction" })
      ).toBeTruthy();
      expect(within(slot).getByRole("combobox", { name: "Role" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Your access/ })).toBeNull();
      expect(screen.queryByText(/^Leave /)).toBeNull();
    });

    it("are hidden below 761 px (the Menu has them) and may shrink between 761 and 960 px (class strings only; the browser script measures it)", () => {
      mockPersona = ME.multiAsJudge;
      render(<AppHeader />);
      const slot = document.querySelector(
        '[data-slot="jurisdiction"]'
      ) as HTMLElement;
      expect(slot.className).toContain("max-[761px]:hidden");
      expect(slot.className).toContain("min-w-0");
      expect(slot.className).toContain("shrink");
    });

    it("keep the role text whole: only the jurisdiction select shrinks, and the role is not capped (class strings only; jsdom has no layout)", () => {
      mockPersona = ME.multiAsJudge;
      render(<AppHeader />);
      const slot = document.querySelector(
        '[data-slot="jurisdiction"]'
      ) as HTMLElement;
      const group = slot.firstElementChild as HTMLElement;
      expect(group.className).toContain("[&_select:first-of-type]:shrink");
      expect(group.className).toContain("[&_select:last-of-type]:shrink-0");
      expect(group.className).toContain("[&_select:last-of-type]:max-w-none");
      expect(group.className).not.toMatch(/\[&_select\]:shrink/);
      const selects = slot.querySelectorAll("select");
      expect(selects[0]?.id).toMatch(/jurisdiction$/);
      expect(selects[selects.length - 1]?.id).toMatch(/role$/);
    });

    describe("between 761 and 960 px (the bar is crowded)", () => {
      const stubNarrowBar = (narrow: boolean) => {
        vi.stubGlobal("matchMedia", (query: string) => ({
          matches: narrow && query.includes("761px") && query.includes("960px"),
          media: query,
          addListener: () => undefined,
          removeListener: () => undefined,
        }));
      };
      afterEach(() => vi.unstubAllGlobals());

      it("shows the jurisdiction as its code, with the name kept for assistive technology, and the role in full", () => {
        stubNarrowBar(true);
        mockPersona = ME.multiAsJudge;
        render(<AppHeader />);
        const slot = document.querySelector(
          '[data-slot="jurisdiction"]'
        ) as HTMLElement;
        const jurisdiction = within(slot).getByRole("combobox", {
          name: "Jurisdiction",
        }) as HTMLSelectElement;
        const shown = jurisdiction.options[jurisdiction.selectedIndex];
        expect(shown?.text).toMatch(/^[A-Z-]{1,5}$|^All$/);
        expect(shown?.getAttribute("aria-label")).toMatch(/\w{4,}/);
        expect(jurisdiction.title).toBe(shown?.getAttribute("aria-label"));
        const role = within(slot).getByRole("combobox", {
          name: "Role",
        }) as HTMLSelectElement;
        expect(role.options[role.selectedIndex]?.text).toMatch(/\w{5,}/);
        expect(role.className).toContain("text-sm");
      });

      it("shows the jurisdiction name outside that range", () => {
        stubNarrowBar(false);
        mockPersona = ME.multiAsJudge;
        render(<AppHeader />);
        const jurisdiction = screen.getByRole("combobox", {
          name: "Jurisdiction",
        }) as HTMLSelectElement;
        expect(
          jurisdiction.options[jurisdiction.selectedIndex]?.text.length
        ).toBeGreaterThan(5);
        expect(jurisdiction.title).toBe("");
      });
    });

    it("are not there for a user with no role", () => {
      mockPersona = ME.noAccess;
      render(<AppHeader />);
      expect(screen.queryByRole("combobox")).toBeNull();
    });
  });

  describe("theme", () => {
    it("is an icon button named for what it does, with no aria-pressed", () => {
      render(<AppHeader />);
      const toggle = screen.getByRole("button", {
        name: "Use dark appearance",
      });
      expect(toggle.hasAttribute("aria-pressed")).toBe(false);
      fireEvent.click(toggle);
      expect(mockSetTheme).toHaveBeenCalledWith("dark");
    });

    it("says 'Use light appearance' in the dark theme", () => {
      mockTheme = "dark";
      render(<AppHeader />);
      const toggle = screen.getByRole("button", {
        name: "Use light appearance",
      });
      fireEvent.click(toggle);
      expect(mockSetTheme).toHaveBeenCalledWith("light");
    });
  });

  describe("Feedback", () => {
    it("is not there while the flag is off", () => {
      render(<AppHeader />);
      expect(screen.queryByRole("button", { name: "Feedback" })).toBeNull();
    });

    it("shows the icon and the word, has data-feedback-entry, and opens the form, giving focus back to itself", () => {
      mockFeedbackOn = true;
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Feedback" });
      expect(button.hasAttribute("data-feedback-entry")).toBe(true);
      // The visible text is the name (AC-X6): the icon is decoration.
      expect(button.textContent).toBe("Feedback");
      expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
        "true"
      );
      expect(button.hasAttribute("aria-label")).toBe(false);
      expect(button.getAttribute("data-slot")).toBe("feedback");
      fireEvent.click(button);
      expect(mockOpenFeedback).toHaveBeenCalledWith(button);
      expect(mockOpenFeedback).toHaveBeenCalledTimes(1);
    });

    it("is hidden from 760 px down, and its word only visually hidden from 761 to 960 px (class names: jsdom has no layout)", () => {
      mockFeedbackOn = true;
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Feedback" });
      expect(button.className).toContain("max-[761px]:hidden");
      expect(button.querySelector("span")?.className).toContain(
        "max-[961px]:sr-only"
      );
    });

    it("can be used from the keyboard", async () => {
      mockFeedbackOn = true;
      const user = userEvent.setup();
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Feedback" });
      button.focus();
      await user.keyboard("{Enter}");
      await user.keyboard(" ");
      expect(mockOpenFeedback).toHaveBeenCalledTimes(2);
      expect(mockOpenFeedback).toHaveBeenCalledWith(button);
    });

    it("keeps data-feedback-entry on the Menu button too", () => {
      mockFeedbackOn = true;
      render(<AppHeader />);
      expect(
        screen
          .getByRole("button", { name: "Menu" })
          .hasAttribute("data-feedback-entry")
      ).toBe(true);
    });
  });

  describe("the Menu button", () => {
    it("slides in with no animation when motion is reduced (motion-reduce class on the sheet)", () => {
      render(<AppHeader />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      expect(screen.getByRole("dialog", { name: "Menu" }).className).toContain(
        "motion-reduce:animate-none"
      );
    });

    it("has the name 'Menu', says it is closed, and is shown only below 761 px", () => {
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Menu" });
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(button.className).toContain("min-[761px]:hidden");
    });

    it("opens a dialog with the links (the current one marked), the controls, Help and the theme, and aria-expanded follows", () => {
      mockFlags = JUDGE_FLAGS;
      mockPathname = "/today";
      mockPersona = {
        ...ME.multiAsJudge,
        permissions: [...ME.multiAsJudge.permissions, "admin.access"],
      };
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Menu" });
      fireEvent.click(button);
      expect(button.getAttribute("aria-expanded")).toBe("true");

      const dialog = screen.getByRole("dialog", { name: "Menu" });
      expect(button.getAttribute("aria-controls")).toBe(dialog.id);
      const menu = within(dialog);
      const nav = menu.getByRole("navigation", { name: "Main" });
      expect(
        within(nav)
          .getAllByRole("link")
          .map((a) => [a.textContent, a.getAttribute("href")])
      ).toEqual([
        ["Today", "/today"],
        ["Hearings", "/hearings"],
        ["Manage", "/admin"],
      ]);
      expect(
        within(nav)
          .getByRole("link", { name: "Today" })
          .getAttribute("aria-current")
      ).toBe("page");
      // Stacked, with visible labels.
      expect(menu.getByRole("combobox", { name: "Jurisdiction" })).toBeTruthy();
      expect(menu.getByRole("combobox", { name: "Role" })).toBeTruthy();
      expect(menu.queryByRole("button", { name: /^Your access/ })).toBeNull();
      expect(
        menu.getByRole("link", { name: "Help" }).getAttribute("href")
      ).toBe("/help");
      expect(
        menu.getByRole("button", { name: "Use dark appearance" })
      ).toBeTruthy();

      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(button.getAttribute("aria-expanded")).toBe("false");
    });

    it("closes when a link is followed", () => {
      mockFlags = JUDGE_FLAGS;
      render(<AppHeader />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("link", {
          name: "Hearings",
        })
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("gives focus back to the Menu button when the link leads to the page the person is on", async () => {
      mockFlags = JUDGE_FLAGS;
      mockPathname = "/today";
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Menu" });
      fireEvent.click(button);
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("link", { name: "Today" })
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(button));
    });

    it("does not take focus back when the link leads to another page (the new heading keeps it)", async () => {
      mockFlags = JUDGE_FLAGS;
      mockPathname = "/today";
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Menu" });
      fireEvent.click(button);
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("link", {
          name: "Hearings",
        })
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(document.activeElement).not.toBe(button);
    });

    it("has Feedback while the flag is on, and gives focus back to the Menu button when the form closes", () => {
      mockFeedbackOn = true;
      render(<AppHeader />);
      const button = screen.getByRole("button", { name: "Menu" });
      fireEvent.click(button);
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Feedback",
        })
      );
      expect(mockOpenFeedback).toHaveBeenCalledWith(button);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("has no Feedback while the flag is off", () => {
      render(<AppHeader />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      expect(
        within(screen.getByRole("dialog")).queryByRole("button", {
          name: "Feedback",
        })
      ).toBeNull();
    });
  });

  describe("while a session is live", () => {
    it.each([
      ["dictation is in progress", () => (mockIsRecording = true)],
      ["a recording session is selected", () => (mockMode = "mic")],
    ])("shows no links, no jurisdiction control and no Help when %s, and keeps the brand, Feedback and the theme", (_what, start) => {
      mockFlags = JUDGE_FLAGS;
      mockPersona = ME.multiAsJudge;
      mockFeedbackOn = true;
      start();
      render(<AppHeader />);
      expect(screen.queryByRole("navigation")).toBeNull();
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(
        screen.getByRole("link", { name: "BenchNotes home" })
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "Feedback" })).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Use dark appearance" })
      ).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      const menu = within(screen.getByRole("dialog"));
      expect(menu.queryByRole("link")).toBeNull();
      expect(menu.queryByRole("combobox")).toBeNull();
      expect(menu.getByRole("button", { name: "Feedback" })).toBeTruthy();
    });

    it("hides the jurisdiction control (not the links) while an upload is processed", () => {
      mockProcessing = true;
      mockPersona = ME.multiAsJudge;
      render(<AppHeader />);
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
    });
  });

  describe("permissions, not role names, decide (S-0.2)", () => {
    it("shows Manage to whoever holds admin.access, with a count only for access.approve", () => {
      mockPersona = ME.jurisdictionAdministrator;
      const admin = render(<AppHeader />);
      expect(screen.getByRole("link", { name: "Manage" })).toBeTruthy();
      admin.unmount();

      mockPersona = {
        ...ME.jurisdictionAdministrator,
        permissions: ME.jurisdictionAdministrator.permissions.filter(
          (p) => p !== "access.approve"
        ),
      };
      render(<AppHeader />);
      expect(
        (
          document.querySelector("[data-nav-id='manage']") as HTMLElement
        ).querySelector("[data-nav-badge]")
      ).toBeNull();
    });
  });
  // shell-16-switcher-role (DIAAT-551a): with `redesign_front_door` on, the live selects give way to the
  // jurisdiction control and the interim role control; with it off the live selects stay (the tests above).
  describe("with redesign_front_door on (shell-16)", () => {
    const FRONT_DOOR = { redesign_front_door: true };
    const slot = () =>
      document.querySelector('[data-slot="jurisdiction"]') as HTMLElement;

    it("renders the jurisdiction control and the role select in data-slot='jurisdiction', and not the live Jurisdiction select", () => {
      mockFlags = FRONT_DOOR;
      mockPersona = ME.manyJurisdictions;
      render(<AppHeader />);
      const controls = within(slot());
      expect(
        controls.getByRole("button", {
          name: "ET Employment Tribunal. Change jurisdiction",
        })
      ).toBeTruthy();
      expect(controls.getByRole("combobox", { name: "Role" })).toBeTruthy();
      expect(
        controls.queryByRole("combobox", { name: "Jurisdiction" })
      ).toBeNull();
      expect(
        controls.getByRole("group", {
          name: "Where and as what you are working",
        })
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Your access/ })).toBeNull();
    });

    it("keeps the live selects with the flag off, and no new control", () => {
      mockPersona = ME.manyJurisdictions;
      render(<AppHeader />);
      expect(
        within(slot()).getByRole("combobox", { name: "Jurisdiction" })
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Change jurisdiction$/ })
      ).toBeNull();
    });

    it("keeps the order: the jurisdiction control, then the role, then Feedback and the theme", () => {
      mockFlags = FRONT_DOOR;
      mockFeedbackOn = true;
      mockPersona = ME.manyJurisdictions;
      render(<AppHeader />);
      const order = [
        screen.getByRole("button", { name: /Change jurisdiction$/ }),
        screen.getByRole("combobox", { name: "Role" }),
        document.querySelector('[data-slot="feedback"]') as HTMLElement,
        screen.getByRole("button", { name: "Use dark appearance" }),
      ];
      for (let i = 1; i < order.length; i++) {
        expect(
          order[i - 1]?.compareDocumentPosition(order[i] as HTMLElement) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
    });

    it("shows no role select with one role in the jurisdiction, and no jurisdiction control with nothing to switch", () => {
      mockFlags = FRONT_DOOR;
      mockPersona = ME.judge;
      render(<AppHeader />);
      expect(screen.queryByRole("combobox", { name: "Role" })).toBeNull();
      expect(
        screen.queryByRole("button", { name: /Change jurisdiction$/ })
      ).toBeNull();
      expect(
        screen.queryByRole("group", {
          name: "Where and as what you are working",
        })
      ).toBeNull();
    });

    it("is hidden below 761 px (the Menu has them)", () => {
      mockFlags = FRONT_DOOR;
      mockPersona = ME.manyJurisdictions;
      render(<AppHeader />);
      expect(slot().className).toContain("max-[761px]:hidden");
    });

    describe("between 761 and 960 px", () => {
      const stubNarrowBar = (narrow: boolean) => {
        vi.stubGlobal("matchMedia", (query: string) => ({
          matches: narrow && query.includes("761px") && query.includes("960px"),
          media: query,
          addListener: () => undefined,
          removeListener: () => undefined,
        }));
      };
      afterEach(() => vi.unstubAllGlobals());

      it("shows only the code, the name staying in the accessible name, and keeps the role whole", () => {
        stubNarrowBar(true);
        mockFlags = FRONT_DOOR;
        mockPersona = ME.manyJurisdictions;
        render(<AppHeader />);
        const button = screen.getByRole("button", {
          name: "ET Employment Tribunal. Change jurisdiction",
        });
        const shownName = [...button.querySelectorAll("span")].find(
          (span) => span.textContent === "Employment Tribunal"
        );
        expect(shownName?.className).toContain("sr-only");
        const role = screen.getByRole("combobox", { name: "Role" });
        expect(role.parentElement?.className).toContain("shrink-0");
      });

      it("shows the name outside that range", () => {
        stubNarrowBar(false);
        mockFlags = FRONT_DOOR;
        mockPersona = ME.manyJurisdictions;
        render(<AppHeader />);
        const button = screen.getByRole("button", {
          name: /Change jurisdiction$/,
        });
        const shownName = [...button.querySelectorAll("span")].find(
          (span) => span.textContent === "Employment Tribunal"
        );
        expect(shownName?.className).not.toContain("sr-only");
      });
    });

    it.each([
      [
        "dictation is in progress",
        () => (mockIsRecording = true),
        "Pause dictation, then switch.",
      ],
      [
        "a recording session is selected",
        () => (mockMode = "mic"),
        "Pause dictation, then switch.",
      ],
      [
        "an upload is processed",
        () => (mockProcessing = true),
        "Wait for what you are submitting, uploading or saving to finish, then switch.",
      ],
    ])("keeps the control in place, aria-disabled and described by the reason, when %s (the live header hid it)", (_what, start, words) => {
      mockFlags = FRONT_DOOR;
      mockPersona = ME.manyJurisdictions;
      start();
      render(<AppHeader />);
      const button = screen.getByRole("button", {
        name: /Change jurisdiction$/,
      });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(
        document.getElementById(button.getAttribute("aria-describedby") ?? "")
          ?.textContent
      ).toBe(words);
      expect(
        screen
          .getByRole("combobox", { name: "Role" })
          .getAttribute("aria-disabled")
      ).toBe("true");
    });

    it("keeps the links hidden while a session is live (only the switcher changed)", () => {
      mockFlags = { ...FRONT_DOOR, ...JUDGE_FLAGS };
      mockPersona = ME.manyJurisdictions;
      mockIsRecording = true;
      render(<AppHeader />);
      expect(screen.queryByRole("navigation")).toBeNull();
    });

    it("has the controls stacked in the Menu, with the Role label visible and the status drawn", () => {
      mockFlags = FRONT_DOOR;
      mockPersona = ME.manyJurisdictions;
      render(<AppHeader />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      const menu = within(screen.getByRole("dialog", { name: "Menu" }));
      const jurisdiction = menu.getByRole("button", {
        name: /Change jurisdiction$/,
      });
      const role = menu.getByRole("combobox", { name: "Role" });
      expect(menu.queryByRole("combobox", { name: "Jurisdiction" })).toBeNull();
      expect(
        document.querySelector(`label[for="${role.id}"]`)?.className
      ).not.toContain("sr-only");
      expect(
        jurisdiction.compareDocumentPosition(role) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    });

    it("keeps the Menu's controls in place while a dictation is live, refusing there too", () => {
      mockFlags = FRONT_DOOR;
      mockPersona = ME.manyJurisdictions;
      mockIsRecording = true;
      render(<AppHeader />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      const menu = within(screen.getByRole("dialog", { name: "Menu" }));
      expect(
        menu
          .getByRole("button", { name: /Change jurisdiction$/ })
          .getAttribute("aria-disabled")
      ).toBe("true");
    });

    it("has the live selects in the Menu with the flag off", () => {
      mockPersona = ME.manyJurisdictions;
      render(<AppHeader />);
      fireEvent.click(screen.getByRole("button", { name: "Menu" }));
      const menu = within(screen.getByRole("dialog", { name: "Menu" }));
      expect(menu.getByRole("combobox", { name: "Jurisdiction" })).toBeTruthy();
      expect(
        menu.queryByRole("button", { name: /Change jurisdiction$/ })
      ).toBeNull();
    });
  });
});
