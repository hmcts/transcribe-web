import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-543 AC 5.1.2, S-5.4, DA-12 (P:2899-2919): the Versions button, its drawer, and Restore. The client is
// replaced by calls the test answers; the sheet and the dialog are the real ones.

const h = vi.hoisted(() => ({
  listVersions: vi.fn(),
  restoreVersion: vi.fn(),
  createVersion: vi.fn(),
  decisionState: null as null | {
    holdSaves: <T>(operation: () => Promise<T>) => Promise<T>;
  },
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/decision/api", () => ({
  listVersions: h.listVersions,
  restoreVersion: h.restoreVersion,
  createVersion: h.createVersion,
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("@/components/workspace/decision/use-decision-state", () => ({
  useDecisionState: () => h.decisionState,
}));

import {
  CREATE_VERSION_FAILED,
  CREATE_VERSION_UNSAVED,
  createdToast,
  EARLIER_FAILED_TEXT,
  LIST_FAILED_TEXT,
  NO_VERSIONS_TEXT,
  notRestoredCount,
  restoredToast,
  VERSIONS_INTRO,
  VersionsControl,
  versionsTitle,
} from "@/components/workspace/decision/versions-drawer";
import {
  DictationContextProvider,
  type DictationContextValue,
} from "@/components/workspace/dictation/dictation-context";
import { AutosaveProvider } from "@/lib/decision/autosave-context";
import { DecisionError } from "@/lib/decision/errors";
import type {
  DecisionDocument,
  DecisionVersionSummary,
} from "@/lib/decision/types";
import { describeViolations, scanWithAxe } from "../../a11y/axe-jsdom";
import "../workspace/dom-matchers";
import {
  completeDocument,
  FIXTURE_HEARING_IDS,
} from "../../fixtures/decision-document";

/** The accessible name and description of an element, from the ids ARIA points at (no jest-dom here). */
function textOfIds(element: Element, attribute: string): string {
  return (element.getAttribute(attribute) ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
const nameOf = (element: Element) => textOfIds(element, "aria-labelledby");
const descriptionOf = (element: Element) =>
  textOfIds(element, "aria-describedby");

const HEARING = FIXTURE_HEARING_IDS.complete;
const refusal = (status: number, code: string, document?: DecisionDocument) =>
  new DecisionError({ status, code, message: `refused: ${code}`, document });

function item(
  number: number,
  over: Partial<DecisionVersionSummary> = {}
): DecisionVersionSummary {
  return {
    number,
    created_at: `2026-12-0${Math.min(number, 9)}T12:05:00Z`,
    who: "Judge Ash",
    summary: [`Edited “Background” (${number})`],
    current: false,
    locked: false,
    ...over,
  };
}

/** Five versions, the fifth current (the prototype's list). */
function five(): DecisionVersionSummary[] {
  return [5, 4, 3, 2, 1].map((n) =>
    item(n, {
      current: n === 5,
      summary:
        n === 5
          ? [
              "Quoted the appellant at 13:49 under “The evidence”",
              "Edited “Background”",
            ]
          : [`Line for ${n}`],
    })
  );
}

function current(over: Partial<DecisionDocument> = {}): DecisionDocument {
  return {
    ...completeDocument(),
    state: "draft",
    version: 5,
    saved_at: "2026-12-16T11:40:00Z",
    ...over,
  };
}

function restoredDocument(version = 6): DecisionDocument {
  return { ...current(), version };
}

const spies = {
  onView: vi.fn(),
  onRestored: vi.fn(),
  onChanged: vi.fn(),
};

function Harness({
  document = current(),
  caseReference = "PA/12345/2026",
}: {
  document?: DecisionDocument;
  caseReference?: string | null;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  return (
    <main>
      <VersionsControl
        hearingId={HEARING}
        caseReference={caseReference}
        document={document}
        buttonRef={ref}
        onView={spies.onView}
        onRestored={spies.onRestored}
        onChanged={spies.onChanged}
      />
      <button type="button">After</button>
    </main>
  );
}

async function openDrawer() {
  await userEvent.click(screen.getByRole("button", { name: "Versions" }));
  return screen.findByRole("dialog", { name: /^Versions/ });
}

beforeEach(() => {
  h.listVersions.mockReset();
  h.restoreVersion.mockReset();
  h.createVersion.mockReset();
  h.decisionState = null;
  h.toast.success.mockReset();
  h.toast.error.mockReset();
  spies.onView.mockReset();
  spies.onRestored.mockReset();
  spies.onChanged.mockReset();
  h.listVersions.mockResolvedValue({ versions: five(), nextBefore: null });
});

describe("the button and the drawer", () => {
  it("is a button named Versions that opens a drawer titled with the case reference", async () => {
    render(<Harness />);
    expect(h.listVersions).not.toHaveBeenCalled();
    const drawer = await openDrawer();
    expect(nameOf(drawer)).toBe("Versions · PA/12345/2026");
    expect(descriptionOf(drawer)).toBe(VERSIONS_INTRO);
    expect(h.listVersions).toHaveBeenCalledWith(HEARING);
  });

  it("is titled Versions alone when there is no case reference", async () => {
    render(<Harness caseReference={null} />);
    expect(nameOf(await openDrawer())).toBe("Versions");
    expect(versionsTitle(null)).toBe("Versions");
    expect(versionsTitle("X/1")).toBe("Versions · X/1");
  });

  it("adds the issued sentence to the intro when the decision is issued", async () => {
    render(<Harness document={current({ state: "issued" })} />);
    expect(descriptionOf(await openDrawer())).toBe(
      `${VERSIONS_INTRO} The issued version can’t be changed.`
    );
  });

  it("says it is loading, then lists the versions", async () => {
    let resolve!: (page: unknown) => void;
    h.listVersions.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<Harness />);
    const drawer = await openDrawer();
    expect(within(drawer).getByRole("status")).toHaveTextContent(
      "Loading versions…"
    );
    await act(async () => resolve({ versions: five(), nextBefore: null }));
    expect(within(drawer).queryByRole("status")).not.toBeInTheDocument();
    expect(within(drawer).getAllByRole("listitem").length).toBeGreaterThan(4);
  });

  it("reads the list again each time it is opened", async () => {
    render(<Harness />);
    await openDrawer();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    await openDrawer();
    expect(h.listVersions).toHaveBeenCalledTimes(2);
  });

  it("does not remove the focus outline from a row (AC-X3: the row takes focus when rows are added)", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    const rows = drawer.querySelectorAll("li[data-version]");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.className).not.toMatch(/outline-none/);
    }
  });

  it("closes on Escape and puts focus back on the Versions button", async () => {
    render(<Harness />);
    await openDrawer();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus();
  });

  it("closes on Close and puts focus back on the Versions button", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Close" })
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus();
  });

  it("keeps focus inside while open", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    for (let i = 0; i < 12; i++) await userEvent.tab();
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(screen.getByText("After")).not.toHaveFocus();
  });
});

