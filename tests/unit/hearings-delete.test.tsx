import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames, expectNoDuplicateIds } from "../a11y/structure";
import { expectAlsoOnPage } from "./toast-content-on-page";

// DIAAT-548b, hearings-7: Delete… (a row's menu or the bulk bar), the confirm
// dialog, and its partial-failure report. The page is real, the sources are a
// fixture, the database and the recordings route are mocked, the toasts are the
// real store (read back with toastStore).

// ─── mocks ────────────────────────────────────────────────────────────────────

vi.mock("@/providers/access", () => ({
  useAccess: () => ({
    can: (p: string) =>
      ["app.access", "dictation.use", "recording.own"].includes(p),
  }),
}));
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { name: "Immigration and Asylum Chamber" },
    hasHearingRecordings: true,
    settings: { caseReferenceName: "Case reference" },
  }),
}));
const flags = vi.hoisted(() => ({ records: false }));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => true,
  useRedesignFlag: (name: string) =>
    name === "hearing_records" ? flags.records : false,
  useHearingWorkspace: () => false,
  // The row menu mounts Export transcript, which reads it (DIAAT-561).
  useTranscriptExport: () => false,
}));

const refreshList = vi.hoisted(() => vi.fn(async () => undefined));
let listItems: unknown[] = [];
vi.mock("@/lib/hearings/use-hearing-list", () => ({
  useHearingList: () => ({
    items: listItems,
    loading: false,
    sources: { dictation: "ok", recording: "ok" },
    refresh: refreshList,
  }),
}));

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/hearings",
  useSearchParams: () => new URLSearchParams(""),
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

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ track }));

const addTagStrict = vi.hoisted(() => vi.fn());
const removeTag = vi.hoisted(() => vi.fn());
const deleteStrict = vi.hoisted(() => vi.fn());
vi.mock("@/lib/database", () => ({
  addTagToTranscriptionStrict: addTagStrict,
  removeTagFromTranscription: removeTag,
  deleteTranscriptionStrict: deleteStrict,
}));
const recordingFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/recording/browser-fetch", () => ({ recordingFetch }));

const refreshMetadata = vi.hoisted(() => vi.fn());
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    renameTranscription: vi.fn(),
    refreshMetadata,
  }),
}));
vi.mock("@/components/hearings/use-transcript-preview", () => ({
  useTranscriptPreview: () => ({
    openMeeting: vi.fn(),
    sheetProps: { meeting: null },
  }),
}));
vi.mock("@/components/meetings-table/transcript-sheet", () => ({
  TranscriptSheet: () => null,
}));
vi.mock("@/components/audio/upload/backup-recovery", () => ({
  default: () => null,
}));
vi.mock("@/components/audio/upload/backup-uploader", () => ({
  default: () => null,
}));

import { HearingsPage } from "@/components/hearings/hearings-page";
import {
  bulkDelete,
  bulkMarkMessage,
  DELETE_DOWNLOADED_NOTE,
  deleteHearingItem,
  RECORDING_DELETE_FAILED,
} from "@/lib/hearings/actions";
import type { HearingListItem } from "@/lib/hearings/types";
import { toastStore } from "@/lib/toast";

// ─── fixtures ─────────────────────────────────────────────────────────────────

function dictation(
  id: string,
  reference: string,
  isDone = false,
  date = "2026-12-09"
): HearingListItem {
  return {
    key: `dictation:${id}`,
    source: "dictation",
    id,
    reference,
    hearingTypes: [],
    date,
    dateLabel: "9 Dec 2026",
    updatedAt: null,
    recording: { state: "none" },
    notes: { words: null, present: true },
    decision: { state: isDone ? "issued" : "none", hasDocument: false },
    status: isDone ? "issued" : "draft",
    meeting: {
      id,
      title: reference,
      isDone,
      source: { id, title: reference },
    } as HearingListItem["meeting"],
    open: { kind: "sheet" },
    can: { rename: true, download: false, markIssued: true, delete: true },
  };
}

