import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

const mockPush = vi.fn();
let mockPathname = "/";
let mockSelectedRecordingMode: string | null = null;
let mockIsRecording = false;
let mockIsProcessing = false;
let mockPersona: MeResponse = ME.judge;
let mockFeedbackOn = false;
const mockOpenFeedback = vi.fn();

// The count beside Manage in the redesigned bar (manageother-6) reads the waiting requests.
const mockFetchPendingRequests = vi.fn(async (): Promise<unknown[]> => []);
vi.mock("@/lib/admin-access-requests-api", () => ({
  fetchPendingRequests: () => mockFetchPendingRequests(),
}));

// DIAAT-322: these screens as the IAC sees them.
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);

// DIAAT-373: and for whoever the API says the user is working as.
// A flag the API sends false while the redesign is on (the redesign turns every page on, so a page that is off
// can only come from the API's own answer): `useRedesignFlag(name)` reads this first.
const flagOverrides: Record<string, boolean> = {};
vi.mock("@/providers/runtime-flags", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/providers/runtime-flags")>();
  return {
    ...actual,
    useRedesignFlag: (name: string) => {
      const real = actual.useRedesignFlag(name);
      return Object.hasOwn(flagOverrides, name) ? flagOverrides[name] : real;
    },
  };
});
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/image", () => ({
  default: ({ alt, ...props }: { alt: string; [key: string]: unknown }) => (
    // biome-ignore lint/performance/noImgElement: test mock of next/image
    <img alt={alt} {...props} />
  ),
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

vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isRecording: mockIsRecording,
    selectedRecordingMode: mockSelectedRecordingMode,
    isProcessingTranscription: mockIsProcessing,
    // The palette (shell-14) reads the dictations through the hearing feed.
    transcriptsMetadata: [],
    isLoading: false,
    metadataError: null,
    refreshMetadata: () => Promise.resolve(),
  }),
}));

// DIAAT-461: the button to give feedback follows the flag.
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: mockFeedbackOn,
    openFeedback: mockOpenFeedback,
    setAbout: vi.fn(),
  }),
}));

vi.mock("@/components/theme-toggle", () => ({
  ThemeToggle: () => <button type="button">Toggle theme</button>,
}));

import Header from "@/components/layout/header";