describe("the rows", () => {
  it("lists newest first, with who and when, and the lines as a bulleted list", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    const rows = Array.from(
      drawer.querySelectorAll<HTMLElement>("li[data-version]")
    );
    expect(rows.map((row) => row.dataset.version)).toEqual([
      "5",
      "4",
      "3",
      "2",
      "1",
    ]);
    const newest = rows[0];
    expect(newest).toHaveTextContent("Version 5 (current)");
    expect(newest).toHaveTextContent(/\d{1,2} Dec 2026, \d\d:\d\d · Judge Ash/);
    const lines = within(newest).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual([
      "Quoted the appellant at 13:49 under “The evidence”",
      "Edited “Background”",
    ]);
  });

  it("gives the current version neither View nor Restore", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    const row = drawer.querySelector<HTMLElement>('li[data-version="5"]');
    expect(row).not.toBeNull();
    expect(
      within(row as HTMLElement).queryByRole("button")
    ).not.toBeInTheDocument();
  });

  it("names View and Restore with the version, the visible text first (AC-X6)", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    const view = within(drawer).getByRole("button", { name: "View version 3" });
    const restore = within(drawer).getByRole("button", {
      name: "Restore version 3",
    });
    expect(view).toHaveTextContent(/^View/);
    expect(restore).toHaveTextContent(/^Restore/);
    expect(
      within(drawer).getAllByRole("button", { name: /^View version/ })
    ).toHaveLength(4);
    expect(
      within(drawer).getAllByRole("button", { name: /^Restore version/ })
    ).toHaveLength(4);
  });

  it("marks a locked version Issued in text", async () => {
    h.listVersions.mockResolvedValue({
      versions: [
        item(6, {
          current: true,
          locked: true,
          summary: ["Marked as issued."],
        }),
        item(5, { locked: false }),
      ],
      nextBefore: null,
    });
    render(<Harness document={current({ state: "issued", version: 6 })} />);
    const drawer = await openDrawer();
    const row = drawer.querySelector<HTMLElement>('li[data-version="6"]');
    expect(within(row as HTMLElement).getByText("Issued")).toBeInTheDocument();
    expect(row).toHaveTextContent("Version 6 (current)");
    const other = drawer.querySelector<HTMLElement>('li[data-version="5"]');
    expect(
      within(other as HTMLElement).queryByText("Issued")
    ).not.toBeInTheDocument();
  });

  it("marks an older locked version Issued, with View and Restore while the decision is a draft", async () => {
    h.listVersions.mockResolvedValue({
      versions: [
        item(7, { current: true }),
        item(6, { locked: true, summary: ["Marked as issued."] }),
      ],
      nextBefore: null,
    });
    render(<Harness document={current({ version: 7 })} />);
    const drawer = await openDrawer();
    const row = drawer.querySelector<HTMLElement>('li[data-version="6"]');
    expect(within(row as HTMLElement).getByText("Issued")).toBeInTheDocument();
    expect(
      within(row as HTMLElement).getByRole("button", { name: "View version 6" })
    ).toBeInTheDocument();
    expect(
      within(row as HTMLElement).getByRole("button", {
        name: "Restore version 6",
      })
    ).toBeInTheDocument();
  });

  it("offers no Restore at all when the decision is issued, but still View", async () => {
    render(<Harness document={current({ state: "issued" })} />);
    const drawer = await openDrawer();
    expect(
      within(drawer).queryByRole("button", { name: /^Restore/ })
    ).not.toBeInTheDocument();
    expect(
      within(drawer).getAllByRole("button", { name: /^View version/ })
    ).toHaveLength(4);
  });

  it("shows a version with no lines without an empty list", async () => {
    h.listVersions.mockResolvedValue({
      versions: [
        item(2, { current: true, summary: [] }),
        item(1, { summary: [] }),
      ],
      nextBefore: null,
    });
    render(<Harness />);
    const drawer = await openDrawer();
    const row = drawer.querySelector<HTMLElement>('li[data-version="1"]');
    expect(
      within(row as HTMLElement).queryByRole("list")
    ).not.toBeInTheDocument();
  });

  it("shows text as text, never as markup", async () => {
    h.listVersions.mockResolvedValue({
      versions: [
        item(2, {
          current: true,
          who: "<b>Ash</b>",
          summary: ["<img src=x onerror=alert(1)>"],
        }),
      ],
      nextBefore: null,
    });
    render(<Harness />);
    const drawer = await openDrawer();
    expect(drawer.querySelector("img")).toBeNull();
    expect(drawer.querySelector("b > b")).toBeNull();
    expect(drawer).toHaveTextContent("<img src=x onerror=alert(1)>");
  });
});

