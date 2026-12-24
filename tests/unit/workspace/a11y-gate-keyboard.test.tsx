import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { computeAccessibleName } from "dom-accessibility-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/lib/toast";
import { waitForToastsToGo } from "../../toast-helpers";
import {
  GATE_PAGES,
  type GatePage,
  mountPage,
  serveHearing,
  stubBrowserApis,
  TEMPLATES,
} from "./a11y-gate-harness";

// DIAAT-547, workspace-25-a11y-gate (AC-X2, AC-X3, WCAG 2.1.2, 2.4.3): the keyboard on the real
// workspace as the three pages assemble it. Escape closes every menu, dialog and drawer and puts
// focus back where the judge was; Tab never leaves a dialog or a drawer while it is open; the tab
// order follows the page; nothing takes a positive tabindex. Each piece has its own suite; this is
// the whole, so a change to the shell cannot lose the focus return without a test here failing.

const h = vi.hoisted(() => ({
  segments: ["transcript"] as string[],
  push: vi.fn(),
  getLiveDraft: vi.fn(),
  putLiveDraft: vi.fn(),
  deleteLiveDraft: vi.fn(),
  fetchTemplates: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: h.push }),
  useSearchParams: () => new URLSearchParams(""),
  useSelectedLayoutSegments: () => h.segments,
  usePathname: () => `/hearing/x/${h.segments.join("/")}`,
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useFlagsRead: () => true,
  useHearingWorkspace: () => true,
  useHearingAssistant: () => false,
  useDecisionTab: () => false,
  useDictationEnabled: () => true,
  useMultiDayHearings: () => true,
  useTranscriptExport: () => true,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (permission: string) =>
      ["recording.own", "dictation.use"].includes(permission),
    active: null,
  }),
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
}));
vi.mock("@/hooks/use-media-query", () => ({
  useMediaQuery: () => true,
  default: () => true,
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: h.fetchTemplates,
}));
vi.mock("@/lib/auth-utils", () => ({
  getAuthToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/live-draft-telemetry", () => ({
  liveDraftTelemetry: {
    saveFailed: vi.fn(),
    autosaveStalled: vi.fn(),
    saveRecovered: vi.fn(),
    restoreSucceeded: vi.fn(),
    restoreFailed: vi.fn(),
  },
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: h.getLiveDraft,
  putLiveDraft: h.putLiveDraft,
  deleteLiveDraft: h.deleteLiveDraft,
}));