describe("Header", () => {
  describe("landmarks and motion (DIAAT-550b)", () => {
    it("has no skip link of its own, on the home page or anywhere: the layout renders the one", () => {
      for (const path of ["/", "/hearings", "/decisions"]) {
        mockPathname = path;
        const { unmount } = render(<Header />);
        expect(screen.queryByText("Skip to main content")).toBeNull();
        expect(document.querySelector('a[href="#main-content"]')).toBeNull();
        unmount();
      }
    });

    it("stays where it is when the page scrolls (no hide-on-scroll)", () => {
      render(<Header />);
      const header = screen.getByRole("banner");
      const before = header.outerHTML;
      for (const y of [0, 200, 600, 100]) {
        Object.defineProperty(window, "scrollY", {
          value: y,
          configurable: true,
        });
        fireEvent.scroll(window);
      }
      expect(header.outerHTML).toBe(before);
      expect(header.getAttribute("style")).toBeNull();
      // content-6: it sits at the cookie banner's visible height (0 once answered), not top 0.
      expect(header.className).toContain("fixed");
      expect(header.className).toContain("top-[var(--banner-h,0px)]");
      expect(header.className).not.toContain("top-0");
    });

    it("renders no main landmark", () => {
      render(<Header />);
      expect(screen.queryByRole("main")).toBeNull();
    });
  });

  afterEach(() => {
    mockPathname = "/";
    mockSelectedRecordingMode = null;
    mockIsRecording = false;
    mockIsProcessing = false;
    mockPersona = ME.judge;
    mockFeedbackOn = false;
    mockOpenFeedback.mockReset();
    vi.unstubAllEnvs();
  });

  describe("Feedback (DIAAT-461)", () => {
    // The row's icon shows from xl, or from lg where there is no account menu.
    const shownFrom = (button: HTMLElement) => {
      if (!button.classList.contains("hidden")) return "lg";
      return button.classList.contains("xl:flex") ? "xl" : "never";
    };

    it("is in the header and the narrow-screen menu while the flag is on, and opens the form", () => {
      mockFeedbackOn = true;
      render(<Header />);
      const nav = within(screen.getByRole("navigation"));

      const inRow = nav.getByRole("button", { name: "Feedback" });
      // An icon from 1,280 px; below that the account menu offers it.
      expect(inRow.textContent).toBe("");
      expect(shownFrom(inRow)).toBe("xl");
      expect(nav.getByRole("button", { name: /^Your access/ })).toBeTruthy();
      fireEvent.click(inRow);
      // Focus goes back to the button when the form closes.
      expect(mockOpenFeedback).toHaveBeenCalledWith(inRow);

      const menuButton = screen.getByRole("button", {
        name: "Open navigation menu",
      });
      fireEvent.click(menuButton);
      const menu = within(screen.getByRole("dialog"));
      fireEvent.click(menu.getByRole("button", { name: "Feedback" }));
      // The menu has closed: focus goes back to the button that opens it.
      expect(mockOpenFeedback).toHaveBeenLastCalledWith(menuButton);
      expect(mockOpenFeedback).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("marks the ways in to the form, for focus to go to if what opened it has gone", () => {
      mockFeedbackOn = true;
      render(<Header />);
      const nav = within(screen.getByRole("navigation"));
      expect([...document.querySelectorAll("[data-feedback-entry]")]).toEqual([
        nav.getByRole("button", { name: "Feedback" }),
        nav.getByRole("button", {
          name: "Your access: ask for more, leave a jurisdiction, give feedback or sign out",
        }),
        screen.getByRole("button", { name: "Open navigation menu" }),
      ]);
    });

    it("is not there while the flag is off", () => {
      render(<Header />);
      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" })
      );
      expect(screen.queryAllByRole("button", { name: "Feedback" })).toEqual([]);
    });

    // The form is a dialog over the page, so opening it leaves the session running.
    it.each([
      ["a recording session", () => (mockSelectedRecordingMode = "mic")],
      ["live dictation", () => (mockIsRecording = true)],
    ])("stays during %s, when the other links are hidden", (_session, start) => {
      mockFeedbackOn = true;
      start();
      render(<Header />);
      const nav = within(screen.getByRole("navigation"));
      expect(nav.queryByRole("link", { name: "Go to help" })).toBeNull();
      // No account menu now, and room in the row from 1,024 px.
      const inRow = nav.getByRole("button", { name: "Feedback" });
      expect(shownFrom(inRow)).toBe("lg");

      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" })
      );
      expect(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Feedback",
        })
      ).toBeTruthy();
    });

    it("is there for a user with no role yet, from 1,024 px as there is no account menu", () => {
      mockFeedbackOn = true;
      mockPersona = ME.noAccess;
      render(<Header />);
      const nav = within(screen.getByRole("navigation"));
      expect(nav.queryByRole("button", { name: /^Your access/ })).toBeNull();
      const inRow = nav.getByRole("button", { name: "Feedback" });
      expect(shownFrom(inRow)).toBe("lg");
    });

    it("is in the row from 1,024 px while an upload is processed, as the account menu is hidden", () => {
      mockFeedbackOn = true;
      mockIsProcessing = true;
      render(<Header />);
      const nav = within(screen.getByRole("navigation"));
      expect(nav.getByRole("link", { name: "Go to help" })).toBeTruthy();
      expect(nav.queryByRole("button", { name: /^Your access/ })).toBeNull();
      const inRow = nav.getByRole("button", { name: "Feedback" });
      expect(shownFrom(inRow)).toBe("lg");
    });
  });

  describe("with Dictation switched off (DIAAT-366)", () => {
    it("leaves Dictation out of the desktop nav and keeps the rest", () => {
      vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "false");
      const nav = within(render(<Header />).getByRole("navigation"));
      expect(nav.queryByRole("link", { name: "Go to decisions" })).toBeNull();
      expect(
        nav.getByRole("link", { name: "Go to hearing recordings" })
      ).toBeTruthy();
      expect(nav.getByRole("link", { name: "Go to help" })).toBeTruthy();
    });

    it("leaves Dictation out of the mobile menu and keeps the rest", () => {
      vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "false");
      render(<Header />);
      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" })
      );
      const menu = within(screen.getByRole("dialog"));
      expect(menu.queryByRole("link", { name: "Decisions" })).toBeNull();
      expect(
        menu.getByRole("link", { name: "Hearing recordings" })
      ).toBeTruthy();
      expect(menu.getByRole("link", { name: "Help" })).toBeTruthy();
    });
  });

  describe("shows links only from the permissions the API returned (DIAAT-384)", () => {
    const LINKS = {
      admin: "Go to admin",
      wording: "Wording",
      dictation: "Go to decisions",
      recordings: "Go to hearing recordings",
      help: "Go to help",
      details: "Go to your details",
    };

    function shown(persona: MeResponse) {
      mockPersona = persona;
      const nav = within(render(<Header />).getByRole("navigation"));
      return Object.fromEntries(
        Object.entries(LINKS).map(([key, name]) => [
          key,
          nav.queryByRole("link", {
            name: key === "wording" ? /Wording/ : name,
          }) !== null,
        ])
      );
    }

    it.each([
      [
        "a judge",
        ME.judge,
        {
          admin: false,
          wording: false,
          dictation: true,
          recordings: true,
          help: true,
          details: true,
        },
      ],
      [
        "a legal text manager",
        ME.legalTextManager,
        {
          admin: true,
          wording: false,
          dictation: false,
          recordings: false,
          help: true,
          details: false,
        },
      ],
      [
        "a jurisdiction administrator",
        ME.jurisdictionAdministrator,
        {
          admin: true,
          wording: false,
          dictation: false,
          recordings: false,
          help: true,
          details: false,
        },
      ],
      [
        // DIAAT-406: screen wording is changed in Admin, Jurisdictions only.
        "a jurisdiction super administrator",
        ME.jurisdictionSuperAdministrator,
        {
          admin: true,
          wording: false,
          dictation: false,
          recordings: false,
          help: true,
          details: false,
        },
      ],
      [
        "a system administrator with no jurisdiction",
        ME.sysadminOnly,
        {
          admin: true,
          wording: false,
          dictation: false,
          recordings: false,
          help: true,
          details: false,
        },
      ],
      [
        // DIAAT-403: holds super administrator and system administrator too, and sees none of it.
        "a system administrator acting as a judge",
        ME.sysadminMultiAsJudge,
        {
          admin: false,
          wording: false,
          dictation: true,
          recordings: true,
          help: true,
          details: true,
        },
      ],
      [
        "the same user acting as system administrator",
        ME.sysadminMultiAsSystem,
        {
          admin: true,
          wording: false,
          dictation: false,
          recordings: false,
          help: true,
          details: false,
        },
      ],
    ])("for %s", (_, persona, expected) => {
      expect(shown(persona)).toEqual(expected);
    });

    it("has no Wording link even with jurisdiction.wording.edit in a jurisdiction (DIAAT-406)", () => {
      mockPersona = {
        ...ME.jurisdictionAdministrator,
        permissions: [
          ...ME.jurisdictionAdministrator.permissions,
          "jurisdiction.wording.edit",
        ],
      };
      const { queryByRole } = render(<Header />);
      expect(queryByRole("link", { name: /Wording/ })).toBeNull();
    });

    it("leaves dictation and recordings out of the mobile menu for any other role", () => {
      mockPersona = ME.legalTextManager;
      render(<Header />);
      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" })
      );
      const menu = within(screen.getByRole("dialog"));
      expect(menu.queryByRole("link", { name: "Decisions" })).toBeNull();
      expect(
        menu.queryByRole("link", { name: "Hearing recordings" })
      ).toBeNull();
      expect(
        menu.getByRole("link", { name: "Admin" }).getAttribute("href")
      ).toBe("/admin");
    });

    it("has no Legal wording link: the Admin link is how a legal text manager gets there", () => {
      mockPersona = ME.legalTextManager;
      const { queryByRole } = render(<Header />);
      expect(queryByRole("link", { name: "Legal wording" })).toBeNull();
    });
  });

  describe("the context switcher (DIAAT-390, DIAAT-406)", () => {
    it("shows the jurisdiction and the role the user works as, in two labelled controls", () => {
      mockPersona = ME.multiAsAdministrator;
      const nav = within(render(<Header />).getByRole("navigation"));
      const jurisdiction = nav.getByLabelText(
        "Jurisdiction"
      ) as HTMLSelectElement;
      const role = nav.getByLabelText("Role") as HTMLSelectElement;
      expect(jurisdiction.value).toBe("IAC");
      expect([...jurisdiction.options].map((o) => o.textContent)).toEqual([
        "Employment Tribunal",
        "Immigration and Asylum Chamber",
      ]);
      expect([...role.options].map((o) => o.textContent)).toEqual([
        "Jurisdiction administrator",
      ]);
    });

    it("is in the narrow-screen menu too, with visible labels", () => {
      mockPersona = ME.manyJurisdictions;
      render(<Header />);
      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" })
      );
      const menu = within(screen.getByRole("dialog"));
      expect(
        (menu.getByLabelText("Jurisdiction") as HTMLSelectElement).value
      ).toBe("ET");
      expect(menu.getByText("Jurisdiction").className).not.toContain("sr-only");
      expect(
        [...(menu.getByLabelText("Role") as HTMLSelectElement).options].map(
          (o) => o.textContent
        )
      ).toEqual(["Judge", "Legal text manager"]);
    });

    it("closes the narrow-screen menu when Request access is chosen, so the page is not behind it", async () => {
      mockPersona = ME.manyJurisdictions;
      render(<Header />);
      fireEvent.click(
        screen.getByRole("button", { name: "Open navigation menu" })
      );
      const menu = within(screen.getByRole("dialog"));
      fireEvent.pointerDown(menu.getByRole("button", { name: /Your access/ }), {
        button: 0,
        ctrlKey: false,
      });
      const link = (await screen.findByText("Request access")).closest(
        "a"
      ) as HTMLAnchorElement;
      expect(link.getAttribute("href")).toBe("/request-access");
      fireEvent.click(link);

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("is not shown to a user with no role", () => {
      mockPersona = ME.noAccess;
      render(<Header />);
      expect(screen.queryByLabelText("Jurisdiction")).toBeNull();
      expect(screen.queryByRole("button", { name: /Your access/ })).toBeNull();
    });

    it("has no persona picker outside local development", () => {
      render(<Header />);
      expect(screen.queryByTestId("dev-persona-picker")).toBeNull();
    });
  });

  it("renders the BenchNotes text", () => {
    const { getByText } = render(<Header />);
    expect(getByText("BenchNotes")).toBeTruthy();
  });

  it("does not render the Justice AI logo image", () => {
    const { queryByAltText } = render(<Header />);
    expect(queryByAltText("Justice AI Unit logo")).toBeNull();
  });

  it("renders ThemeToggle", () => {
    const { getByText } = render(<Header />);
    expect(getByText("Toggle theme")).toBeTruthy();
  });

  it("has a home link wrapping the logo and title", () => {
    const { getByText } = render(<Header />);
    const link = getByText("BenchNotes").closest("a");
    expect(link).toBeTruthy();
    expect((link as HTMLAnchorElement).href).toContain("/");
  });

  it.each([
    [
      "a recording mode is selected",
      () => {
        mockSelectedRecordingMode = "mic";
      },
    ],
    [
      "live dictation is recording",
      () => {
        mockPathname = "/record";
        mockIsRecording = true;
      },
    ],
  ])("hides Help, Decisions and Hearing recordings when %s", (_, arrange) => {
    arrange();
    const { getByRole } = render(<Header />);
    const nav = within(getByRole("navigation"));
    for (const name of [
      "Go to help",
      "Go to your details",
      "Go to decisions",
      "Go to hearing recordings",
    ]) {
      expect(nav.queryByRole("link", { name })).toBeNull();
    }
  });

  it("lists Decisions and Hearing recordings in the mobile menu", () => {
    render(<Header />);
    fireEvent.click(
      screen.getByRole("button", { name: "Open navigation menu" })
    );
    const menu = within(screen.getByRole("dialog"));
    expect(
      menu.getByRole("link", { name: "Decisions" }).getAttribute("href")
    ).toBe("/decisions");
    expect(
      menu
        .getByRole("link", { name: "Hearing recordings" })
        .getAttribute("href")
    ).toBe("/recording");
  });

  it("hides the mobile menu's feature links while dictation is recording", () => {
    mockPathname = "/record";
    mockIsRecording = true;
    render(<Header />);
    fireEvent.click(
      screen.getByRole("button", { name: "Open navigation menu" })
    );
    const menu = within(screen.getByRole("dialog"));
    expect(menu.getByRole("link", { name: "Home" })).toBeTruthy();
    for (const name of ["Decisions", "Hearing recordings", "Help"]) {
      expect(menu.queryByRole("link", { name })).toBeNull();
    }
  });

  it("shows the feature links again once dictation stops", () => {
    mockPathname = "/record";
    mockIsRecording = false;
    const { getByRole } = render(<Header />);
    const nav = within(getByRole("navigation"));
    expect(nav.getByRole("link", { name: "Go to decisions" })).toBeTruthy();
    expect(
      nav.getByRole("link", { name: "Go to hearing recordings" })
    ).toBeTruthy();
  });

  it("links to decisions and hearing recordings as separate entries", () => {
    const { getByRole } = render(<Header />);
    const nav = within(getByRole("navigation"));
    expect(
      nav.getByRole("link", { name: "Go to decisions" }).getAttribute("href")
    ).toBe("/decisions");
    expect(
      nav
        .getByRole("link", { name: "Go to hearing recordings" })
        .getAttribute("href")
    ).toBe("/recording");
    expect(nav.getByText("Decisions")).toBeTruthy();
    expect(nav.getByText("Hearing recordings")).toBeTruthy();
    expect(nav.queryByText("Recordings")).toBeNull();
  });

  it.each([
    ["/decisions", "Go to decisions", "Go to hearing recordings"],
    ["/record", "Go to decisions", "Go to hearing recordings"],
    ["/recording", "Go to hearing recordings", "Go to decisions"],
    ["/recording/jobs/abc", "Go to hearing recordings", "Go to decisions"],
  ])("on %s marks only %s as the current page", (path, active, inactive) => {
    mockPathname = path;
    const { getByRole } = render(<Header />);
    const nav = within(getByRole("navigation"));
    expect(
      nav.getByRole("link", { name: active }).getAttribute("aria-current")
    ).toBe("page");
    expect(
      nav.getByRole("link", { name: inactive }).getAttribute("aria-current")
    ).toBeNull();
  });

  it("marks neither feature link as current on the home page", () => {
    const { getByRole } = render(<Header />);
    const nav = within(getByRole("navigation"));
    for (const name of ["Go to decisions", "Go to hearing recordings"]) {
      expect(
        nav.getByRole("link", { name }).getAttribute("aria-current")
      ).toBeNull();
    }
  });
});

