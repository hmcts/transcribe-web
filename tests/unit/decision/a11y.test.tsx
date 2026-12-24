import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// decision-21 (DIAAT-538, DIAAT-566, AC-X1 to AC-X16, D16): axe over every state of the Decision tab on the real
// tab and the real status provider, in light and dark; the keyboard doing each step; the offsets that keep
// focus out from under the sticky header and the dock; and the single-column layout for 320 px.
// jsdom has no layout and no colours: contrast is tests/unit/decision/contrast.test.ts, geometry and forced
// colours were checked in a browser. Each of the 13 states below is scanned in both themes.

const h = vi.hoisted(() => ({
  getDecision: vi.fn(),
  previewDecision: vi.fn(),
  createDecision: vi.fn(),
  setDecisionStatus: vi.fn(),
  getVersion: vi.fn(),
  listVersions: vi.fn(),
  restoreVersion: vi.fn(),
  fetchDecisionFile: vi.fn(),
  removeQuote: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  push: vi.fn(),
  search: "",
  workspace: null as null | {
    hearingId: string;
    record: { template: { id: string } | null } | null;
    caseReference: string | null;
  },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  previewDecision: h.previewDecision,
  createDecision: h.createDecision,
  setDecisionStatus: h.setDecisionStatus,
  getVersion: h.getVersion,
  listVersions: h.listVersions,
  restoreVersion: h.restoreVersion,
  fetchDecisionFile: h.fetchDecisionFile,
  removeQuote: h.removeQuote,
}));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => h.workspace,
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("@/lib/announce", () => ({ announce: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push }),
  usePathname: () => "/hearing/abc/decision",
  useSearchParams: () => new URLSearchParams(h.search),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: { href: string; children: ReactNode } & Record<string, unknown>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DecisionTab } from "@/components/workspace/decision/decision-tab";
import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import {
  type DecisionAnswers,
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import type { AvailableTemplate } from "@/lib/templates-api";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
  incompleteDocument,
  issuedDocument,
  twoDayDocument,
} from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {
      // No-op for jsdom.
    }
    unobserve() {
      // No-op for jsdom.
    }
    disconnect() {
      // No-op for jsdom.
    }
  }
);

const HEARING = FIXTURE_HEARING_IDS.complete;
const refusal = (status: number, code: string) =>
  new DecisionError({ status, code, message: `refused: ${code}` });

const TEMPLATE: AvailableTemplate = {
  id: "t-1",
  name: "Decision and reasons",
  service: null,
  fields: [
    {
      tag: "Appellant",
      label: "Appellant name",
      type: "text",
      required: true,
      options: [],
    },
  ],
};

const draft = (over: Partial<DecisionDocument> = {}): DecisionDocument => ({
  ...completeDocument(),
  state: "draft",
  version: 5,
  saved_at: "2026-12-16T11:40:00Z",
  ...over,
});
const ready = () => draft({ state: "ready", version: 6 });
const versionThree = (): DecisionDocument => {
  const doc = draft();
  for (const block of Object.values(doc.blocks)) block.editable = false;
  return { ...doc, view: { version: 3, current: false } };
};

let setAnswer: ReturnType<typeof vi.fn>;

function Page() {
  const answers: DecisionAnswers = {
    template: TEMPLATE,
    values: {},
    yourDetailsHref: "/your-details",
    setAnswer: setAnswer as unknown as DecisionAnswers["setAnswer"],
  };
  return (
    <DictationContextProvider
      value={{ answers } as unknown as DictationContextValue}
    >
      <DecisionStateProvider enabled hearingId={HEARING} templateId="t-1">
        <main>
          <h1>Hearing</h1>
          <DecisionTab subject="hearing" />
        </main>
      </DecisionStateProvider>
    </DictationContextProvider>
  );
}

/** Open the tab on `document` and wait for the heading of the checklist (or the state's own words). */
async function open(first: DecisionDocument) {
  h.getDecision.mockResolvedValue(first);
  const view = render(<Page />);
  await screen.findByRole("article", { name: "Decision and reasons document" });
  return view;
}