describe("paging", () => {
  it("offers Show earlier versions only when there are more, and reads the next page", async () => {
    h.listVersions
      .mockResolvedValueOnce({
        versions: [item(4, { current: true }), item(3)],
        nextBefore: 3,
      })
      .mockResolvedValueOnce({
        versions: [item(2), item(1)],
        nextBefore: null,
      });
    render(<Harness document={current({ version: 4 })} />);
    const drawer = await openDrawer();
    const more = within(drawer).getByRole("button", {
      name: "Show earlier versions",
    });
    await userEvent.click(more);
    await waitFor(() =>
      expect(drawer.querySelectorAll("li[data-version]")).toHaveLength(4)
    );
    expect(h.listVersions).toHaveBeenLastCalledWith(HEARING, { before: 3 });
    expect(
      within(drawer).queryByRole("button", { name: "Show earlier versions" })
    ).not.toBeInTheDocument();
    // Focus goes to the first row that was added, so the new text starts where the keyboard is.
    const first = drawer.querySelector<HTMLElement>('li[data-version="2"]');
    expect(first).toHaveFocus();
  });

  it("has no button when the list is one page", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    expect(
      within(drawer).queryByRole("button", { name: "Show earlier versions" })
    ).not.toBeInTheDocument();
  });

  it("says when earlier versions could not be loaded, keeps the list, and tries again", async () => {
    h.listVersions
      .mockResolvedValueOnce({
        versions: [item(3, { current: true })],
        nextBefore: 3,
      })
      .mockRejectedValueOnce(refusal(500, "unknown"))
      .mockResolvedValueOnce({ versions: [item(2)], nextBefore: null });
    render(<Harness document={current({ version: 3 })} />);
    const drawer = await openDrawer();
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Show earlier versions" })
    );
    expect(await within(drawer).findByRole("alert")).toHaveTextContent(
      EARLIER_FAILED_TEXT
    );
    expect(drawer.querySelector('li[data-version="3"]')).not.toBeNull();
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Try again" })
    );
    await waitFor(() =>
      expect(drawer.querySelector('li[data-version="2"]')).not.toBeNull()
    );
  });

  it("does not ask twice for the same page", async () => {
    let resolve!: (page: unknown) => void;
    h.listVersions
      .mockResolvedValueOnce({
        versions: [item(3, { current: true })],
        nextBefore: 3,
      })
      .mockReturnValueOnce(new Promise((r) => (resolve = r)));
    render(<Harness document={current({ version: 3 })} />);
    const drawer = await openDrawer();
    const more = within(drawer).getByRole("button", {
      name: "Show earlier versions",
    });
    await userEvent.click(more);
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Loading earlier versions…" })
    );
    expect(h.listVersions).toHaveBeenCalledTimes(2);
    await act(async () => resolve({ versions: [item(2)], nextBefore: null }));
  });
});