// DIAAT-550b (shell-11): the one `Header` is the redesigned bar with `redesign_shell` on and the
// live one with it off. The redesigned bar's own cases are in app-header.test.tsx.
describe("Header and the redesign_shell flag", () => {
  afterEach(() => {
    for (const key of Object.keys(flagOverrides)) delete flagOverrides[key];
    mockPathname = "/";
    mockIsRecording = false;
    mockPersona = ME.judge;
    vi.unstubAllEnvs();
  });

  it("renders the live header with the flag off (the 'Open navigation menu' button)", () => {
    render(<Header />);
    expect(
      screen.getByRole("button", { name: "Open navigation menu" })
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Menu" })).toBeNull();
  });

  describe("redesign_shell on", () => {
    it("renders the redesigned bar: brand, 'Main' navigation, a 'Menu' button", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      render(<Header />);
      expect(screen.getByRole("banner").className).toContain("sticky");
      expect(
        screen.getByRole("link", { name: "BenchNotes home" })
      ).toBeTruthy();
      expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Menu" })).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Open navigation menu" })
      ).toBeNull();
    });

    it("shows the live conditions of the items with the Hearings flag off: Decisions and the recordings, and Manage for an administrator", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      flagOverrides.redesign_hearings = false;
      flagOverrides.redesign_manage = false;
      const judge = render(<Header />);
      const nav = within(screen.getByRole("navigation", { name: "Main" }));
      expect(
        nav.getByRole("link", { name: "Decisions" }).getAttribute("href")
      ).toBe("/decisions");
      expect(nav.queryByRole("link", { name: "Manage" })).toBeNull();
      judge.unmount();

      mockPersona = ME.jurisdictionAdministrator;
      render(<Header />);
      expect(
        within(screen.getByRole("navigation", { name: "Main" }))
          .getByRole("link", { name: "Manage" })
          .getAttribute("href")
      ).toBe("/admin");
    });

    it("renders nothing on /coming-soon, as the live header does", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      mockPathname = "/coming-soon";
      expect(render(<Header />).container.innerHTML).toBe("");
    });

    it("hides the links while a session is live, as the live header does", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      mockIsRecording = true;
      render(<Header />);
      expect(screen.queryByRole("navigation")).toBeNull();
      expect(
        screen.getByRole("link", { name: "BenchNotes home" })
      ).toBeTruthy();
    });
  });

  it("the live header renders nothing on /coming-soon (flag off)", () => {
    mockPathname = "/coming-soon";
    expect(render(<Header />).container.innerHTML).toBe("");
  });
});