function recording(
  id: string,
  reference: string,
  date = "2026-12-08"
): HearingListItem {
  return {
    key: `recording:${id}`,
    source: "recording",
    id,
    reference,
    hearingTypes: [],
    date,
    dateLabel: "8 Dec 2026",
    updatedAt: null,
    recording: { state: "ready", days: 3 },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open: { kind: "href", href: `/recording/jobs/${id}` },
    can: { rename: false, download: false, markIssued: false, delete: true },
  };
}

const ITEMS = () => [
  dictation("d1", "Smith v SSHD", false, "2026-12-09"),
  dictation("d2", "Jones v SSHD", true, "2026-12-08"),
  dictation("d3", "Brown v SSHD", false, "2026-12-07"),
  recording("r1", "HU/00001/2026", "2026-12-06"),
  recording("r2", "PA/00002/2026", "2026-12-05"),
  dictation("d4", "Page2 v SSHD", false, "2026-11-01"),
  dictation("d5", "Page2b v SSHD", false, "2026-10-01"),
];

function setup(items: HearingListItem[] = ITEMS()) {
  listItems = items;
  const user = userEvent.setup();
  const view = render(<HearingsPage />);
  return { user, ...view };
}

const box = (reference: string) =>
  screen.getByRole("checkbox", { name: `Select ${reference}` });
const bar = () => screen.queryByRole("region", { name: "Selected hearings" });
const toasts = () => toastStore.getSnapshot();

const dialog = () => screen.queryByRole("alertdialog");
const failedLine = (reference: string) =>
  screen.getByText(reference, { selector: "span.font-medium" }).closest("li");

function jsonResponse(status: number, body?: unknown): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  refreshList.mockResolvedValue(undefined);
  deleteStrict.mockResolvedValue(undefined);
  recordingFetch.mockResolvedValue(new Response(null, { status: 204 }));
  refreshMetadata.mockResolvedValue(undefined);
  addTagStrict.mockResolvedValue({ id: "tag" });
  removeTag.mockResolvedValue(undefined);
  toastStore.reset();
  flags.records = false;
});

afterEach(() => {
  vi.resetAllMocks();
});

async function selectAndDelete(
  user: ReturnType<typeof userEvent.setup>,
  references: string[]
) {
  for (const reference of references) await user.click(box(reference));
  await user.click(screen.getByRole("button", { name: "Delete…" }));
  return await screen.findByRole("alertdialog");
}

async function deleteFromRow(
  user: ReturnType<typeof userEvent.setup>,
  reference: string
) {
  await user.click(
    screen.getByRole("button", { name: `Actions for ${reference}` })
  );
  await user.click(await screen.findByRole("menuitem", { name: "Delete…" }));
  return await screen.findByRole("alertdialog");
}

// ─── the confirm ──────────────────────────────────────────────────────────────

