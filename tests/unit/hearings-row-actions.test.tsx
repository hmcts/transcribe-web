import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";

// DIAAT-548b: the row menu of the Hearings list, and the Rename dialog.

// ─── mocks ────────────────────────────────────────────────────────────────────

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ track }));

const addTagStrict = vi.hoisted(() => vi.fn());
const removeTag = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database", () => ({
  addTagToTranscriptionStrict: addTagStrict,
  removeTagFromTranscription: removeTag,
}));

const getDecision = vi.hoisted(() => vi.fn());
const setDecisionStatus = vi.hoisted(() => vi.fn());
vi.mock("@/lib/decision/api", () => ({ getDecision, setDecisionStatus }));

const downloadTranscriptDocument = vi.hoisted(() => vi.fn());
const saveBlob = vi.hoisted(() => vi.fn());
vi.mock("@/lib/download", () => ({ downloadTranscriptDocument, saveBlob }));

// DIAAT-561: the recording row's "Export transcript" follows the runtime flag and the permission.
const gate = vi.hoisted(() => ({
  exportOn: false,
  permissions: new Set<string>(["recording.own"]),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useTranscriptExport: () => gate.exportOn,
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => gate.permissions.has(p) }),
}));

const exportTranscript = vi.hoisted(() => vi.fn());
vi.mock("@/lib/recording/transcript-export-api", () => ({
  exportTranscript,
  TranscriptExportError: class TranscriptExportError extends Error {},
}));

const renameTranscription = vi.hoisted(() => vi.fn());
const refreshMetadata = vi.hoisted(() => vi.fn());
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ renameTranscription, refreshMetadata }),
}));

import { HearingRowActions } from "@/components/hearings/row-actions";
import type { MeetingRow } from "@/components/meetings-table/types";
import { DecisionError } from "@/lib/decision/errors";
import type { HearingListItem } from "@/lib/hearings/types";
import { TOAST_DURATION_MS, toastStore } from "@/lib/toast";
import { expectAlsoOnPage } from "./toast-content-on-page";

// ─── fixtures ─────────────────────────────────────────────────────────────────

function dictation(
  over: Partial<HearingListItem> = {},
  meeting: Partial<MeetingRow> = {}
): HearingListItem {
  return {
    key: "dictation:d1",
    source: "dictation",
    id: "d1",
    reference: "HU/00001/2026",
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: null,
    recording: { state: "none" },
    notes: { words: null, present: true },
    decision: { state: "none", hasDocument: true },
    status: "draft",
    meeting: {
      id: "d1",
      title: "HU/00001/2026",
      isDone: false,
      documentBlobPath: "docs/d1.docx",
      source: { id: "d1", title: "HU/00001/2026" },
      ...meeting,
    } as MeetingRow,
    open: { kind: "sheet" },
    can: { rename: true, download: true, markIssued: true, delete: true },
    ...over,
  };
}

function recording(): HearingListItem {
  return {
    key: "recording:r1",
    source: "recording",
    id: "r1",
    reference: "PA/00002/2026",
    hearingTypes: [],
    date: "2026-12-02",
    dateLabel: "2 Dec 2026",
    updatedAt: null,
    recording: { state: "ready" },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "href", href: "/recording/jobs/r1" },
    can: { rename: false, download: false, markIssued: false, delete: true },
  };
}

const onOpenSheet = vi.fn();
const onDelete = vi.fn();
const onAnnounce = vi.fn();

// The Hearings page keeps the text of the menu's toasts in a live region of its own (D24);
// this stands in for it so a test can look for the words on the page.
function Page({ item }: { item: HearingListItem }) {
  const [said, setSaid] = useState("");
  return (
    <>
      <p role="status" data-testid="row-action-status">
        {said}
      </p>
      <HearingRowActions
        item={item}
        onOpenSheet={onOpenSheet}
        onDelete={onDelete}
        onAnnounce={(message) => {
          onAnnounce(message);
          setSaid(message);
        }}
      />
    </>
  );
}