// DIAAT-550b, S-6.1 (manageother-6): the count of waiting access requests beside Manage in the
// redesigned bar. The hook's own cases are in use-pending-request-count.test.tsx.
describe("Header: the count beside Manage (redesign_shell on)", () => {
  afterEach(() => {
    mockPersona = ME.judge;
    mockFetchPendingRequests.mockReset();
    vi.unstubAllEnvs();
  });

  it("shows 'Manage' with the number of waiting requests as its name, for an approver", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    mockPersona = ME.jurisdictionAdministrator;
    mockFetchPendingRequests.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    render(<Header />);
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(
      await nav.findByRole("link", { name: "Manage 2 access requests waiting" })
    ).toBeTruthy();
    expect(nav.getByLabelText("2 access requests waiting").textContent).toBe(
      "2"
    );
  });

  it("shows no count and makes no request for someone who cannot approve", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    mockPersona = ME.jurisdictionSuperAdministrator;
    render(<Header />);
    expect(screen.queryByLabelText(/access requests? waiting/)).toBeNull();
    expect(mockFetchPendingRequests).not.toHaveBeenCalled();
  });

  it("shows no count with the flag off (the live header is unchanged)", () => {
    mockPersona = ME.jurisdictionAdministrator;
    mockFetchPendingRequests.mockResolvedValue([{ id: "a" }]);
    render(<Header />);
    expect(screen.queryByLabelText(/access requests? waiting/)).toBeNull();
    expect(mockFetchPendingRequests).not.toHaveBeenCalled();
  });
});

describe("Header: Live translation (DIAAT-577)", () => {
  const translator: MeResponse = {
    ...ME.judge,
    permissions: [...ME.judge.permissions, "translation.use"],
  };

  afterEach(() => {
    for (const key of Object.keys(flagOverrides)) delete flagOverrides[key];
    mockPersona = ME.judge;
    mockPathname = "/";
    vi.unstubAllEnvs();
  });

  it.each([
    ["the live header", false],
    ["the redesigned header", true],
  ])("links to /translation in %s with the flag on and translation.use", (_, redesign) => {
    if (redesign) vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    flagOverrides.live_translation = true;
    mockPersona = translator;
    mockPathname = "/translation";
    render(<Header />);
    const links = screen.getAllByRole("link", { name: "Live translation" });
    expect(links[0].getAttribute("href")).toBe("/translation");
    expect(links[0].getAttribute("aria-current")).toBe("page");
  });

  it.each([
    ["the flag is off", false, translator],
    ["the role lacks translation.use", true, ME.judge],
  ])("has no link when %s", (_, flag, persona) => {
    flagOverrides.live_translation = flag;
    mockPersona = persona;
    render(<Header />);
    expect(screen.queryByRole("link", { name: "Live translation" })).toBeNull();
  });
});