describe("the delete confirm", () => {
  it("names every hearing in a scrollable list and says each source plainly", async () => {
    const { user } = setup();
    const confirm = await selectAndDelete(user, [
      "Smith v SSHD",
      "Brown v SSHD",
      "HU/00001/2026",
    ]);
    expect(
      within(confirm).getByRole("heading", { name: "Delete 3 hearings?" })
    ).toBeTruthy();
    const list = within(confirm).getByRole("region", {
      name: "Hearings to delete",
    });
    expect(list.getAttribute("tabindex")).toBe("0");
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((li) => li.textContent)
    ).toEqual([
      "Smith v SSHD · Dictation",
      "Brown v SSHD · Dictation",
      "HU/00001/2026 · Recording, 3 days",
    ]);
    expect(confirm.textContent).toContain("You can't undo this.");
    expect(confirm.textContent).toContain(
      "permanently deletes the dictated text and its saved versions"
    );
    expect(confirm.textContent).toContain(
      "permanently deletes the audio and transcript of every day of the hearing"
    );
    expect(confirm.textContent).toContain(DELETE_DOWNLOADED_NOTE);
  });

  it("a dictation row: titled with the reference, exact sentence, no claim about the document", async () => {
    const { user } = setup();
    const confirm = await deleteFromRow(user, "Smith v SSHD");
    expect(
      within(confirm).getByRole("heading", { name: "Delete Smith v SSHD?" })
    ).toBeTruthy();
    const description = confirm.getAttribute("aria-describedby");
    expect(document.getElementById(description as string)?.textContent).toBe(
      "This permanently deletes the dictated text and its saved versions. You can't undo this."
    );
    // D39: the API does not delete the generated document, so the copy must not say it does.
    expect(confirm.textContent).not.toMatch(/generated document/i);
    expect(
      within(confirm).getByRole("button", { name: "Keep it" })
    ).toBeTruthy();
    expect(
      within(confirm).getByRole("button", { name: "Delete" })
    ).toBeTruthy();
  });

  it("a recording row says every day of audio and transcript goes", async () => {
    const { user } = setup();
    const confirm = await deleteFromRow(user, "HU/00001/2026");
    const description = confirm.getAttribute("aria-describedby");
    expect(document.getElementById(description as string)?.textContent).toBe(
      "This permanently deletes the audio and transcript of every day of the hearing. Any notes or decision saved with the hearing are deleted too. You can't undo this."
    );
    expect(confirm.textContent).toContain("HU/00001/2026 · Recording, 3 days");
  });

  it("with hearing_records on, a hearing row names the transcript, notes, decision draft and that dictations are kept (D4)", async () => {
    flags.records = true;
    const { user } = setup();
    const confirm = await deleteFromRow(user, "HU/00001/2026");
    const description = confirm.getAttribute("aria-describedby");
    expect(document.getElementById(description as string)?.textContent).toBe(
      "This permanently deletes the audio, transcript, notes and decision draft of the hearing, and every saved version of the decision. Dictations linked to it are kept. You can't undo this."
    );
  });

  it("with hearing_records on, an issued hearing says the issued decision is deleted too", async () => {
    flags.records = true;
    const issued = recording("r9", "IS/00009/2026");
    issued.decision = { state: "issued", hasDocument: false };
    const { user } = setup([issued]);
    const confirm = await deleteFromRow(user, "IS/00009/2026");
    expect(confirm.textContent).toContain(
      "Its decision is issued, and the issued decision is permanently deleted too."
    );
  });

  it("with hearing_records on, a decision made a draft again after issue says its issued version is deleted too (DIAAT-542)", async () => {
    flags.records = true;
    const reopened = recording("r9", "IS/00009/2026");
    reopened.decision = {
      state: "draft",
      hasDocument: false,
      hasIssuedVersion: true,
    };
    const { user } = setup([reopened]);
    const confirm = await deleteFromRow(user, "IS/00009/2026");
    expect(confirm.textContent).toContain(
      "Its decision was issued before, and the issued version is permanently deleted too."
    );
    expect(
      within(confirm).getByRole("button", { name: /^Delete/ })
    ).toBeTruthy();
  });

  it("with hearing_records on, a hearing with no day does not name audio, and the bulk confirm keeps the dictation sentence", async () => {
    flags.records = true;
    const bare = recording("r8", "NO/00008/2026");
    bare.recording = { state: "none" };
    bare.deleteVia = "hearing-record";
    const { user } = setup([bare, dictation("d1", "Smith v SSHD")]);
    const confirm = await selectAndDelete(user, [
      "NO/00008/2026",
      "Smith v SSHD",
    ]);
    expect(confirm.textContent).toContain(
      "For dictations, this permanently deletes the dictated text and its saved versions. For hearings, it permanently deletes the notes and decision draft of the hearing"
    );
    expect(confirm.textContent).not.toContain("audio");
  });

  it("puts focus on the safe button, Cancel first, the destructive one last", async () => {
    const { user } = setup();
    const confirm = await selectAndDelete(user, [
      "Smith v SSHD",
      "Brown v SSHD",
    ]);
    const buttons = within(confirm)
      .getAllByRole("button")
      .filter((b) => b.textContent !== "Close");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Keep them",
      "Delete 2",
    ]);
    expect(document.activeElement).toBe(buttons[0]);
    expectAccessibleNames(document.body);
    expectNoDuplicateIds(document.body);
  });

  it("Keep them does nothing and gives focus back to Delete… in the bar", async () => {
    const { user } = setup();
    await selectAndDelete(user, ["Smith v SSHD", "Brown v SSHD"]);
    await user.click(screen.getByRole("button", { name: "Keep them" }));
    expect(dialog()).toBeNull();
    expect(deleteStrict).not.toHaveBeenCalled();
    expect(recordingFetch).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Delete…" })
      )
    );
    // The selection is untouched.
    expect(within(bar() as HTMLElement).getByText("2 selected")).toBeTruthy();
  });

  it("Escape cancels a row's confirm and focus returns to that row's menu button", async () => {
    const { user } = setup();
    await deleteFromRow(user, "Smith v SSHD");
    await user.keyboard("{Escape}");
    expect(dialog()).toBeNull();
    expect(deleteStrict).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Actions for Smith v SSHD" })
      )
    );
  });

  it("a backdrop or Cancel click never reaches a row's click-to-navigate", async () => {
    const { user } = setup();
    await deleteFromRow(user, "HU/00001/2026");
    const overlay = document.querySelector<HTMLElement>(
      "div.fixed.inset-0[data-state='open']"
    );
    expect(overlay).not.toBeNull();
    fireEvent.click(overlay as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Keep it" }));
    expect(push).not.toHaveBeenCalled();
  });
});