describe("when the list cannot be read", () => {
  it("says so with Try again, and reads again on it", async () => {
    h.listVersions
      .mockRejectedValueOnce(refusal(500, "unknown"))
      .mockResolvedValueOnce({ versions: five(), nextBefore: null });
    render(<Harness />);
    const drawer = await openDrawer();
    expect(await within(drawer).findByRole("alert")).toHaveTextContent(
      LIST_FAILED_TEXT
    );
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Try again" })
    );
    await waitFor(() =>
      expect(drawer.querySelectorAll("li[data-version]")).toHaveLength(5)
    );
  });

  it("says there are no versions yet when nothing is stored, not an error", async () => {
    h.listVersions.mockRejectedValue(refusal(404, "no_decision"));
    render(<Harness />);
    const drawer = await openDrawer();
    expect(
      await within(drawer).findByText(NO_VERSIONS_TEXT)
    ).toBeInTheDocument();
    expect(within(drawer).queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("View", () => {
  it("closes the drawer, asks the page to show that version, and focus is on Versions", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    await userEvent.click(
      within(drawer).getByRole("button", { name: "View version 3" })
    );
    expect(spies.onView).toHaveBeenCalledWith(3);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus();
    expect(h.restoreVersion).not.toHaveBeenCalled();
  });
});

describe("Restore", () => {
  async function askRestore(version = 3) {
    const drawer = await openDrawer();
    await userEvent.click(
      within(drawer).getByRole("button", { name: `Restore version ${version}` })
    );
    return screen.findByRole("dialog", { name: `Restore version ${version}?` });
  }

  it("opens the dialog over the drawer", async () => {
    render(<Harness />);
    const dialog = await askRestore();
    expect(descriptionOf(dialog)).toBe(
      "This makes a new version with version 3’s text and answers. The current version is kept in the list."
    );
    expect(h.restoreVersion).not.toHaveBeenCalled();
  });

  it("goes back to the list on Back to versions, with focus on the button that was pressed", async () => {
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Back to versions" })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Restore version 3?" })
      ).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole("dialog", { name: /^Versions/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Restore version 3" })
    ).toHaveFocus();
    expect(h.restoreVersion).not.toHaveBeenCalled();
  });

  it("closes only the dialog on Escape", async () => {
    render(<Harness />);
    await askRestore();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Restore version 3?" })
      ).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole("dialog", { name: /^Versions/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Restore version 3" })
    ).toHaveFocus();
  });

  it("sends the current version as the token and, on success, closes everything and focuses Versions", async () => {
    h.restoreVersion.mockResolvedValue({
      document: restoredDocument(6),
      restoredAnswers: {},
    });
    // The number in the toast is the new version's, from the list: never the document's save counter.
    h.listVersions
      .mockResolvedValueOnce({ versions: five(), nextBefore: null })
      .mockResolvedValueOnce({
        versions: [item(4, { current: true }), ...five().slice(1)],
        nextBefore: null,
      });
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(spies.onRestored).toHaveBeenCalled());
    expect(h.restoreVersion).toHaveBeenCalledWith(HEARING, 3, 5);
    expect(spies.onRestored).toHaveBeenCalledWith(restoredDocument(6), {});
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Versions" })).toHaveFocus();
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Restored version 3. Saved as version 4."
      )
    );
  });

  it("saves Details' answers first, and restores nothing when they can't be saved (DIAAT-543 AC 5.1.3)", async () => {
    const flush = vi.fn().mockResolvedValue(false);
    const context = {
      answers: { template: null, values: {}, setAnswer: vi.fn(), flush },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <Harness />
      </DictationContextProvider>
    );
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(flush).toHaveBeenCalled());
    expect(h.restoreVersion).not.toHaveBeenCalled();
    expect(
      await screen.findByText(
        /haven't been saved yet, so version 3 wasn't restored/
      )
    ).toBeInTheDocument();
  });

  it("holds Details' saves from the request until the page has the restored answers", async () => {
    const steps: string[] = [];
    h.restoreVersion.mockImplementation(async () => {
      steps.push("restore");
      return { document: restoredDocument(6), restoredAnswers: {} };
    });
    const holdSaves = vi.fn(async (operation: () => Promise<unknown>) => {
      steps.push("hold");
      const out = await operation();
      steps.push("release");
      return out;
    });
    spies.onRestored.mockImplementation(() => steps.push("shown"));
    const context = {
      answers: {
        template: null,
        values: {},
        setAnswer: vi.fn(),
        flush: vi.fn().mockResolvedValue(true),
        holdSaves,
      },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <Harness />
      </DictationContextProvider>
    );
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(steps).toContain("release"));
    expect(steps).toEqual(["hold", "restore", "shown", "release"]);
  });

  it("keeps Details' saves held until the page has taken the restored answers", async () => {
    const steps: string[] = [];
    h.restoreVersion.mockResolvedValue({
      document: restoredDocument(6),
      restoredAnswers: { Party1: "A Smith" },
    });
    const holdSaves = vi.fn(async (operation: () => Promise<unknown>) => {
      const out = await operation();
      steps.push("release");
      return out;
    });
    // Taking the answers into Details is a render: the page says when it has.
    spies.onRestored.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      steps.push("answers taken");
    });
    const context = {
      answers: {
        template: null,
        values: {},
        setAnswer: vi.fn(),
        flush: vi.fn().mockResolvedValue(true),
        holdSaves,
      },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <Harness />
      </DictationContextProvider>
    );
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(steps).toContain("release"));
    expect(steps).toEqual(["answers taken", "release"]);
  });

  it("hands the Details answers the restore put back to the page (DIAAT-543 AC 5.1.3)", async () => {
    h.restoreVersion.mockResolvedValue({
      document: restoredDocument(6),
      restoredAnswers: { Party1: "A Smith", Party2: null },
    });
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() =>
      expect(spies.onRestored).toHaveBeenCalledWith(restoredDocument(6), {
        Party1: "A Smith",
        Party2: null,
      })
    );
  });

  it("adds how many boxes were not restored to the toast, from the new version's lines", async () => {
    h.restoreVersion.mockResolvedValue({
      document: restoredDocument(6),
      restoredAnswers: {},
    });
    h.listVersions
      .mockResolvedValueOnce({ versions: five(), nextBefore: null })
      .mockResolvedValueOnce({
        versions: [
          item(6, {
            current: true,
            summary: [
              "Restored version 3",
              "Not restored: “Background” is not in this template",
              "Not restored: “Reasons” cannot be edited in this template",
            ],
          }),
        ],
        nextBefore: null,
      });
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Restored version 3. Saved as version 6. 2 boxes weren't restored. Version 6 names them."
      )
    );
    expect(h.listVersions).toHaveBeenLastCalledWith(HEARING, { limit: 5 });
  });

  it("still toasts when the list cannot be read for the count", async () => {
    h.restoreVersion.mockResolvedValue({
      document: restoredDocument(6),
      restoredAnswers: {},
    });
    h.listVersions
      .mockResolvedValueOnce({ versions: five(), nextBefore: null })
      .mockRejectedValueOnce(refusal(500, "unknown"));
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    // Without the list there is no version number to give: the toast leaves it out.
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Restored version 3.")
    );
  });

  it("words the toast for one box, and for none", () => {
    expect(restoredToast(2, 7, 0)).toBe(
      "Restored version 2. Saved as version 7."
    );
    expect(restoredToast(2, 7, 1)).toBe(
      "Restored version 2. Saved as version 7. 1 box wasn't restored. Version 7 names it."
    );
    expect(restoredToast(2, null, 0)).toBe("Restored version 2.");
    expect(
      notRestoredCount([
        "Restored version 2",
        "Not restored: “A” is not in this template",
        "x",
      ])
    ).toBe(1);
    expect(notRestoredCount([])).toBe(0);
  });

  it("does not send a second request while one is running", async () => {
    let resolve!: (doc: unknown) => void;
    h.restoreVersion.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<Harness />);
    await askRestore();
    const button = screen.getByRole("button", { name: "Restore version 3" });
    await userEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Restoring version 3…"
    );
    await userEvent.click(button);
    await userEvent.keyboard("{Escape}");
    expect(h.restoreVersion).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("dialog", { name: "Restore version 3?" })
    ).toBeInTheDocument();
    await act(async () => resolve(restoredDocument(6)));
    await waitFor(() => expect(spies.onRestored).toHaveBeenCalledTimes(1));
  });

  it("keeps the dialog on a failure, says nothing was changed, and Try again works", async () => {
    h.restoreVersion
      .mockRejectedValueOnce(
        new DecisionError({ status: 0, code: "network", message: "x" })
      )
      .mockResolvedValueOnce(restoredDocument(6));
    render(<Harness />);
    const dialog = await askRestore();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Restore version 3" })
    );
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't be restored/);
    expect(alert).toHaveTextContent(/Nothing was changed/);
    expect(spies.onRestored).not.toHaveBeenCalled();
    expect(h.toast.success).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Try again" })
    );
    await waitFor(() => expect(spies.onRestored).toHaveBeenCalledTimes(1));
    expect(h.restoreVersion).toHaveBeenCalledTimes(2);
  });

  it("on a 409 changed meanwhile: takes the decision it carries, says so, and reads the list again", async () => {
    const now = restoredDocument(8);
    h.restoreVersion.mockRejectedValue(refusal(409, "decision_changed", now));
    h.listVersions
      .mockResolvedValueOnce({ versions: five(), nextBefore: null })
      .mockResolvedValueOnce({
        versions: [
          item(8, { current: true }),
          ...five()
            .slice(1)
            .map((v) => item(v.number)),
        ],
        nextBefore: null,
      });
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(spies.onChanged).toHaveBeenCalledWith(now));
    const drawer = screen.getByRole("dialog", { name: /^Versions/ });
    await waitFor(() =>
      expect(within(drawer).getByRole("alert")).toHaveTextContent(
        /This decision changed while you were looking/
      )
    );
    await waitFor(() =>
      expect(drawer.querySelector('li[data-version="8"]')).not.toBeNull()
    );
    expect(h.listVersions).toHaveBeenCalledTimes(2);
    expect(spies.onRestored).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("dialog", { name: "Restore version 3?" })
    ).not.toBeInTheDocument();
    expect(h.toast.success).not.toHaveBeenCalled();
  });

  it("on a 409 issued meanwhile: says so, and the list has no Restore after it is read again", async () => {
    const issued = { ...current({ state: "issued", version: 6 }) };
    h.restoreVersion.mockRejectedValue(refusal(409, "decision_issued", issued));
    const { rerender } = render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(spies.onChanged).toHaveBeenCalledWith(issued));
    const drawer = screen.getByRole("dialog", { name: /^Versions/ });
    expect(await within(drawer).findByRole("alert")).toHaveTextContent(
      /has been issued, so nothing can be restored/
    );
    // The page took the issued decision: the drawer's rows follow it.
    rerender(<Harness document={issued} />);
    await waitFor(() =>
      expect(
        within(drawer).queryByRole("button", { name: /^Restore/ })
      ).not.toBeInTheDocument()
    );
  });

  it("on a 409 with no decision attached, still says so and reads the list again", async () => {
    h.restoreVersion.mockRejectedValue(refusal(409, "decision_changed"));
    render(<Harness />);
    await askRestore();
    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 3" })
    );
    await waitFor(() => expect(h.listVersions).toHaveBeenCalledTimes(2));
    expect(spies.onChanged).not.toHaveBeenCalled();
  });
});