function renderMenu(item: HearingListItem) {
  return render(<Page item={item} />);
}

const toasts = () => toastStore.getSnapshot();

async function openMenu(item: HearingListItem, alreadyRendered = false) {
  if (!alreadyRendered) renderMenu(item);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", {
    name: `Actions for ${item.reference}`,
  });
  await user.click(trigger);
  return { user, trigger, menu: await screen.findByRole("menu") };
}

const itemNames = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole("menuitem")
    .map((el) => el.textContent?.trim());

beforeEach(() => {
  toastStore.reset();
  gate.exportOn = false;
  gate.permissions = new Set(["recording.own"]);
  refreshMetadata.mockResolvedValue(undefined);
  renameTranscription.mockResolvedValue(undefined);
  downloadTranscriptDocument.mockResolvedValue(undefined);
  addTagStrict.mockResolvedValue({ id: "tag" });
  removeTag.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.resetAllMocks();
});

// ─── the menu ─────────────────────────────────────────────────────────────────

describe("the row menu", () => {
  it("names its button after the row", () => {
    const { container } = renderMenu(dictation());
    expect(
      screen.getByRole("button", { name: "Actions for HU/00001/2026" })
    ).toBeTruthy();
    expectAccessibleNames(container);
  });

  it("offers a dictation Open, Rename, Download, Mark as issued and Delete, in that order", async () => {
    const { menu } = await openMenu(dictation());
    expect(itemNames(menu)).toEqual([
      "Open",
      "Rename…",
      "Download document",
      "Mark as issued",
      "Delete…",
    ]);
    // Delete is last, after a separator (AC-X13).
    expect(within(menu).getByRole("separator")).toBeTruthy();
  });

  it("offers Mark as not issued on an issued dictation", async () => {
    const { menu } = await openMenu(dictation({}, { isDone: true }));
    expect(itemNames(menu)).toContain("Mark as not issued");
    expect(itemNames(menu)).not.toContain("Mark as issued");
  });

  it("leaves out Download when the dictation has no document", async () => {
    const { menu } = await openMenu(
      dictation(
        {
          can: {
            rename: true,
            download: false,
            markIssued: true,
            delete: true,
          },
        },
        { documentBlobPath: null }
      )
    );
    expect(itemNames(menu)).not.toContain("Download document");
  });

  it("gives a recording Open and Delete only", async () => {
    const { menu } = await openMenu(recording());
    expect(itemNames(menu)).toEqual(["Open", "Delete…"]);
  });

  it("offers Export transcript on a recording row, after Open and before Delete, when the flag is on", async () => {
    gate.exportOn = true;
    const { menu } = await openMenu(recording());
    expect(itemNames(menu)).toEqual(["Open", "Export transcript", "Delete…"]);
  });

  it("exports the row's hearing, every day, when Export transcript is chosen", async () => {
    gate.exportOn = true;
    exportTranscript.mockResolvedValue({
      blob: new Blob(["x"]),
      fileName: "r1.docx",
    });
    const { user, menu } = await openMenu(recording());
    await user.click(
      within(menu).getByRole("menuitem", { name: "Export transcript" })
    );
    await waitFor(() => expect(exportTranscript).toHaveBeenCalledTimes(1));
    expect(exportTranscript.mock.calls[0][0]).toBe("r1");
    // The file is handed to the browser (not lost to the error toast, which a missing saveBlob would cause).
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(saveBlob.mock.calls[0][1]).toBe("r1.docx");
  });

  it("hides Export transcript on a recording row while transcript_export is off", async () => {
    gate.exportOn = false;
    const { menu } = await openMenu(recording());
    expect(
      within(menu).queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
    expect(itemNames(menu)).toEqual(["Open", "Delete…"]);
  });

  it("hides Export transcript without recording.own, even with the flag on", async () => {
    gate.exportOn = true;
    gate.permissions = new Set();
    const { menu } = await openMenu(recording());
    expect(
      within(menu).queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
  });

  it("never offers Export transcript on a dictation row", async () => {
    gate.exportOn = true;
    const { menu } = await openMenu(dictation());
    expect(
      within(menu).queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
  });

  it("never says Done", async () => {
    const { menu } = await openMenu(dictation());
    expect(menu.textContent).not.toMatch(/done/i);
  });

  it("closes on Escape and returns focus to its button", async () => {
    const item = dictation();
    const { user, trigger } = await openMenu(item);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("opens with Enter and moves with the arrow keys, wrapping", async () => {
    const user = userEvent.setup();
    renderMenu(recording());
    const trigger = screen.getByRole("button", {
      name: "Actions for PA/00002/2026",
    });
    trigger.focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    const [open, del] = within(menu).getAllByRole("menuitem");
    await waitFor(() => expect(document.activeElement).toBe(open));
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(del);
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(open);
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(del);
  });
});

// ─── Open, Delete, Download ───────────────────────────────────────────────────

describe("Open, Delete and Download", () => {
  it("opens a dictation as the preview sheet", async () => {
    const item = dictation();
    const { user, menu } = await openMenu(item);
    await user.click(within(menu).getByRole("menuitem", { name: "Open" }));
    expect(onOpenSheet).toHaveBeenCalledWith(item);
    expect(push).not.toHaveBeenCalled();
  });

  it("opens a recording at its address", async () => {
    const { user, menu } = await openMenu(recording());
    await user.click(within(menu).getByRole("menuitem", { name: "Open" }));
    expect(push).toHaveBeenCalledWith("/recording/jobs/r1");
    expect(onOpenSheet).not.toHaveBeenCalled();
  });

  it("reports Delete… without deleting", async () => {
    const item = recording();
    const { user, menu } = await openMenu(item);
    await user.click(within(menu).getByRole("menuitem", { name: "Delete…" }));
    expect(onDelete).toHaveBeenCalledWith(item);
  });

  it("downloads the document by the row's id", async () => {
    const { user, menu } = await openMenu(dictation());
    await user.click(
      within(menu).getByRole("menuitem", { name: "Download document" })
    );
    expect(downloadTranscriptDocument).toHaveBeenCalledWith("d1");
    expect(toasts()).toHaveLength(0);
  });

  it("says so, and keeps the message up, when the download fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    downloadTranscriptDocument.mockRejectedValueOnce(new Error("500"));
    const { user, menu } = await openMenu(dictation());
    await user.click(
      within(menu).getByRole("menuitem", { name: "Download document" })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({
      kind: "error",
      message: "Failed to download document",
      duration: Number.POSITIVE_INFINITY,
    });
    expectAlsoOnPage(screen, "Failed to download document");
    expect(onAnnounce).toHaveBeenCalledWith("Failed to download document");
  });
});

// ─── Mark as issued ───────────────────────────────────────────────────────────

describe("Mark as issued / not issued", () => {
  it("adds the Done tag strictly, tracks, refreshes, and says so", async () => {
    const { user, menu } = await openMenu(dictation());
    await user.click(
      within(menu).getByRole("menuitem", { name: "Mark as issued" })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({
      kind: "success",
      message: "HU/00001/2026 marked as issued",
      duration: TOAST_DURATION_MS,
    });
    expect(TOAST_DURATION_MS).toBe(7000);
    expectAlsoOnPage(screen, "HU/00001/2026 marked as issued");
    expect(addTagStrict).toHaveBeenCalledWith("d1", "Done");
    expect(track).toHaveBeenCalledWith("marked_transcript_done", {
      transcriptId: "d1",
    });
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
    expect(onAnnounce).toHaveBeenCalledWith("HU/00001/2026 marked as issued");
  });

  it("removes the Done tag from an issued dictation", async () => {
    const { user, menu } = await openMenu(dictation({}, { isDone: true }));
    await user.click(
      within(menu).getByRole("menuitem", { name: "Mark as not issued" })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({
      kind: "success",
      message: "HU/00001/2026 marked as not issued",
      duration: TOAST_DURATION_MS,
    });
    expect(removeTag).toHaveBeenCalledWith("d1", "Done");
    expect(track).toHaveBeenCalledWith("unmarked_transcript_done", {
      transcriptId: "d1",
    });
  });

  it("asks for no confirmation and no readiness check (D28)", async () => {
    const { user, menu } = await openMenu(dictation());
    await user.click(
      within(menu).getByRole("menuitem", { name: "Mark as issued" })
    );
    await waitFor(() => expect(addTagStrict).toHaveBeenCalled());
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reports a failed call with a message that stays, and still refreshes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    addTagStrict.mockRejectedValueOnce(new Error("refused"));
    const { user, menu } = await openMenu(dictation());
    await user.click(
      within(menu).getByRole("menuitem", { name: "Mark as issued" })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({
      kind: "error",
      message: "Couldn't update HU/00001/2026. Try again.",
      duration: Number.POSITIVE_INFINITY,
    });
    expectAlsoOnPage(screen, "Couldn't update HU/00001/2026. Try again.");
    expect(toasts().some((t) => t.kind === "success")).toBe(false);
    expect(track).not.toHaveBeenCalled();
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
    expect(onAnnounce).toHaveBeenCalledWith(
      "Couldn't update HU/00001/2026. Try again."
    );
  });

  describe("a stored decision (summary source 'decision')", () => {
    const stored = (state: "draft" | "issued") =>
      dictation({
        decision: { state, hasDocument: true, source: "decision" },
      });

    it("issues it through the decision status endpoint, not the Done tag", async () => {
      getDecision.mockResolvedValue({ state: "ready", version: 4 });
      setDecisionStatus.mockResolvedValue({ state: "issued", version: 5 });
      const { user, menu } = await openMenu(stored("draft"));
      await user.click(
        within(menu).getByRole("menuitem", { name: "Mark as issued" })
      );
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(getDecision).toHaveBeenCalledWith("d1");
      expect(setDecisionStatus).toHaveBeenCalledWith("d1", "issued", 4);
      expect(addTagStrict).not.toHaveBeenCalled();
      expect(toasts()[0]).toMatchObject({
        kind: "success",
        message: "HU/00001/2026 marked as issued",
      });
      expect(refreshMetadata).toHaveBeenCalledTimes(1);
    });

    it("takes an issued decision back to draft through the endpoint", async () => {
      getDecision.mockResolvedValue({ state: "issued", version: 5 });
      setDecisionStatus.mockResolvedValue({ state: "draft", version: 6 });
      const { user, menu } = await openMenu(stored("issued"));
      await user.click(
        within(menu).getByRole("menuitem", { name: "Mark as not issued" })
      );
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(setDecisionStatus).toHaveBeenCalledWith("d1", "draft", 5);
      expect(removeTag).not.toHaveBeenCalled();
    });

    it("says it is not ready when the server refuses (decision_not_ready), and does not claim success", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      getDecision.mockResolvedValue({ state: "draft", version: 4 });
      setDecisionStatus.mockRejectedValue(
        new DecisionError({
          status: 409,
          code: "decision_not_ready",
          message: "Not ready",
        })
      );
      const { user, menu } = await openMenu(stored("draft"));
      await user.click(
        within(menu).getByRole("menuitem", { name: "Mark as issued" })
      );
      await waitFor(() => expect(toasts()).toHaveLength(1));
      expect(toasts()[0]).toMatchObject({
        kind: "error",
        message:
          "HU/00001/2026 isn't ready to issue. Open it to finish the decision.",
        duration: Number.POSITIVE_INFINITY,
      });
      expect(toasts().some((t) => t.kind === "success")).toBe(false);
      expect(track).not.toHaveBeenCalled();
      expect(refreshMetadata).toHaveBeenCalledTimes(1);
    });
  });

  it("reports a failed removal the same way", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    removeTag.mockRejectedValueOnce(new Error("refused"));
    const { user, menu } = await openMenu(dictation({}, { isDone: true }));
    await user.click(
      within(menu).getByRole("menuitem", { name: "Mark as not issued" })
    );
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]?.kind).toBe("error");
    expect(refreshMetadata).toHaveBeenCalledTimes(1);
  });
});

// ─── Rename ───────────────────────────────────────────────────────────────────

describe("Rename", () => {
  async function openRename(item = dictation()) {
    const { user, trigger, menu } = await openMenu(item);
    await user.click(within(menu).getByRole("menuitem", { name: "Rename…" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Rename HU/00001/2026",
    });
    return { user, trigger, dialog };
  }

  it("opens a dialog with the title, the description and the name", async () => {
    const { dialog } = await openRename();
    expect(
      within(dialog).getByText(
        "This is the name you see in your list. It isn't printed in the decision."
      )
    ).toBeTruthy();
    const input = within(dialog).getByLabelText("Name") as HTMLInputElement;
    expect(input.value).toBe("HU/00001/2026");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeTruthy();
    expectNoDuplicateIds(dialog);
  });

  it("saves on Enter, tracks, says Renamed and closes", async () => {
    const { user, dialog } = await openRename();
    const input = within(dialog).getByLabelText("Name");
    await user.clear(input);
    await user.type(input, "  Smith v SSHD {Enter}");
    await waitFor(() =>
      expect(renameTranscription).toHaveBeenCalledWith("d1", "Smith v SSHD")
    );
    expect(track).toHaveBeenCalledWith("renamed_transcript", {
      transcriptId: "d1",
    });
    expect(toasts()[0]).toMatchObject({
      kind: "success",
      message: "Renamed",
      duration: TOAST_DURATION_MS,
    });
    expect(onAnnounce).toHaveBeenCalledWith("Renamed");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("refuses an empty name inline, without a toast or a call", async () => {
    const { user, dialog } = await openRename();
    const input = within(dialog).getByLabelText("Name");
    await user.clear(input);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    // The kit Field: the message (with its hidden "Error: " lead-in) is under the
    // label and is the input's description; focus goes back to the input so it
    // is read.
    const message = dialog.querySelector('[data-slot="field-error"]');
    expect(message?.textContent).toBe("Error: Enter a name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(message?.id);
    expect(document.activeElement).toBe(input);
    expect(renameTranscription).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
    expect(screen.getByRole("dialog")).toBeTruthy();
    // Typing clears the error.
    await user.type(input, "x");
    expect(dialog.querySelector('[data-slot="field-error"]')).toBeNull();
  });

  it("stays open and keeps its message when the save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    renameTranscription.mockRejectedValueOnce(new Error("500"));
    const { user, dialog } = await openRename();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]).toMatchObject({
      kind: "error",
      message: "Couldn't rename HU/00001/2026. Try again.",
      duration: Number.POSITIVE_INFINITY,
    });
    expect(screen.getByRole("dialog")).toBeTruthy();
    await waitFor(() =>
      expect(
        (
          within(dialog).getByRole("button", {
            name: "Save",
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
  });

  it("returns focus to the row's button on Cancel and on Escape", async () => {
    const first = await openRename();
    await first.user.click(
      within(first.dialog).getByRole("button", { name: "Cancel" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(first.trigger);

    const { user, trigger } = await openMenu(dictation(), true);
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("is not offered on a recording row (D41)", async () => {
    const { menu } = await openMenu(recording());
    expect(
      within(menu).queryByRole("menuitem", { name: /rename/i })
    ).toBeNull();
  });
});
