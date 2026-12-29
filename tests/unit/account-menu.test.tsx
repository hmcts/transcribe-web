import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import {
  displayNameOf,
  globalRolesLine,
  initialsOf,
} from "@/lib/shell/account";
import { ME } from "../access-helpers";

// DIAAT-550b, S-1.3 (shell-12): the avatar menu. Its Leave and Request access items are not
// here (BD-shell-12-1: they are on Your access, content-8 and content-9).

let mockPathname = "/";
let mockPersona: MeResponse = ME.judge;
let mockFeedbackOn = false;
let mockTheme = "light";
const mockOpenFeedback = vi.fn();
const mockSetTheme = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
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
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: mockFeedbackOn,
    openFeedback: mockOpenFeedback,
    setAbout: vi.fn(),
  }),
}));

import { AccountMenu } from "@/components/shell/account-menu";

afterEach(() => {
  mockPathname = "/";
  mockPersona = ME.judge;
  mockFeedbackOn = false;
  mockTheme = "light";
  mockOpenFeedback.mockReset();
  mockSetTheme.mockReset();
});

const withUser = (user: Partial<MeResponse["user"]>): MeResponse => ({
  ...ME.judge,
  user: { ...ME.judge.user, ...user },
});

function renderMenu(props: Parameters<typeof AccountMenu>[0] = {}) {
  render(<AccountMenu {...props} />);
  return screen.getByRole("button", { name: /your account/ });
}

async function open(props: Parameters<typeof AccountMenu>[0] = {}) {
  const user = userEvent.setup();
  const trigger = renderMenu(props);
  trigger.focus();
  await user.keyboard("{Enter}");
  return { user, trigger, menu: screen.getByRole("menu") };
}

const itemNames = () =>
  screen.getAllByRole("menuitem").map((item) => item.textContent);