describe("Create version (agreed 2026-12-31: saving never makes a version)", () => {
  it("keeps the decision as a version, takes the answer as the current decision, and says which", async () => {
    const made = current({ version: 7 });
    h.createVersion.mockResolvedValue({
      document: made,
      number: 4,
      created: true,
    });
    render(<Harness />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Created version 4.")
    );
    expect(h.createVersion).toHaveBeenCalledWith(HEARING);
    expect(spies.onChanged).toHaveBeenCalledWith(made);
  });

  it("reads the list again in a drawer opened while the version was being created", async () => {
    let answer: (value: unknown) => void = () => undefined;
    h.createVersion.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    render(<Harness />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    const drawer = await openDrawer();
    await waitFor(() =>
      expect(drawer.querySelector('[data-version="5"]')).toHaveTextContent(
        "Version 5 (current)"
      )
    );
    h.listVersions.mockResolvedValue({
      versions: [item(6, { current: true }), ...five()],
      nextBefore: null,
    });
    await act(async () =>
      answer({ document: current({ version: 6 }), number: 6, created: true })
    );
    await waitFor(() =>
      expect(drawer.querySelector('[data-version="6"]')).toHaveTextContent(
        "Version 6 (current)"
      )
    );
  });

  it("restores nothing while a version is being created", async () => {
    let answer: (value: unknown) => void = () => undefined;
    h.createVersion.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    render(<Harness />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    const drawer = await openDrawer();
    await userEvent.click(
      await within(drawer).findByRole("button", { name: "Restore version 3" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Restore version 3?",
    });
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Restore version 3" })
    );
    expect(h.restoreVersion).not.toHaveBeenCalled();
    await act(async () =>
      answer({ document: current({ version: 6 }), number: 6, created: true })
    );
  });

  it("holds the decision's saves until the page has the answer", async () => {
    const steps: string[] = [];
    h.createVersion.mockImplementation(async () => {
      steps.push("create");
      return { document: current({ version: 6 }), number: 6, created: true };
    });
    const hold = vi.fn(async (operation: () => Promise<unknown>) => {
      steps.push("hold");
      const result = await operation();
      steps.push("release");
      return result;
    });
    const autosave = {
      flush: vi.fn().mockResolvedValue(true),
      hold,
    } as unknown as Parameters<typeof AutosaveProvider>[0]["value"];
    render(
      <AutosaveProvider value={autosave}>
        <Harness />
      </AutosaveProvider>
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Created version 6.")
    );
    expect(steps).toEqual(["hold", "create", "release"]);
    expect(await hold.mock.results[0].value).toEqual(current({ version: 6 }));
    expect(spies.onChanged).toHaveBeenCalledWith(current({ version: 6 }));
  });

  it("gives the page the new version even when the button has gone meanwhile (the judge left the tab)", async () => {
    let answer: (value: unknown) => void = () => undefined;
    h.createVersion.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    const { unmount } = render(<Harness />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    unmount();
    const made = current({ version: 6 });
    await act(async () => answer({ document: made, number: 6, created: true }));
    expect(spies.onChanged).toHaveBeenCalledWith(made);
  });

  it("holds the workspace's decision saves, so a Decision tab opened again meanwhile waits too", async () => {
    const steps: string[] = [];
    h.createVersion.mockImplementation(async () => {
      steps.push("create");
      return { document: current({ version: 6 }), number: 6, created: true };
    });
    const tabHold = vi.fn(async (operation: () => Promise<unknown>) =>
      operation()
    );
    h.decisionState = {
      holdSaves: vi.fn(async (operation) => {
        steps.push("workspace hold");
        const out = await operation();
        steps.push("release");
        return out;
      }) as unknown as <T>(operation: () => Promise<T>) => Promise<T>,
    };
    const autosave = {
      flush: vi.fn().mockResolvedValue(true),
      hold: tabHold,
    } as unknown as Parameters<typeof AutosaveProvider>[0]["value"];
    render(
      <AutosaveProvider value={autosave}>
        <Harness />
      </AutosaveProvider>
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    await waitFor(() => expect(steps).toContain("release"));
    expect(steps).toEqual(["workspace hold", "create", "release"]);
    expect(tabHold).not.toHaveBeenCalled();
  });

  it("says nothing has changed when there was nothing to keep", async () => {
    h.createVersion.mockResolvedValue({
      document: current(),
      number: 4,
      created: false,
    });
    render(<Harness />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith(
        "Nothing has changed since version 4."
      )
    );
  });

  it("saves Details' answers first, and creates nothing when they can't be saved", async () => {
    const flush = vi.fn().mockResolvedValue(false);
    const context = {
      answers: { template: null, values: {}, setAnswer: vi.fn(), flush },
    } as unknown as DictationContextValue;
    render(
      <DictationContextProvider value={context}>
        <Harness />
      </DictationContextProvider>
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(CREATE_VERSION_UNSAVED)
    );
    expect(h.createVersion).not.toHaveBeenCalled();
  });

  it("says so when the version could not be created", async () => {
    h.createVersion.mockRejectedValue(refusal(500, "unknown"));
    render(<Harness />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create version" })
    );
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(CREATE_VERSION_FAILED)
    );
    expect(spies.onChanged).not.toHaveBeenCalled();
  });

  it("is not offered once the decision is issued: the issued version is kept already", () => {
    render(<Harness document={current({ state: "issued" })} />);
    expect(
      screen.queryByRole("button", { name: "Create version" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Versions" })
    ).toBeInTheDocument();
  });

  it("words the toast", () => {
    expect(createdToast(3, true)).toBe("Created version 3.");
    expect(createdToast(3, false)).toBe("Nothing has changed since version 3.");
  });
});

describe("accessibility", () => {
  it("has no axe violations with the drawer open", async () => {
    render(<Harness />);
    await openDrawer();
    const violations = await scanWithAxe(document.body);
    expect(violations, describeViolations(violations)).toEqual([]);
  });

  it("has no axe violations with the restore dialog open", async () => {
    render(<Harness />);
    const drawer = await openDrawer();
    await userEvent.click(
      within(drawer).getByRole("button", { name: "Restore version 4" })
    );
    await screen.findByRole("dialog", { name: "Restore version 4?" });
    const violations = await scanWithAxe(document.body);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});
