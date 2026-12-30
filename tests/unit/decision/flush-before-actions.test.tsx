import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-547 gate (B8), S-5.4, D10, AC 6.1.2, AC-X15: Mark as ready, Mark as issued, Make a new version,
// Restore and Download Word save the words still waiting for their 2 s first. Real provider, real
// Decision tab, real buttons: the judge types, then presses the button inside the debounce. The click is
// a bare `click` (no focus change), which is what Safari and Firefox on macOS do to a button: the
// block's blur-save never fires, so only the flush before the action can save the words.

const h = vi.hoisted(() => ({
  calls: [] as string[],
  getDecision: vi.fn(),
  createDecision: vi.fn(),
  saveBlock: vi.fn(),
  setDecisionStatus: vi.fn(),
  fetchDecisionFile: vi.fn(),
  listVersions: vi.fn(),
  restoreVersion: vi.fn(),
  saveBlob: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/lib/decision/api", () => ({
  getDecision: h.getDecision,
  createDecision: h.createDecision,
  saveBlock: h.saveBlock,
  setDecisionStatus: h.setDecisionStatus,
  fetchDecisionFile: h.fetchDecisionFile,
  listVersions: h.listVersions,
  restoreVersion: h.restoreVersion,
  previewDecision: vi.fn(),
}));
vi.mock("@/lib/download", () => ({ saveBlob: h.saveBlob }));
vi.mock("@/components/workspace/workspace-context", () => ({
  useWorkspace: () => ({
    hearingId: "hearing-1",
    record: { template: { id: "t-1" } },
  }),
}));
vi.mock("@/lib/toast", () => ({ toast: h.toast }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/hearing/x/decision",
  useSearchParams: () => new URLSearchParams(""),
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
import { UNSAVED_TEXT } from "@/components/workspace/decision/download-button";
import { DecisionStateProvider } from "@/components/workspace/decision/use-decision-state";
import { DecisionError } from "@/lib/decision/errors";
import type { DecisionDocument } from "@/lib/decision/types";
import { completeDocument } from "../../fixtures/decision-document";
import "../workspace/dom-matchers";

const HEARING = "hearing-1";
const REASONS = "Reasons";

/** The document as the server holds it with the judge's words in `Reasons`. */
function stored(
  texts: string[],
  version: number,
  state: DecisionDocument["state"] = "draft"
): DecisionDocument {
  const doc = structuredClone(completeDocument());
  doc.blocks[REASONS].paragraphs = texts.map((text) => ({ text }));
  doc.blocks[REASONS].edited = true;
  doc.state = state;
  doc.version = version;
  doc.saved_at = "2026-12-15T10:42:00Z";
  return doc;
}
const base = (state: DecisionDocument["state"], version: number) => ({
  ...completeDocument(),
  state,
  version,
  saved_at: "2026-12-15T10:42:00Z",
});

async function tick(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function open(first: DecisionDocument) {
  h.getDecision.mockResolvedValue(first);
  render(
    <DecisionStateProvider enabled hearingId={HEARING} templateId="t-1">
      <DecisionTab subject="hearing" />
    </DecisionStateProvider>
  );
  await tick(0);
}

/** What a judge's typing leaves: the box holds these paragraphs, and an input event says so. */
function type(texts: string[]) {
  const box = screen.getByRole("textbox", {
    name: `${REASONS} (from your notes)`,
  });
  box.replaceChildren(
    ...texts.map((text) => {
      const div = document.createElement("div");
      div.textContent = text;
      return div;
    })
  );
  fireEvent.input(box);
}

/** A bare click: no mousedown, no focus change, so the block does not blur (Safari, Firefox on macOS). */
async function press(name: string | RegExp, within_?: HTMLElement) {
  const scope = within_ ? within(within_) : screen;
  fireEvent.click(scope.getByRole("button", { name }));
  await tick(0);
}

const WORDS = ["The last words the judge typed."];
const networkDown = () =>
  new DecisionError({ status: 0, code: "unknown", message: "offline" });

beforeEach(() => {
  vi.useFakeTimers();
  h.calls.length = 0;
  for (const mock of [
    h.getDecision,
    h.createDecision,
    h.saveBlock,
    h.setDecisionStatus,
    h.fetchDecisionFile,
    h.listVersions,
    h.restoreVersion,
    h.saveBlob,
    h.toast.success,
    h.toast.error,
  ]) {
    mock.mockReset();
  }
  h.saveBlock.mockImplementation(async () => {
    h.calls.push("PUT block");
    return stored(WORDS, 3);
  });
  h.setDecisionStatus.mockImplementation(
    async (_id: string, status: string, version: number) => {
      h.calls.push(`status ${status} @${version}`);
      return base(status === "ready" ? "ready" : "draft", version + 1);
    }
  );
  h.fetchDecisionFile.mockImplementation(async () => {
    h.calls.push("GET file");
    return { blob: new Blob(["x"]), contentDisposition: null };
  });
  h.listVersions.mockResolvedValue({
    versions: [
      {
        number: 3,
        created_at: "2026-12-14T12:05:00Z",
        who: "Judge Ash",
        summary: ["Line"],
        current: true,
        locked: false,
      },
      {
        number: 2,
        created_at: "2026-12-13T12:05:00Z",
        who: "Judge Ash",
        summary: ["Line"],
        current: false,
        locked: false,
      },
    ],
    nextBefore: null,
  });
  h.restoreVersion.mockImplementation(
    async (_id: string, number: number, version: number) => {
      h.calls.push(`restore ${number} @${version}`);
      return base("draft", version + 1);
    }
  );
});
afterEach(() => {
  vi.useRealTimers();
});

describe("Mark as ready to issue", () => {
  it("saves the words first, then marks the version they made (a stale version would be a 409)", async () => {
    await open(base("draft", 2));
    type(WORDS);
    await press("Mark as ready to issue");
    expect(h.calls).toEqual(["PUT block", "status ready @3"]);
  });

  it("stops when the words could not be saved: nothing is marked, focus stays, the notices say so", async () => {
    h.saveBlock.mockRejectedValue(networkDown());
    await open(base("draft", 2));
    type(WORDS);
    const button = screen.getByRole("button", {
      name: "Mark as ready to issue",
    });
    button.focus();
    fireEvent.click(button);
    await tick(0);
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toHaveTextContent(
      /haven't been saved yet, so the decision wasn't marked/
    );
    // The tab's own notice for the failed save is still there, and the judge's words are in the box.
    expect(
      document.querySelector('[data-slot="decision-save-failed"]')
    ).not.toBeNull();
    expect(
      screen.getByRole("textbox", { name: `${REASONS} (from your notes)` })
        .textContent
    ).toContain(WORDS[0]);
  });

  it("stops on a conflict (409 decision_changed) and sends nothing", async () => {
    h.saveBlock.mockRejectedValue(
      new DecisionError({
        status: 409,
        code: "decision_changed",
        message: "changed",
        document: stored(["Someone else's words."], 4),
      })
    );
    await open(base("draft", 2));
    type(WORDS);
    await press("Mark as ready to issue");
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toHaveTextContent(/haven't been saved yet/);
  });
});

describe("Mark as issued", () => {
  it("saves the words first and issues the version they made", async () => {
    // The server keeps a ready decision ready here, so the issue goes ahead.
    h.saveBlock.mockImplementation(async () => {
      h.calls.push("PUT block");
      return stored(WORDS, 4, "ready");
    });
    h.setDecisionStatus.mockImplementation(
      async (_id: string, status: string, version: number) => {
        h.calls.push(`status ${status} @${version}`);
        return base("issued", version + 1);
      }
    );
    await open(base("ready", 3));
    type(WORDS);
    await press("Mark as issued");
    expect(h.calls).toEqual(["PUT block", "status issued @4"]);
  });

  it("does not issue a decision the last words made a draft again, and says so", async () => {
    // DA-13: the server reads an edited ready decision back as a draft.
    await open(base("ready", 3));
    type(WORDS);
    await press("Mark as issued");
    expect(h.calls).toEqual(["PUT block"]);
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-slot="decision-status-text"]')
    ).toHaveTextContent(/No longer ready/);
  });

  it("stops when the words could not be saved: nothing is issued", async () => {
    h.saveBlock.mockRejectedValue(networkDown());
    await open(base("ready", 3));
    type(WORDS);
    await press("Mark as issued");
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-slot="decision-action-failed"]')
    ).toHaveTextContent(/wasn't marked as issued/);
  });
});

describe("Make a new version", () => {
  /** The rail's button asks first; the dialog's own button is the one that acts. */
  async function confirmNewVersion() {
    await press("Make a new version");
    await tick(50);
    const dialog = screen.getByRole("alertdialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Make a new version" })
    );
    await tick(0);
  }

  // Text can only wait unsaved on an issued decision when it was issued somewhere else while the
  // judge was typing: the page reads it again when it comes back to the foreground.
  async function issuedUnderTheJudge() {
    await open(base("draft", 2));
    type(WORDS);
    h.getDecision.mockResolvedValue(base("issued", 3));
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await tick(0);
  }

  it("stops when the words cannot be saved (the decision is issued): no new version is made", async () => {
    await issuedUnderTheJudge();
    h.saveBlock.mockClear();
    await confirmNewVersion();
    expect(h.setDecisionStatus).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-slot="decision-new-version-failed"]')
    ).toHaveTextContent(/so no new version was made/);
  });

  it("with nothing waiting makes the new version from the version the page holds", async () => {
    await open(base("issued", 5));
    await confirmNewVersion();
    expect(h.calls).toEqual(["status draft @5"]);
  });
});