waitForToastsToGo();

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  stubBrowserApis();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  serveHearing(fetchMock);
  h.getLiveDraft.mockReset().mockResolvedValue(null);
  h.putLiveDraft.mockReset().mockResolvedValue(undefined);
  h.deleteLiveDraft.mockReset().mockResolvedValue(undefined);
  h.fetchTemplates.mockReset().mockResolvedValue(TEMPLATES);
  h.push.mockClear();
  document.title = "Before";
});
afterEach(() => {
  toast.dismiss();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type User = ReturnType<typeof userEvent.setup>;

async function open(page: GatePage) {
  h.segments = [...page.segments];
  return mountPage(page);
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });

const moreActions = () =>
  screen.getByRole("button", { name: /^More actions for / });

/** Focus is on `element` once the page has put it back (a frame later, as the menus do). */
async function expectFocusOn(element: HTMLElement) {
  await waitFor(() => expect(document.activeElement).toBe(element));
}

/** Tab `times` times: focus stays inside `container` (WCAG 2.1.2, 2.4.3: a dialog traps, and does not trap for ever). */
async function expectTabStaysIn(
  user: User,
  container: HTMLElement,
  times = 12
) {
  for (let i = 0; i < times; i += 1) {
    await user.tab();
    expect(
      container.contains(document.activeElement),
      `Tab ${i + 1} left the dialog, on ${document.activeElement?.outerHTML.slice(0, 80)}`
    ).toBe(true);
  }
  for (let i = 0; i < times; i += 1) {
    await user.tab({ shift: true });
    expect(container.contains(document.activeElement)).toBe(true);
  }
}

describe("Escape closes what is open and gives focus back (AC-X2)", () => {
  it("transcript: the hearing menu returns to its button", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const trigger = moreActions();
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("menu")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await expectFocusOn(trigger);
  });

  it("transcript: a passage's menu returns to its button", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const trigger = screen.getByRole("button", {
      name: "More for passage at 0:03",
    });
    await user.click(trigger);
    expect(await screen.findByRole("menu")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await expectFocusOn(trigger);
  });

  it("transcript: the About drawer returns to the button that opened it, and holds Tab while open", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const opener = screen.getAllByRole("button", {
      name: "About this recording",
    })[0];
    await user.click(opener);
    const drawer = await screen.findByRole("dialog");
    await expectTabStaysIn(user, drawer);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expectFocusOn(opener);
  });

  it("transcript: the History drawer, opened from the menu, returns to the menu's button", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const trigger = moreActions();
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /History/ }));
    const drawer = await screen.findByRole("dialog");
    await expectTabStaysIn(user, drawer);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expectFocusOn(trigger);
  });

  it("transcript: the Export dialog and the delete confirm return to the menu's button", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const trigger = moreActions();

    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: /^Export transcript/ })
    );
    const exporting = await screen.findByRole("dialog");
    await expectTabStaysIn(user, exporting);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expectFocusOn(trigger);

    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
    const confirm = await screen.findByRole("alertdialog");
    await expectTabStaysIn(user, confirm);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await expectFocusOn(trigger);
    // Nothing was deleted by closing it.
    expect(
      fetchMock.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === "DELETE"
      )
    ).toBe(false);
  });

  it("transcript: Rename speaker returns to its button", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const trigger = screen.getByRole("button", {
      name: "Rename speaker Judge",
    });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog");
    await expectTabStaysIn(user, dialog);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expectFocusOn(trigger);
  });

  it("notes: the leave question returns to the link, stays on the page and holds Tab", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[1]);
    await user.click(screen.getByRole("button", { name: /^Record dictation/ }));
    await flush();
    const link = screen.getByRole("link", { name: "Hearings" });
    link.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("alertdialog");
    await expectTabStaysIn(user, dialog);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await expectFocusOn(link);
    // Escape is "Keep recording": nothing left the page.
    expect(h.push).not.toHaveBeenCalled();
  });

  it("details: the template list, the change dialog and the discard confirm each return focus", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[2]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");

    const chooser = await screen.findByRole("combobox", { name: "Template" });
    await user.click(chooser);
    expect(await screen.findByRole("listbox")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await expectFocusOn(chooser);

    await user.click(chooser);
    await user.click(
      await screen.findByRole("option", { name: "Short reasons" })
    );
    const change = await screen.findByRole("alertdialog");
    await expectTabStaysIn(user, change);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await expectFocusOn(chooser);

    const trigger = await screen.findByRole("button", {
      name: /^More actions for /,
    });
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: /Discard dictation/ })
    );
    const discard = await screen.findByRole("alertdialog");
    await expectTabStaysIn(user, discard);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await expectFocusOn(trigger);
    // Escape is "keep it": the answer is still there.
    expect(
      (screen.getByLabelText("Case number") as HTMLInputElement).value
    ).toBe("1/2026");
  });
});

describe("the tab order follows the page", () => {
  /** Every Tab stop from the top of the page to the end, by name. */
  async function tabStops(user: User, limit = 80) {
    (document.activeElement as HTMLElement | null)?.blur();
    document.body.focus();
    const stops: HTMLElement[] = [];
    for (let i = 0; i < limit; i += 1) {
      await user.tab();
      const now = document.activeElement as HTMLElement;
      if (now === document.body || stops.includes(now)) break;
      stops.push(now);
    }
    return stops;
  }
  const nameOf = (element: HTMLElement) =>
    computeAccessibleName(element).trim().replace(/\s+/g, " ");

  it("nothing is given a tabindex above 0, and every Tab stop has a name", async () => {
    for (const page of GATE_PAGES) {
      const user = userEvent.setup();
      const view = await open(page);
      await screen.findAllByRole("link");
      expect(
        view.container.querySelectorAll(
          "[tabindex]:not([tabindex^='-']):not([tabindex='0'])"
        ).length,
        page.name
      ).toBe(0);
      const stops = await tabStops(user);
      expect(stops.length, page.name).toBeGreaterThan(5);
      for (const stop of stops) {
        expect(
          nameOf(stop) !== "",
          `${page.name}: a Tab stop with no name: ${stop.outerHTML.slice(0, 100)}`
        ).toBeTruthy();
      }
      view.unmount();
    }
  });

  it("transcript: breadcrumb, header, tabs, then the player, then the passages", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const names = (await tabStops(user)).map(nameOf);
    const at = (name: string | RegExp) =>
      names.findIndex((n) =>
        typeof name === "string" ? n === name : name.test(n)
      );
    expect(at("Hearings")).toBe(0);
    expect(at("Hearings")).toBeLessThan(at(/^Transcript/));
    expect(at(/^Transcript/)).toBeLessThan(at("Play"));
    expect(at("Play")).toBeLessThan(at("Play from 0:03"));
    expect(at("Play from 0:03")).toBeLessThan(at("Play from 13:49"));
  });

  it("notes: header and tabs, then the sections and editor, then the dock last", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[1]);
    const names = (await tabStops(user)).map(nameOf);
    expect(names[0]).toBe("Hearings");
    const record = names.findIndex((n) => /^Record dictation/.test(n));
    const sections = names.findIndex((n) => /^Background/.test(n));
    expect(sections).toBeGreaterThan(-1);
    expect(record).toBeGreaterThan(sections);
    // The dock is after the page's content in the tab order, as it is at the bottom of the screen.
    const dock = screen.getByRole("region", { name: "Dictation controls" });
    const stops = Array.from(
      dock.querySelectorAll<HTMLElement>("button, a[href]")
    ).map(nameOf);
    expect(names.slice(-stops.length)).toEqual(stops);
  });

  it("details: the questions are in the order they are asked", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[2]);
    await screen.findByLabelText("Case number");
    const names = (await tabStops(user)).map(nameOf);
    const caseNumber = names.indexOf("Case number");
    const appellant = names.indexOf("Appellant name");
    expect(caseNumber).toBeGreaterThan(-1);
    expect(appellant).toBe(caseNumber + 1);
    expect(
      names.findIndex((n) => /^Venue\s*\(optional\)$/.test(n))
    ).toBeGreaterThan(appellant);
  });

  it("transcript: the Add audio drop zone is one Tab stop, a button with a name (G-2 fixed)", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const stops = await tabStops(user);
    const dropZones = stops.filter((stop) => /audio file/i.test(nameOf(stop)));
    expect(dropZones).toHaveLength(1);
    expect(dropZones[0].getAttribute("role")).toBe("button");
    expect(
      stops.some((stop) => stop.getAttribute("role") === "presentation")
    ).toBe(false);
  });

  it("notes and details: Submit hearing is one Tab stop, the header's (AC-X16)", async () => {
    for (const page of [GATE_PAGES[1], GATE_PAGES[2]]) {
      const user = userEvent.setup();
      await open(page);
      await screen.findByRole("button", { name: "Submit hearing" });
      const names = (await tabStops(user)).map(nameOf);
      expect(names.filter((n) => n === "Submit hearing")).toHaveLength(1);
      cleanup();
    }
  });
});