// ─── deleting ─────────────────────────────────────────────────────────────────

describe("deleting", () => {
  it("deletes each hearing by its own call, says so, reads the list again and moves focus to the first row", async () => {
    const { user } = setup();
    await selectAndDelete(user, [
      "Smith v SSHD",
      "Brown v SSHD",
      "HU/00001/2026",
    ]);
    await user.click(screen.getByRole("button", { name: "Delete 3" }));

    await waitFor(() => expect(dialog()).toBeNull());
    expect(deleteStrict).toHaveBeenCalledWith("d1");
    expect(deleteStrict).toHaveBeenCalledWith("d3");
    expect(recordingFetch).toHaveBeenCalledTimes(1);
    expect(recordingFetch.mock.calls[0][0]).toMatch(/\/api\/hearings\/r1$/);
    expect(recordingFetch.mock.calls[0][1]).toMatchObject({ method: "DELETE" });
    // The live event, once per dictation, after the call worked.
    expect(track).toHaveBeenCalledWith("deleted_transcript", {
      transcriptId: "d1",
    });
    expect(track).toHaveBeenCalledTimes(2);
    expect(refreshList).toHaveBeenCalled();

    expect(toasts().map((t) => t.message)).toEqual(["3 hearings deleted"]);
    expect(toasts()[0].kind).toBe("success");
    expectAlsoOnPage(screen, "3 hearings deleted");
    // The rows are gone from the selection too.
    expect(bar()).toBeNull();
    await waitFor(() => {
      const first = document.querySelector<HTMLElement>(
        "tbody tr:first-child > :nth-child(2) button, tbody tr:first-child > :nth-child(2) a"
      );
      expect(document.activeElement).toBe(first);
    });
  });

  it("says '1 hearing deleted' for one", async () => {
    const { user } = setup();
    await deleteFromRow(user, "Smith v SSHD");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(dialog()).toBeNull());
    expectAlsoOnPage(screen, "1 hearing deleted");
  });

  it("reports a partial failure in the dialog, keeps the failed row selected, and Try again retries only that row", async () => {
    deleteStrict.mockImplementation(async (id: string) => {
      if (id === "d3") throw new Error("refused");
    });
    const { user } = setup();
    await selectAndDelete(user, [
      "Smith v SSHD",
      "Brown v SSHD",
      "HU/00001/2026",
    ]);
    await user.click(screen.getByRole("button", { name: "Delete 3" }));

    // The second of three rejected; the third was still tried.
    await screen.findByText("These couldn't be deleted:");
    const result = screen.getByRole("alertdialog");
    expect(
      within(result).getAllByText("Deleted 2 of 3.").length
    ).toBeGreaterThan(0);
    expect(failedLine("Brown v SSHD")?.textContent).toBe(
      "Brown v SSHD: Couldn't be deleted."
    );
    expect(deleteStrict).toHaveBeenCalledTimes(2);
    expect(recordingFetch).toHaveBeenCalledTimes(1);
    // The report is in the dialog, focus is on it, and no success was claimed.
    expect(toasts().some((t) => /deleted$/.test(String(t.message)))).toBe(
      false
    );
    expect(document.activeElement?.textContent).toBe("Deleted 2 of 3.");
    expect(
      within(result).getByRole("button", { name: "Try again" })
    ).toBeTruthy();
    expect(within(result).getByRole("button", { name: "Close" })).toBeTruthy();

    // The deleted rows left the selection; the failed one is still selected.
    deleteStrict.mockReset();
    deleteStrict.mockResolvedValue(undefined);
    await user.click(within(result).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(dialog()).toBeNull());
    // Only the failed one was sent again.
    expect(deleteStrict).toHaveBeenCalledTimes(1);
    expect(deleteStrict).toHaveBeenCalledWith("d3");
    expect(recordingFetch).toHaveBeenCalledTimes(1);
    expectAlsoOnPage(screen, "3 hearings deleted");
  });

  it("Close after a partial failure leaves the failed rows selected and says so on the page", async () => {
    deleteStrict.mockImplementation(async (id: string) => {
      if (id === "d3") throw new Error("refused");
    });
    const { user } = setup();
    await selectAndDelete(user, ["Smith v SSHD", "Brown v SSHD"]);
    await user.click(screen.getByRole("button", { name: "Delete 2" }));
    await screen.findByText("These couldn't be deleted:");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(dialog()).toBeNull();
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeTruthy();
    expect(box("Brown v SSHD").getAttribute("aria-checked")).toBe("true");
    expect(box("Smith v SSHD").getAttribute("aria-checked")).toBe("false");
    expectAlsoOnPage(screen, "Deleted 1 of 2. 1 couldn't be deleted.");
  });

  it("shows the route's own message for a recording that was only partly deleted (502)", async () => {
    recordingFetch.mockResolvedValue(
      jsonResponse(502, {
        error:
          "Not every recording of this hearing could be deleted. Try again.",
      })
    );
    const { user } = setup();
    await selectAndDelete(user, ["HU/00001/2026"]);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("These couldn't be deleted:");
    expect(failedLine("HU/00001/2026")?.textContent).toBe(
      "HU/00001/2026: Not every recording of this hearing could be deleted. Try again."
    );
  });

  it("a recording's retry that finds it already gone (404) counts as deleted", async () => {
    recordingFetch.mockResolvedValueOnce(
      jsonResponse(502, { error: "Some days remain." })
    );
    const { user } = setup();
    await selectAndDelete(user, ["HU/00001/2026"]);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("These couldn't be deleted:");
    expect(failedLine("HU/00001/2026")?.textContent).toContain(
      "Some days remain."
    );
    recordingFetch.mockResolvedValue(
      jsonResponse(404, { error: "Hearing not found" })
    );
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(dialog()).toBeNull());
    expectAlsoOnPage(screen, "1 hearing deleted");
  });

  it("does not report success when the delete fails and nothing was deleted", async () => {
    deleteStrict.mockRejectedValue(new Error("down"));
    const { user } = setup();
    await deleteFromRow(user, "Smith v SSHD");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("These couldn't be deleted:");
    expect(screen.getAllByText("Deleted 0 of 1.").length).toBeGreaterThan(0);
    expect(track).not.toHaveBeenCalled();
    expect(toasts()).toHaveLength(0);
  });

  it("ignores Escape while a delete is running", async () => {
    let release: () => void = () => undefined;
    deleteStrict.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    const { user } = setup();
    await deleteFromRow(user, "Smith v SSHD");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("Deleting 1 of 1…");
    await user.keyboard("{Escape}");
    expect(dialog()).not.toBeNull();
    // Focus stayed inside the dialog.
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    release();
    await waitFor(() => expect(dialog()).toBeNull());
  });
});

