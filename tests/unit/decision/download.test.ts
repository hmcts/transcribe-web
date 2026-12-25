import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-544 (decision-15), AC 6.1.2 to 6.1.4: what is asked for and in which order, the name the file is
// saved under (RFC 5987 first, then the plain one, then decision.docx), and that a failure saves nothing.
// The client and the browser's save are replaced by calls the test answers and watches.

const h = vi.hoisted(() => ({
  calls: [] as string[],
  createDecision: vi.fn(),
  fetchDecisionFile: vi.fn(),
  saveBlob: vi.fn(),
}));

vi.mock("@/lib/decision/api", () => ({
  createDecision: h.createDecision,
  fetchDecisionFile: h.fetchDecisionFile,
}));
vi.mock("@/lib/download", () => ({ saveBlob: h.saveBlob }));

import {
  downloadDecision,
  FALLBACK_FILE_NAME,
  fileNameFrom,
} from "@/lib/decision/download";
import { DecisionError } from "@/lib/decision/errors";
import { completeDocument } from "../../fixtures/decision-document";

const HEARING = "7a1e0000-0000-4000-8000-000000000001";
const BLOB = new Blob(["docx"]);

beforeEach(() => {
  h.calls.length = 0;
  h.createDecision.mockReset().mockImplementation(async () => {
    h.calls.push("create");
    return completeDocument();
  });
  h.fetchDecisionFile.mockReset().mockImplementation(async () => {
    h.calls.push("document");
    return {
      blob: BLOB,
      contentDisposition: 'attachment; filename="IA-1 (draft).docx"',
    };
  });
  h.saveBlob.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("fileNameFrom: the name the API gives (DA-9)", () => {
  it.each([
    [
      "RFC 5987",
      "attachment; filename*=UTF-8''IA-50123-2025%20%28draft%29.docx",
      "IA-50123-2025 (draft).docx",
    ],
    [
      "5987 with non-ASCII letters",
      "attachment; filename*=UTF-8''Ni%C3%B1o%20v%20Home%20Office.docx",
      "Niño v Home Office.docx",
    ],
    [
      "5987 with a language tag, beating the plain name",
      "attachment; filename=\"fallback.docx\"; filename*=utf-8'en'Real%20name.docx",
      "Real name.docx",
    ],
    [
      "a quoted name with spaces and brackets",
      'attachment; filename="IA-50123-2025 (draft).docx"',
      "IA-50123-2025 (draft).docx",
    ],
    [
      "a quoted name with an escaped quote and a semicolon",
      'attachment; filename="a \\"b\\"; c.docx"',
      'a "b"; c.docx',
    ],
    ["an unquoted token", "attachment; filename=IA-1.docx", "IA-1.docx"],
    [
      "a plain name when the 5987 one cannot be decoded",
      "attachment; filename*=UTF-8''%E0%A4%A; filename=\"plain.docx\"",
      "plain.docx",
    ],
    [
      "ISO-8859-1",
      "attachment; filename*=ISO-8859-1''Caf%E9.docx",
      "Café.docx",
    ],
    [
      "a name that tries a path",
      'attachment; filename="../../etc/passwd.docx"',
      "passwd.docx",
    ],
    [
      "a name with direction and control characters",
      'attachment; filename="a\u202eb\u0000c.docx"',
      "abc.docx",
    ],
  ])("%s", (_name, header, expected) => {
    expect(fileNameFrom(header)).toBe(expected);
  });

  it.each([
    ["no header", null],
    ["an empty header", ""],
    ["a header with no name", "attachment"],
    ["an empty name", 'attachment; filename=""'],
    ["a name of only dots", 'attachment; filename=".."'],
    ["an unknown charset and no plain name", "attachment; filename*=KOI8-R''x"],
  ])("falls back to decision.docx for %s", (_name, header) => {
    expect(fileNameFrom(header)).toBe(FALLBACK_FILE_NAME);
    expect(FALLBACK_FILE_NAME).toBe("decision.docx");
  });
});

describe("downloadDecision", () => {
  it("a stored hearing with no stored decision: stores the draft, then asks for its document, then saves", async () => {
    const stored: unknown[] = [];
    const name = await downloadDecision(
      { kind: "hearing", hearingId: HEARING },
      { state: "none", onStored: (doc) => stored.push(doc) }
    );
    expect(h.calls).toEqual(["create", "document"]);
    expect(h.createDecision).toHaveBeenCalledWith(HEARING);
    expect(h.fetchDecisionFile).toHaveBeenCalledWith({
      kind: "hearing",
      hearingId: HEARING,
    });
    expect(stored).toHaveLength(1);
    expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "IA-1 (draft).docx");
    expect(name).toBe("IA-1 (draft).docx");
  });

  it.each([
    "draft",
    "ready",
    "issued",
  ] as const)("a stored hearing in state %s: no create, only the document", async (state) => {
    await downloadDecision({ kind: "hearing", hearingId: HEARING }, { state });
    expect(h.calls).toEqual(["document"]);
    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.saveBlob).toHaveBeenCalledTimes(1);
  });

  it("/hearing/current: the stateless route with the inputs, never a create", async () => {
    const source = {
      kind: "draft" as const,
      inputs: { template_id: "t-1", values: { Appellant: "x" } },
    };
    await downloadDecision(source, { state: "none" });
    expect(h.createDecision).not.toHaveBeenCalled();
    expect(h.fetchDecisionFile).toHaveBeenCalledWith(source);
    expect(h.saveBlob).toHaveBeenCalledTimes(1);
  });

  it("names the file decision.docx when the response named none", async () => {
    h.fetchDecisionFile.mockResolvedValue({
      blob: BLOB,
      contentDisposition: undefined,
    });
    expect(
      await downloadDecision({ kind: "hearing", hearingId: HEARING })
    ).toBe("decision.docx");
    expect(h.saveBlob).toHaveBeenCalledWith(BLOB, "decision.docx");
  });

  it("saves nothing when the file could not be made (AC 6.1.4)", async () => {
    const failure = new DecisionError({
      status: 500,
      code: "unknown",
      message: "boom",
      requestId: "req-1",
    });
    h.fetchDecisionFile.mockRejectedValue(failure);
    await expect(
      downloadDecision(
        { kind: "hearing", hearingId: HEARING },
        { state: "draft" }
      )
    ).rejects.toBe(failure);
    expect(h.saveBlob).not.toHaveBeenCalled();
  });

  it("does not ask for the document when the draft could not be stored, and saves nothing", async () => {
    h.createDecision.mockRejectedValue(
      new DecisionError({
        status: 404,
        code: "template_not_available",
        message: "gone",
      })
    );
    await expect(
      downloadDecision(
        { kind: "hearing", hearingId: HEARING },
        { state: "none" }
      )
    ).rejects.toMatchObject({ code: "template_not_available" });
    expect(h.fetchDecisionFile).not.toHaveBeenCalled();
    expect(h.saveBlob).not.toHaveBeenCalled();
  });

  it("tells the page about the stored decision even when the file then fails", async () => {
    const stored: unknown[] = [];
    h.fetchDecisionFile.mockRejectedValue(
      new DecisionError({ status: 0, code: "network", message: "offline" })
    );
    await expect(
      downloadDecision(
        { kind: "hearing", hearingId: HEARING },
        { state: "none", onStored: (doc) => stored.push(doc) }
      )
    ).rejects.toBeInstanceOf(DecisionError);
    expect(stored).toHaveLength(1);
    expect(h.saveBlob).not.toHaveBeenCalled();
  });
});
