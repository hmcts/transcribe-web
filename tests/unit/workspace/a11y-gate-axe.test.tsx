import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { computeAccessibleName } from "dom-accessibility-api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/lib/toast";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import { waitForToastsToGo } from "../../toast-helpers";
import {
  GATE_PAGES,
  type GatePage,
  mountPage,
  serveHearing,
  stubBrowserApis,
  TEMPLATES,
} from "./a11y-gate-harness";

// DIAAT-547, workspace-25-a11y-gate (AC-X1, DIAAT-566b): axe, with the wcag2a to wcag22aa tags, on
// the real workspace at /hearing/<id>/transcript, /hearing/current/notes and /hearing/current/details,
// in the page's resting state and with a menu, a dialog, a drawer and an alert showing: zero violations.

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

async function open(page: GatePage) {
  h.segments = [...page.segments];
  return mountPage(page);
}

/** The assertion every state ends with: axe finds nothing on what is on the page now. */
async function expectNoViolations(root: Element = document.body) {
  const violations = await scanWithAxe(root);
  expect(violations, describeViolations(violations)).toEqual([]);
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });

describe("the scan itself", () => {
  it("finds a real violation, so a pass means something", async () => {
    document.body.innerHTML =
      '<main><h1>Page</h1><button type="button"></button><img src="x.png"></main>';
    const violations = await scanWithAxe(document.body);
    expect(violations.map((v) => v.id).sort()).toEqual([
      "button-name",
      "image-alt",
    ]);
    document.body.innerHTML = "";
  });

  it("covers the five wcag tags the gate names", async () => {
    const { AXE_TAGS } = await import("../../a11y/scan-rules");
    expect([...AXE_TAGS]).toEqual([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
    ]);
  });
});

describe("at rest: zero violations on each page", () => {
  it("/hearing/<id>/transcript has its passages, player, search and actions", async () => {
    const view = await open(GATE_PAGES[0]);
    expect(
      screen.getByRole("search", { name: "Search the transcript" })
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play from 0:03" })).toBeTruthy();
    await expectNoViolations(view.container);
  });

  it("/hearing/current/notes has the editor, the sections and the dock", async () => {
    const view = await open(GATE_PAGES[1]);
    expect(
      screen.getByRole("navigation", { name: "Sections to dictate" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /^Record dictation/ })
    ).toBeTruthy();
    await expectNoViolations(view.container);
  });

  it("/hearing/current/details has the template's questions", async () => {
    const view = await open(GATE_PAGES[2]);
    expect(await screen.findByLabelText("Case number")).toBeTruthy();
    await expectNoViolations(view.container);
  });
});

// jsdom cannot see `aria-hidden-focus`: it needs layout to know which links are focusable, and the
// scans below pass. The real browser run found it (serious) with every one of these menus open,
// in light and dark (G-7, decisions/workspace-25-a11y-gate.md), so a green test here is not a
// green menu. The known-gap test at the end of this block holds the cause, and fails when fixed.
describe("with a menu open (jsdom: aria-hidden-focus cannot be seen here, see G-7)", () => {
  it("transcript: the hearing's More actions menu (jsdom, not aria-hidden-focus)", async () => {
    const user = userEvent.setup();
    const view = await open(GATE_PAGES[0]);
    await user.click(
      screen.getByRole("button", { name: /^More actions for / })
    );
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitem").length).toBeGreaterThan(2);
    // The page behind a Radix menu is aria-hidden: scan the page and the menu together.
    await expectNoViolations(document.body);
    expect(
      view.container.querySelector("[data-slot=workspace-header]")
    ).not.toBeNull();
  });

  it("transcript: the passage's More menu (jsdom, not aria-hidden-focus)", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    await user.click(
      screen.getByRole("button", { name: "More for passage at 0:03" })
    );
    expect(await screen.findByRole("menu")).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it("details: the Template chooser's list, and the More actions menu once there is work (jsdom, not aria-hidden-focus)", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[2]);
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    expect(await screen.findByRole("listbox")).toBeTruthy();
    await expectNoViolations(document.body);
    await user.keyboard("{Escape}");
    await user.type(screen.getByLabelText("Case number"), "1/2026");
    await user.click(
      await screen.findByRole("button", { name: /^More actions for / })
    );
    expect(await screen.findByRole("menu")).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it("known gap G-7: with the hearing menu open the page behind is aria-hidden while it still has focusable links and buttons, which a real browser reports as aria-hidden-focus (serious; fails when fixed: assert none, add the menu-open scan to the Playwright axe spec, delete this)", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    await user.click(
      screen.getByRole("button", { name: /^More actions for / })
    );
    await screen.findByRole("menu");
    const hidden = [...document.body.querySelectorAll("[aria-hidden=true]")];
    const focusableBehind = hidden.flatMap((el) =>
      [
        ...el.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])"
        ),
      ].filter((f) => !f.closest("[role=menu]"))
    );
    // Radix modal menus hide the page and trap focus, but the page's own controls stay in the
    // Tab order and axe's rule wants them out of it (inert) or the menu non-modal.
    expect(focusableBehind.length).toBeGreaterThan(0);
  });
});