function setTheme(theme: "light" | "dark") {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

/** The assertion every state ends with: axe finds nothing, in the light theme and in the dark. */
async function expectNoViolations(root: Element = document.body) {
  for (const theme of ["light", "dark"] as const) {
    setTheme(theme);
    const violations = await scanWithAxe(root);
    expect(violations, `${theme}: ${describeViolations(violations)}`).toEqual(
      []
    );
  }
  setTheme("light");
}

beforeEach(() => {
  for (const fn of [
    h.getDecision,
    h.previewDecision,
    h.createDecision,
    h.setDecisionStatus,
    h.getVersion,
    h.listVersions,
    h.restoreVersion,
    h.fetchDecisionFile,
    h.removeQuote,
    h.push,
    h.toast,
    h.toast.success,
    h.toast.error,
  ]) {
    fn.mockReset();
  }
  h.search = "";
  h.workspace = {
    hearingId: HEARING,
    record: { template: { id: "t-1" } },
    caseReference: "PA/12345/2026",
  };
  setAnswer = vi.fn().mockResolvedValue(undefined);
  h.listVersions.mockResolvedValue({
    versions: [
      {
        number: 5,
        created_at: "2026-12-16T11:40:00Z",
        who: "Judge Ash",
        summary: ["Edited “Reasons”"],
        current: true,
        locked: false,
      },
      {
        number: 3,
        created_at: "2026-12-04T17:05:00Z",
        who: "Judge Ash",
        summary: ["Dictated “Evidence”"],
        current: false,
        locked: false,
      },
    ],
    nextBefore: null,
  });
  h.getVersion.mockResolvedValue(versionThree());
});
afterEach(() => setTheme("light"));

describe("axe, every state of the tab (light and dark)", () => {
  it("1 loading", async () => {
    h.getDecision.mockReturnValue(new Promise(() => undefined));
    const { container } = render(<Page />);
    expect(screen.getByRole("status")).toHaveTextContent(/Loading/);
    await expectNoViolations(container);
  });

  it("2 could not load", async () => {
    h.getDecision.mockRejectedValue(refusal(500, "unknown"));
    const { container } = render(<Page />);
    await screen.findByRole("heading", {
      name: "The decision could not be loaded",
    });
    await expectNoViolations(container);
  });

  it("3 no template", async () => {
    h.workspace = {
      hearingId: HEARING,
      record: { template: null },
      caseReference: null,
    };
    const { container } = render(<Page />);
    expect(
      await screen.findByText("This hearing has no template")
    ).toBeTruthy();
    await expectNoViolations(container);
  });

  it("4 not available (the server says the decision is not on)", async () => {
    h.getDecision.mockRejectedValue(refusal(404, "decision_tab_off"));
    const { container } = render(<Page />);
    await waitFor(() => expect(h.getDecision).toHaveBeenCalled());
    await screen.findByText(/not available/i);
    await expectNoViolations(container);
  });

  it("5 partial: gaps left, the checklist, the chips", async () => {
    const { container } = await open(incompleteDocument());
    expect(
      screen.getAllByRole("button", { name: /^\[/ }).length
    ).toBeGreaterThan(0);
    await expectNoViolations(container);
  });

  it("6 complete: nothing left to finish", async () => {
    const { container } = await open(draft());
    expect(
      screen.getByRole("heading", { name: /Ready to issue/ })
    ).toBeTruthy();
    await expectNoViolations(container);
  });

  it("7 issued", async () => {
    const { container } = await open(issuedDocument());
    expect(
      screen.getByRole("button", { name: "Make a new version" })
    ).toBeTruthy();
    await expectNoViolations(container);
  });

  it("8 viewing a version (read only, with its banner)", async () => {
    h.search = "version=3";
    h.getDecision.mockResolvedValue(draft());
    const { container } = render(<Page />);
    await screen.findByText(/Viewing version 3/);
    await expectNoViolations(container);
  });

  it("9 the Add dialog", async () => {
    const user = userEvent.setup();
    await open(incompleteDocument());
    await user.click(
      screen.getByRole("button", { name: /^\[Appellant name\]/ })
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "Appellant name" })
    ).toBeTruthy();
    await expectNoViolations();
  });

  it("10 the Restore dialog", async () => {
    const user = userEvent.setup();
    await open(draft());
    await user.click(screen.getByRole("button", { name: "Versions" }));
    await user.click(
      await screen.findByRole("button", { name: "Restore version 3" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Restore version 3?",
    });
    expect(dialog).toBeTruthy();
    await expectNoViolations();
  });

  it("11 the New version dialog", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    await user.click(
      screen.getByRole("button", { name: "Make a new version" })
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(
      within(dialog).getByRole("heading", { name: "Make a new version?" })
    ).toBeTruthy();
    await expectNoViolations();
  });

  it("12 the Versions drawer", async () => {
    const user = userEvent.setup();
    await open(draft());
    await user.click(screen.getByRole("button", { name: "Versions" }));
    const drawer = await screen.findByRole("dialog");
    await within(drawer).findByText(/Dictated “Evidence”/);
    await expectNoViolations();
  });

  it("13 the error summary (Mark as ready with gaps left)", async () => {
    const user = userEvent.setup();
    const { container } = await open(incompleteDocument());
    await user.click(
      screen.getByRole("button", { name: "Mark as ready to issue" })
    );
    await waitFor(() =>
      expect(document.getElementById("err-sum")).toHaveFocus()
    );
    expect(document.getElementById("err-sum")?.getAttribute("role")).toBe(
      "alert"
    );
    await expectNoViolations(container);
  });
});

describe("the keyboard does each step (AC-X2, AC-X6, AC-X7)", () => {
  it("reads: every control is a native button, link or the one named textbox, none with a positive tabindex", async () => {
    await open(draft());
    const tabbables = document.querySelectorAll<HTMLElement>(
      "button, a[href], [contenteditable=true], [tabindex]"
    );
    expect(tabbables.length).toBeGreaterThan(0);
    for (const el of tabbables) {
      const tabindex = el.getAttribute("tabindex");
      if (tabindex !== null)
        expect(
          Number(tabindex),
          el.outerHTML.slice(0, 120)
        ).toBeLessThanOrEqual(0);
      const role = el.getAttribute("role");
      if (el.tagName === "DIV" || el.tagName === "SPAN") {
        // A non-native control is the textbox or a programmatic focus target (tabindex -1), nothing else.
        expect(
          role === "textbox" || tabindex === "-1",
          el.outerHTML.slice(0, 120)
        ).toBe(true);
      }
    }
  });

  it("no block is a textbox that contains a button or a link (the prototype's nested-interactive defect, 2.0.4 item 8)", async () => {
    await open(incompleteDocument());
    for (const box of document.querySelectorAll('[role="textbox"]')) {
      expect(
        box.querySelector("button, a[href], [role=button], [role=link]")
      ).toBeNull();
    }
  });

  it("Tab reaches every button and link, in an order that lets the judge go through the page", async () => {
    const user = userEvent.setup();
    await open(draft());
    const seen = new Set<Element>();
    for (let i = 0; i < 80; i += 1) {
      await user.tab();
      const active = document.activeElement;
      if (!active || active === document.body) break;
      if (seen.has(active)) break;
      seen.add(active);
    }
    const buttons = [
      ...document.querySelectorAll<HTMLElement>("main button, main a[href]"),
    ].filter(
      (el) =>
        !el.closest("[inert]") &&
        el.getAttribute("tabindex") !== "-1" &&
        !el.hasAttribute("disabled")
    );
    for (const el of buttons) {
      expect(
        seen.has(el),
        `not reached by Tab: ${el.outerHTML.slice(0, 120)}`
      ).toBe(true);
    }
  });

  it("adds an answer: Enter on the chip opens the dialog with focus inside, Escape closes it and focus returns", async () => {
    const user = userEvent.setup();
    await open(incompleteDocument());
    const chip = screen.getByRole("button", { name: /^\[Appellant name\]/ });
    chip.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Focus goes back to the chip that opened it (the document is unchanged, so the chip is still there).
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /^\[Appellant name\]/ })
      ).toHaveFocus()
    );
  });

  it("marks ready, from the keyboard, and the error summary takes focus when things are left", async () => {
    const user = userEvent.setup();
    await open(incompleteDocument());
    const button = screen.getByRole("button", {
      name: "Mark as ready to issue",
    });
    button.focus();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(document.getElementById("err-sum")).toHaveFocus()
    );
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
  });

  it("marks ready then issued with Enter and Space", async () => {
    const user = userEvent.setup();
    await open(draft());
    h.setDecisionStatus
      .mockResolvedValueOnce(ready())
      .mockResolvedValueOnce({ ...issuedDocument(), version: 7 });
    screen.getByRole("button", { name: "Mark as ready to issue" }).focus();
    await user.keyboard("{Enter}");
    const issue = await screen.findByRole(
      "button",
      { name: "Mark as issued" },
      { timeout: 3000 }
    );
    issue.focus();
    await user.keyboard(" ");
    await waitFor(() => expect(h.setDecisionStatus).toHaveBeenCalledTimes(2));
    expect(h.setDecisionStatus.mock.calls[1].slice(0, 2)).toEqual([
      HEARING,
      "issued",
    ]);
  });

  it("makes a new version: Enter opens the confirm, Escape keeps it issued and focus returns to the button", async () => {
    const user = userEvent.setup();
    await open(issuedDocument());
    const button = screen.getByRole("button", { name: "Make a new version" });
    button.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      screen.getByRole("button", { name: "Make a new version" })
    ).toHaveFocus();
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
  });

  it("opens the Versions drawer with Enter, and Escape closes it with focus back on Versions", async () => {
    const user = userEvent.setup();
    await open(draft());
    const versions = screen.getByRole("button", { name: "Versions" });
    versions.focus();
    await user.keyboard("{Enter}");
    const drawer = await screen.findByRole("dialog");
    expect(drawer.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus();
  });

  it("removes a quote from the keyboard: Enter on Remove takes it out and focus stays in the document", async () => {
    const user = userEvent.setup();
    const doc = { ...twoDayDocument(), state: "draft" as const, version: 5 };
    await open(doc);
    h.removeQuote.mockResolvedValue({
      ...doc,
      quotes: doc.quotes.slice(1),
      version: 6,
    });
    const remove = screen.getAllByRole("button", { name: /^Remove/ })[0];
    remove.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(h.removeQuote).toHaveBeenCalledTimes(1));
    expect(h.removeQuote.mock.calls[0][0]).toBe(HEARING);
    await waitFor(() =>
      expect(document.body.contains(document.activeElement)).toBe(true)
    );
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("offsets that keep focus clear of the sticky header, the recording bar and the dock (AC-X3)", () => {
  const css = (file: string) =>
    readFileSync(path.join(process.cwd(), "app", file), "utf8");

  it("the page's scroll padding counts --chrome-top and --dock-h", () => {
    const tokens = css("bn-tokens.css");
    expect(tokens).toMatch(/scroll-padding-top:\s*calc\(var\(--chrome-top\)/);
    expect(tokens).toMatch(/scroll-padding-bottom:[^;]*var\(--dock-h/);
  });

  it("the error summary scrolls under both --chrome-top and --pinned-top", () => {
    expect(css("globals.css")).toMatch(
      /\.decision-error-summary\s*\{[^}]*scroll-margin-top:\s*calc\(var\(--chrome-top, 0px\) \+ var\(--pinned-top, 0px\)/
    );
  });

  it("the rail is sticky under --chrome-top only where the window is tall enough", () => {
    expect(css("globals.css")).toMatch(
      /@media \(min-width: 1101px\) and \(min-height: 640px\)\s*\{\s*\.decision-rail\s*\{[^}]*position:\s*sticky;[^}]*top:\s*calc\(var\(--chrome-top, 0px\)/
    );
  });
});

describe("reflow: one column until 1101 px (WCAG 1.4.10, 320 px and 400% zoom)", () => {
  const globals = readFileSync(
    path.join(process.cwd(), "app", "globals.css"),
    "utf8"
  );

  it("the grid is a single column by default and two only from 1101 px", () => {
    expect(globals).toMatch(
      /\.decision-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/
    );
    expect(globals).toMatch(
      /@media \(min-width: 1101px\)\s*\{\s*\.decision-grid\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\) 320px;/
    );
  });

  it("the document wraps long words and narrows its padding on a phone", () => {
    expect(globals).toMatch(
      /\.decision-doc\s*\{[^}]*overflow-wrap:\s*anywhere;/
    );
    expect(globals).toMatch(
      /@media \(max-width: 640px\)\s*\{\s*\.decision-docwrap\s*\{\s*padding:\s*8px;/
    );
  });

  it("the rail comes after the document in the page, so it falls under it in one column", async () => {
    await open(draft());
    const grid = document.querySelector("[data-slot=decision-grid]");
    expect(grid).not.toBeNull();
    const [first, second] = Array.from(grid?.children ?? []);
    expect(first?.querySelector("[data-slot=decision-toolbar]")).not.toBeNull();
    expect(
      second?.querySelector(".decision-rail, [data-slot=decision-rail]") ??
        second
    ).toBeTruthy();
  });
});

describe("the scan finds a real violation, so a pass means something", () => {
  it("a button with no name is reported inside the tab's own markup", async () => {
    await open(draft());
    const bad = document.createElement("button");
    document.querySelector("main")?.appendChild(bad);
    const violations = await scanWithAxe(document.body);
    bad.remove();
    expect(violations.map((v) => v.id)).toContain("button-name");
  });
});