// ─── the calls behind it ──────────────────────────────────────────────────────

describe("deleteHearingItem and bulkDelete", () => {
  const rec = () => recording("r9", "PA/00009/2026");

  it("a recording answered with something that is not JSON uses the generic sentence", async () => {
    recordingFetch.mockResolvedValue(new Response("<html>", { status: 500 }));
    await expect(deleteHearingItem(rec())).rejects.toThrow(
      RECORDING_DELETE_FAILED
    );
  });

  it("a network failure is a failure, not a success", async () => {
    recordingFetch.mockRejectedValue(new Error("offline"));
    await expect(deleteHearingItem(rec())).rejects.toThrow(
      RECORDING_DELETE_FAILED
    );
  });

  it("a dictation that fails fires no analytics event", async () => {
    deleteStrict.mockRejectedValue(new Error("down"));
    await expect(
      deleteHearingItem(dictation("d9", "Nine v SSHD"))
    ).rejects.toThrow("Couldn't be deleted.");
    expect(track).not.toHaveBeenCalled();
  });

  it("bulkDelete tries every row and reports the progress", async () => {
    deleteStrict.mockRejectedValueOnce(new Error("down"));
    const progress = vi.fn();
    const result = await bulkDelete(
      [dictation("d8", "A"), dictation("d9", "B"), rec()],
      progress
    );
    expect(result.deleted.map((i) => i.id)).toEqual(["d9", "r9"]);
    expect(result.failed.map((f) => f.item.id)).toEqual(["d8"]);
    expect(progress.mock.calls).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
  });
});