describe("Download Word", () => {
  it("saves the words first, then asks for the file", async () => {
    await open(base("draft", 2));
    type(WORDS);
    await press("Download Word");
    expect(h.calls).toEqual(["PUT block", "GET file"]);
    expect(h.saveBlob).toHaveBeenCalledTimes(1);
  });

  it("stops when the words could not be saved: no file, a notice, focus stays on the button", async () => {
    h.saveBlock.mockRejectedValue(networkDown());
    await open(base("draft", 2));
    type(WORDS);
    const button = screen.getByRole("button", { name: "Download Word" });
    button.focus();
    fireEvent.click(button);
    await tick(0);
    expect(h.fetchDecisionFile).not.toHaveBeenCalled();
    expect(h.saveBlob).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-slot="decision-download-failed"]')
    ).toHaveTextContent(UNSAVED_TEXT);
    expect(document.activeElement).toBe(button);
  });
});

describe("Restore", () => {
  async function openRestore() {
    await press("Versions");
    await tick(50);
    const drawer = screen.getByRole("dialog", { name: /^Versions/ });
    fireEvent.click(
      drawer.querySelector('[data-restore-version="2"]') as HTMLElement
    );
    await tick(50);
    return screen.getByRole("dialog", { name: "Restore version 2?" });
  }

  it("saves the words first, then restores against the version they made", async () => {
    await open(base("draft", 2));
    // Typed after the drawer is open would be blocked by the modal: the judge types, then opens it
    // with a bare click, and the words are still inside their 2 s.
    type(WORDS);
    const dialog = await openRestore();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restore version 2" })
    );
    await tick(0);
    expect(h.calls).toEqual(["PUT block", "restore 2 @3"]);
  });

  it("stops when the words could not be saved: nothing is restored, the dialog stays with Try again", async () => {
    h.saveBlock.mockRejectedValue(networkDown());
    await open(base("draft", 2));
    type(WORDS);
    const dialog = await openRestore();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Restore version 2" })
    );
    await tick(0);
    expect(h.restoreVersion).not.toHaveBeenCalled();
    expect(
      screen.getByRole("dialog", { name: "Restore version 2?" })
    ).toHaveTextContent(/haven't been saved yet, so version 2 wasn't restored/);
  });
});
