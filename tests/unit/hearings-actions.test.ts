import { afterEach, describe, expect, it, vi } from "vitest";

// DIAAT-548b: what a row of the Hearings list does, apart from how it looks.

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

import { DecisionError } from "@/lib/decision/errors";
import {
  bulkMarkIssued,
  bulkMarkMessage,
  checkName,
  DOWNLOAD_FAILED,
  issuedMenuLabel,
  issuedMessage,
  RENAME_DESCRIPTION,
  RENAME_EMPTY_ERROR,
  renameFailedMessage,
  renameTitle,
  setIssued,
  setItemIssued,
  updateFailedMessage,
} from "@/lib/hearings/actions";
import type { HearingListItem } from "@/lib/hearings/types";

afterEach(() => {
  vi.resetAllMocks();
});

describe("wording", () => {
  it("says issued, never done (D28)", () => {
    expect(issuedMenuLabel(false)).toBe("Mark as issued");
    expect(issuedMenuLabel(true)).toBe("Mark as not issued");
    expect(issuedMessage("HU/1", true)).toBe("HU/1 marked as issued");
    expect(issuedMessage("HU/1", false)).toBe("HU/1 marked as not issued");
  });

  it("says what failed and what to do", () => {
    expect(updateFailedMessage("HU/1")).toBe(
      "Couldn't update HU/1. Try again."
    );
    expect(renameFailedMessage("HU/1")).toBe(
      "Couldn't rename HU/1. Try again."
    );
    expect(DOWNLOAD_FAILED).toBe("Failed to download document");
  });

  it("holds the rename dialog copy of the prototype", () => {
    expect(renameTitle("HU/1")).toBe("Rename HU/1");
    expect(RENAME_DESCRIPTION).toBe(
      "This is the name you see in your list. It isn't printed in the decision."
    );
  });
});

describe("checkName", () => {
  it("trims a name", () => {
    expect(checkName("  Smith v SSHD  ")).toEqual({
      ok: true,
      name: "Smith v SSHD",
    });
  });

  it("refuses an empty or blank name with the inline text", () => {
    expect(checkName("")).toEqual({ ok: false, error: RENAME_EMPTY_ERROR });
    expect(checkName("   ")).toEqual({ ok: false, error: "Enter a name" });
  });
});

describe("setIssued", () => {
  it("adds the Done tag with the strict call, then tracks", async () => {
    addTagStrict.mockResolvedValueOnce({ id: "tag" });
    await setIssued("t1", true);
    expect(addTagStrict).toHaveBeenCalledWith("t1", "Done");
    expect(removeTag).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("marked_transcript_done", {
      transcriptId: "t1",
    });
  });

  it("removes the Done tag, then tracks", async () => {
    removeTag.mockResolvedValueOnce(undefined);
    await setIssued("t1", false);
    expect(removeTag).toHaveBeenCalledWith("t1", "Done");
    expect(addTagStrict).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("unmarked_transcript_done", {
      transcriptId: "t1",
    });
  });

  it("throws and does not track when the server refuses", async () => {
    addTagStrict.mockRejectedValueOnce(new Error("refused"));
    await expect(setIssued("t1", true)).rejects.toThrow("refused");
    removeTag.mockRejectedValueOnce(new Error("refused"));
    await expect(setIssued("t1", false)).rejects.toThrow("refused");
    expect(track).not.toHaveBeenCalled();
  });
});

// ─── a stored decision (summary source 'decision') ───────────────────────────

function row(
  id: string,
  source: "decision" | "dictation",
  state: "draft" | "issued" = "draft"
): HearingListItem {
  return {
    key: `dictation:${id}`,
    source: "dictation",
    id,
    reference: `Ref ${id}`,
    decision: { state, hasDocument: false, source },
    meeting: { id, isDone: false },
    can: { rename: true, download: false, markIssued: true, delete: true },
  } as unknown as HearingListItem;
}

describe("issuing a stored decision", () => {
  it("calls the decision status endpoint with the version it read, and leaves the Done tag alone", async () => {
    getDecision.mockResolvedValue({ state: "ready", version: 7 });
    setDecisionStatus.mockResolvedValue({ state: "issued", version: 8 });
    await expect(setItemIssued(row("h1", "decision"), true)).resolves.toBe(
      true
    );
    expect(setDecisionStatus).toHaveBeenCalledWith("h1", "issued", 7);
    expect(addTagStrict).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith("marked_transcript_done", {
      transcriptId: "h1",
    });
  });

  it("sends nothing when the decision is already in the state asked for", async () => {
    getDecision.mockResolvedValue({ state: "issued", version: 7 });
    await expect(setItemIssued(row("h1", "decision"), true)).resolves.toBe(
      false
    );
    expect(setDecisionStatus).not.toHaveBeenCalled();
  });

  it("keeps the Done tag for a dictation whose state is only the dictation's", async () => {
    addTagStrict.mockResolvedValue({ id: "t" });
    await setItemIssued(row("d1", "dictation"), true);
    expect(addTagStrict).toHaveBeenCalledWith("d1", "Done");
    expect(getDecision).not.toHaveBeenCalled();
    expect(setDecisionStatus).not.toHaveBeenCalled();
  });

  it("reports decision_not_ready per row, and the others still go through (D4)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    getDecision.mockResolvedValue({ state: "draft", version: 1 });
    setDecisionStatus.mockImplementation(async (id: string) => {
      if (id === "h2") {
        throw new DecisionError({
          status: 409,
          code: "decision_not_ready",
          message: "Not ready",
        });
      }
      if (id === "h3") {
        throw new DecisionError({
          status: 500,
          code: "unknown",
          message: "Broke",
        });
      }
      return { state: "issued", version: 2 };
    });
    const rows = [
      row("h1", "decision"),
      row("h2", "decision"),
      row("h3", "decision"),
    ];
    const result = await bulkMarkIssued(rows, true);
    expect(result.changed.map((r) => r.id)).toEqual(["h1"]);
    expect(result.notReady.map((r) => r.id)).toEqual(["h2"]);
    expect(result.failed.map((r) => r.id)).toEqual(["h2", "h3"]);
    expect(bulkMarkMessage(result)).toEqual({
      ok: false,
      text: "1 marked, 1 not ready to issue: Ref h2, 1 couldn't be updated: Ref h3.",
    });
  });

  it("counts a stored decision by its own state, not the Done tag", async () => {
    const result = await bulkMarkIssued(
      [row("h1", "decision", "issued")],
      true
    );
    expect(result.already.map((r) => r.id)).toEqual(["h1"]);
    expect(getDecision).not.toHaveBeenCalled();
  });
});