describe("the avatar button", () => {
  it("shows the initials and is named with them first, then 'your account' and the name (AC-X6)", () => {
    mockPersona = withUser({ name: "Jane Ann Smith" });
    const trigger = renderMenu();
    expect(trigger.textContent).toBe("JA");
    expect(trigger.getAttribute("aria-label")).toBe(
      "JA, your account, Jane Ann Smith"
    );
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.className).toContain("size-8");
    expect(trigger.className).toContain("rounded-full");
  });

  it("falls back to the email's local part when there is no name", () => {
    mockPersona = withUser({ name: "", email: "mary.jones@localhost.test" });
    expect(renderMenu().getAttribute("aria-label")).toBe(
      "MJ, your account, mary.jones@localhost.test"
    );
  });

  it("says it is expanded once open", async () => {
    const { trigger } = await open();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("is rendered by the lib helpers the same way", () => {
    expect(initialsOf({ name: "  ada   lovelace ", email: "x@y" })).toBe("AL");
    expect(initialsOf({ name: "Madonna" })).toBe("M");
    expect(initialsOf({ name: "", email: "jsmith@x.test" })).toBe("J");
    expect(initialsOf({ name: "", email: "a_b-c@x.test" })).toBe("AB");
    expect(initialsOf({ name: "", email: "" })).toBe("?");
    expect(displayNameOf({ name: " ", email: "a@b.c" })).toBe("a@b.c");
  });
});

describe("the panel head", () => {
  it("shows the name and 'Signed in with Microsoft' with no global role", async () => {
    mockPersona = withUser({ name: "Jane Smith" });
    const { menu } = await open();
    expect(within(menu).getByText("Jane Smith")).toBeTruthy();
    expect(within(menu).getByText("Signed in with Microsoft")).toBeTruthy();
  });

  it("lists the global roles only, with the system administrator in this line alone", async () => {
    mockPersona = ME.sysadminMultiAsJudge;
    const { menu } = await open();
    expect(
      within(menu).getByText(
        "Jurisdiction super administrator, System administrator"
      )
    ).toBeTruthy();
    expect(within(menu).queryByText("Signed in with Microsoft")).toBeNull();
    // The jurisdiction roles are not global.
    expect(within(menu).queryByText(/Judge/)).toBeNull();
  });

  it("globalRolesLine is null with none, and lists each role once", () => {
    expect(globalRolesLine(ME.judge.assignments)).toBeNull();
    expect(
      globalRolesLine([
        { jurisdiction: null, role: "SystemAdministrator" },
        { jurisdiction: null, role: "SystemAdministrator" },
      ])
    ).toBe("System administrator");
  });
});

describe("the items", () => {
  it("for a judge: Your details, Your access, Help and support, appearance, then Sign out", async () => {
    await open();
    expect(itemNames()).toEqual([
      "Your details",
      "Your access",
      "Help and support",
      "Dark appearance",
      "Sign out",
    ]);
  });

  it("adds Give feedback before the appearance while the flag is on", async () => {
    mockFeedbackOn = true;
    await open();
    expect(itemNames()).toEqual([
      "Your details",
      "Your access",
      "Help and support",
      "Give feedback",
      "Dark appearance",
      "Sign out",
    ]);
  });

  it("has no Your details without dictation.use", async () => {
    mockPersona = ME.jurisdictionAdministrator;
    await open();
    expect(itemNames()).toEqual([
      "Your access",
      "Help and support",
      "Dark appearance",
      "Sign out",
    ]);
  });

  it("gives a system administrator with no jurisdiction Your access, and neither Leave nor Request access", async () => {
    mockPersona = ME.sysadminOnly;
    await open();
    expect(itemNames()).toEqual([
      "Your access",
      "Help and support",
      "Dark appearance",
      "Sign out",
    ]);
  });

  it("never has Leave or Request access, whatever the person holds (they are on Your access)", async () => {
    mockPersona = ME.manyJurisdictions;
    mockFeedbackOn = true;
    await open();
    expect(screen.queryByText(/^Leave/)).toBeNull();
    expect(screen.queryByText(/Request access/)).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Leave/ })).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("has Your access only in a working context; Sign out stays", async () => {
    mockPersona = ME.choose;
    await open();
    expect(itemNames()).toEqual([
      "Help and support",
      "Dark appearance",
      "Sign out",
    ]);
  });

  it("points at the right places, and Sign out is a link to /auth/logout", async () => {
    await open();
    const href = (name: string) =>
      screen.getByRole("menuitem", { name }).getAttribute("href");
    expect(href("Your details")).toBe("/your-details");
    expect(href("Your access")).toBe("/account");
    expect(href("Help and support")).toBe("/help");
    const signOut = screen.getByRole("menuitem", { name: "Sign out" });
    expect(signOut.tagName).toBe("A");
    expect(signOut.getAttribute("href")).toBe("/auth/logout");
  });

  it("separates Sign out from the rest", async () => {
    const { menu } = await open();
    const separators = menu.querySelectorAll('[role="separator"]');
    // After the head, and before Sign out.
    expect(separators).toHaveLength(2);
    const signOut = screen.getByRole("menuitem", { name: "Sign out" });
    expect(
      separators[1]?.compareDocumentPosition(signOut) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("is 240 px wide at least", async () => {
    const { menu } = await open();
    expect(menu.className).toContain("min-w-[240px]");
  });
});

describe("appearance", () => {
  it("says what pressing does, and switches to dark", async () => {
    const { user } = await open();
    await user.click(screen.getByRole("menuitem", { name: "Dark appearance" }));
    expect(mockSetTheme).toHaveBeenCalledWith("dark");
    // The prototype's item closes the menu.
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("offers Light appearance in the dark theme", async () => {
    mockTheme = "dark";
    const { user } = await open();
    await user.click(
      screen.getByRole("menuitem", { name: "Light appearance" })
    );
    expect(mockSetTheme).toHaveBeenCalledWith("light");
  });
});

describe("Give feedback", () => {
  it("opens the form once the menu has closed, with focus to come back to the avatar button", async () => {
    mockFeedbackOn = true;
    const { user, trigger } = await open();
    await user.click(screen.getByRole("menuitem", { name: "Give feedback" }));
    await waitFor(() => expect(mockOpenFeedback).toHaveBeenCalledWith(trigger));
    expect(mockOpenFeedback).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("keyboard (AC-X2)", () => {
  it("opens with Enter, moves with the arrows, and Escape gives focus back to the button", async () => {
    const { user, trigger } = await open();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("menuitem", { name: "Your details" })
      )
    );
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: "Your access" })
    );
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(
      screen.getByRole("menuitem", { name: "Sign out" })
    );
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("gives focus back to the button after a link to the page the person is on", async () => {
    mockPathname = "/help";
    const { user, trigger } = await open();
    await user.click(
      screen.getByRole("menuitem", { name: "Help and support" })
    );
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("leaves focus to the new page's heading after a link to another page", async () => {
    const { user, trigger } = await open();
    await user.click(screen.getByRole("menuitem", { name: "Your access" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).not.toBe(trigger);
  });
});

describe("while a session is live", () => {
  it("offers no link away from the page (Your details, Your access, Help, Sign out), only what does not navigate", async () => {
    mockFeedbackOn = true;
    await open({ hideLinks: true, hideSignOut: true });
    expect(itemNames()).toEqual(["Give feedback", "Dark appearance"]);
  });

  it("while a recording is processed, keeps the links and drops Sign out, as the live menu did", async () => {
    await open({ hideSignOut: true });
    expect(itemNames()).toEqual([
      "Your details",
      "Your access",
      "Help and support",
      "Dark appearance",
    ]);
  });
});