describe("with a dialog open", () => {
  it("transcript: the delete confirm and the Export transcript dialog", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    await user.click(
      screen.getByRole("button", { name: /^More actions for / })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: /^Export transcript/ })
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await expectNoViolations(document.body);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(
      screen.getByRole("button", { name: /^More actions for / })
    );
    await user.click(await screen.findByRole("menuitem", { name: /^Delete/ }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it("transcript: Rename speaker", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    await user.click(
      screen.getByRole("button", { name: "Rename speaker Judge" })
    );
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it("notes: the leave-while-recording question", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[1]);
    await user.click(screen.getByRole("button", { name: /^Record dictation/ }));
    await flush();
    await user.click(screen.getByRole("link", { name: "Hearings" }));
    const box = await screen.findByRole("alertdialog");
    expect(box.textContent).toContain("You're still recording");
    expect(h.push).not.toHaveBeenCalled();
    await expectNoViolations(document.body);
  });

  it("details: the change-template dialog and the discard confirm", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[2]);
    await user.type(await screen.findByLabelText("Case number"), "1/2026");
    await user.click(await screen.findByRole("combobox", { name: "Template" }));
    await user.click(
      await screen.findByRole("option", { name: "Short reasons" })
    );
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await expectNoViolations(document.body);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    await user.click(
      await screen.findByRole("button", { name: /^More actions for / })
    );
    await user.click(
      await screen.findByRole("menuitem", { name: /Discard dictation/ })
    );
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    await expectNoViolations(document.body);
  });
});

describe("with a drawer open", () => {
  it("transcript: About this recording", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    await user.click(
      screen.getAllByRole("button", { name: "About this recording" })[0]
    );
    const drawer = await screen.findByRole("dialog");
    expect(
      within(drawer).getByRole("heading", { name: /About this recording/ })
    ).toBeTruthy();
    await expectNoViolations(document.body);
  });

  it("transcript: History", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[0]);
    await user.click(
      screen.getByRole("button", { name: /^More actions for / })
    );
    await user.click(await screen.findByRole("menuitem", { name: /History/ }));
    const drawer = await screen.findByRole("dialog");
    expect(
      within(drawer).getByRole("heading", { name: /History/ })
    ).toBeTruthy();
    await expectNoViolations(document.body);
  });
});

describe("with an alert showing", () => {
  it("transcript: a message that stays until it is dismissed (D24)", async () => {
    await open(GATE_PAGES[0]);
    act(() => {
      toast.error("The correction was not saved", {
        description: "Check your connection and try again.",
      });
    });
    const alert = await screen.findByText("The correction was not saved");
    expect(alert.closest('[role="alert"]')).not.toBeNull();
    await expectNoViolations(document.body);
  });

  it("notes: the recording failed banner", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[1]);
    await user.click(screen.getByRole("button", { name: /^Record dictation/ }));
    await flush();
    const banner = await screen.findByTestId("record-alert-banner");
    expect(banner.getAttribute("role")).toBe("alert");
    await expectNoViolations(document.body);
  });

  it("details: the error summary after Submit hearing with answers missing", async () => {
    const user = userEvent.setup();
    await open(GATE_PAGES[2]);
    await user.click(
      await screen.findByRole("button", { name: "Submit hearing" })
    );
    await waitFor(() =>
      expect(document.querySelector("[data-slot=error-summary]")).not.toBeNull()
    );
    await expectNoViolations(document.body);
  });
});

// Label in name (WCAG 2.5.3): what a person says to a voice control is the text they see, so the
// control's accessible name must contain it. axe's own `label-content-name-mismatch` needs real
// layout to see the visible text, so jsdom cannot run it (the browser run does); this reads the
// visible text from the markup (what is not `sr-only`, `hidden` or `aria-hidden`).
describe("label in name: every control's name contains its visible text", () => {
  const squash = (text: string) =>
    text.replace(/\s+/g, " ").trim().toLowerCase();
  function visibleText(element: Element): string {
    let text = "";
    for (const node of element.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
      else if (node instanceof Element) {
        if (node.matches('[hidden], [aria-hidden="true"], .sr-only')) continue;
        text += visibleText(node);
      }
    }
    return text;
  }

  async function mismatches(page: GatePage) {
    const view = await open(page);
    await screen.findAllByRole("link");
    const found: string[] = [];
    for (const element of view.container.querySelectorAll("button, a[href]")) {
      if (element.closest('[aria-hidden="true"], [hidden]')) continue;
      // A chooser shows its current value; what it is called is the label ("Template").
      if (element.getAttribute("role") === "combobox") continue;
      const visible = squash(visibleText(element));
      if (visible === "") continue;
      if (!squash(computeAccessibleName(element)).includes(visible)) {
        found.push(
          element.getAttribute("aria-label") ?? element.textContent ?? ""
        );
      }
    }
    view.unmount();
    return found;
  }

  it.each(GATE_PAGES)("$name", async (page) => {
    const found = await mismatches(page);
    expect(found).toEqual([]);
  });
});