describe("shortcuts use a modifier, and the section keys keep focus where it is (AC-X5, SD-17)", () => {
  const live = () => document.getElementById("sr-status")?.textContent ?? "";

  it("notes: Alt+2 chooses the second section, keeps focus, and says so; other keys do nothing", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[1]);
    const first = await screen.findByRole("button", { name: /^Background/ });
    expect(first.getAttribute("aria-keyshortcuts")).toBe("Alt+1");
    const editorOrRecord = screen.getByRole("button", {
      name: /^Record dictation into Background/,
    });
    editorOrRecord.focus();

    // Single keys, and Alt with other modifiers, are not shortcuts.
    await user.keyboard("2");
    await user.keyboard("r");
    await user.keyboard("/");
    await user.keyboard("{Control>}{Alt>}2{/Alt}{/Control}");
    await user.keyboard("{Shift>}{Alt>}2{/Alt}{/Shift}");
    expect(
      screen.queryByRole("button", { name: /^Record dictation into Findings/ })
    ).toBeNull();
    expect(live()).not.toContain("Dictating into");

    await user.keyboard("{Alt>}2{/Alt}");
    expect(
      await screen.findByRole("button", {
        name: /^Record dictation into Findings/,
      })
    ).toBeTruthy();
    await waitFor(() => expect(live()).toContain("Dictating into Findings"));
    // Focus did not move: it is still on the record control, which now names the new section.
    expect(
      document.activeElement?.closest("[data-slot=dictation-dock]")
    ).not.toBeNull();
    expect(document.activeElement?.textContent).toMatch(/Record dictation/);
  });

  it("notes: Alt+digit stops the browser's own shortcut (Firefox on Linux switches tabs on it); no other key combination is stopped", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[1]);
    const record = await screen.findByRole("button", {
      name: /^Record dictation into Background/,
    });
    record.focus();
    // fireEvent returns false when a listener called preventDefault on a cancelable event.
    const press = (init: KeyboardEventInit) =>
      fireEvent.keyDown(record, {
        code: "Digit2",
        key: "2",
        cancelable: true,
        bubbles: true,
        ...init,
      });
    expect(press({ altKey: true })).toBe(false);
    // The same key with another modifier, or alone, is the browser's and the page's business.
    expect(press({ altKey: true, shiftKey: true })).toBe(true);
    expect(press({ altKey: true, ctrlKey: true })).toBe(true);
    expect(press({ altKey: true, metaKey: true })).toBe(true);
    expect(press({})).toBe(true);
    // Alt+digit with no such section is left to the browser too.
    expect(press({ altKey: true, code: "Digit9", key: "9" })).toBe(true);
    await user.keyboard("{Escape}");
  });

  it("transcript: no plain key does anything, and Alt+digit is not claimed there", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    const before = document.body.innerHTML;
    await user.keyboard("a");
    await user.keyboard("1");
    await user.keyboard("?");
    await user.keyboard("{Alt>}1{/Alt}");
    expect(document.body.innerHTML).toBe(before);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