describe("a hearing with no recording day (DELETE /api/hearing-records/{id})", () => {
  const bare = (id: string) => ({
    ...recording(id, `NO/${id}`),
    recording: { state: "none" as const },
    deleteVia: "hearing-record" as const,
  });
  const apiFetch = vi.fn();
  beforeEach(() => vi.stubGlobal("fetch", apiFetch));
  afterEach(() => vi.unstubAllGlobals());
  const urls = () => apiFetch.mock.calls.map(([url]) => String(url));

  it("deletes through the hearing-records route, not the recording route", async () => {
    apiFetch.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(deleteHearingItem(bare("h1"))).resolves.toBeUndefined();
    expect(urls()).toHaveLength(1);
    expect(urls()[0]).toMatch(/\/api\/hearing-records\/h1$/);
    expect(apiFetch.mock.calls[0][1].method).toBe("DELETE");
    expect(recordingFetch).not.toHaveBeenCalled();
  });

  it("does not treat a 404 as already deleted", async () => {
    apiFetch.mockResolvedValue(
      jsonResponse(404, { detail: "Hearing not found" })
    );
    await expect(deleteHearingItem(bare("h1"))).rejects.toThrow(
      "This hearing could not be found, so nothing was deleted."
    );
  });

  it("a 502 gives the retry message", async () => {
    apiFetch.mockResolvedValue(
      jsonResponse(502, { detail: "Not every recording ... Please try again." })
    );
    await expect(deleteHearingItem(bare("h1"))).rejects.toThrow(
      "Not every recording of this hearing could be deleted. Try again."
    );
  });

  it("a bulk delete makes one call per hearing and reports each", async () => {
    apiFetch
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(502, { detail: "x" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const result = await bulkDelete([bare("a"), bare("b"), bare("c")]);
    expect(urls().map((u) => u.split("/").pop())).toEqual(["a", "b", "c"]);
    expect(result.deleted.map((i) => i.id)).toEqual(["a", "c"]);
    expect(result.failed.map((f) => [f.item.id, f.reason])).toEqual([
      ["b", "Not every recording of this hearing could be deleted. Try again."],
    ]);
  });
});

describe("bulkMarkMessage", () => {
  const base = {
    issued: true,
    changed: [] as HearingListItem[],
    already: [] as HearingListItem[],
    skipped: [] as HearingListItem[],
    failed: [] as HearingListItem[],
    notReady: [] as HearingListItem[],
  };
  it("says a single skipped recording in the singular, for not issued too", () => {
    expect(
      bulkMarkMessage({
        ...base,
        issued: false,
        changed: [dictation("d1", "A")],
        skipped: [recording("r1", "R")],
      }).text
    ).toBe(
      "1 marked as not issued. 1 recording can't be marked as not issued yet."
    );
  });
  it("lists every failed reference", () => {
    const result = bulkMarkMessage({
      ...base,
      changed: [dictation("d1", "A")],
      failed: [dictation("d2", "B"), dictation("d3", "C")],
    });
    expect(result).toEqual({
      ok: false,
      text: "1 marked, 2 couldn't be updated: B, C.",
    });
  });
});
