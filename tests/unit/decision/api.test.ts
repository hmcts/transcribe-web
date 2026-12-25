import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DA-2, DA-3, D40, AC-X15: every function's method, path, headers and body; the octet-stream rule;
// what a refusal carries; the deadline.

vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => true,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import {
  addQuote,
  createDecision,
  DECISION_CONTENT_TYPE,
  DECISION_REQUEST_TIMEOUT_MS,
  downloadDecision,
  fetchDecisionFile,
  getDecision,
  getVersion,
  listVersions,
  previewDecision,
  removeQuote,
  resetBlock,
  restoreVersion,
  saveBlock,
  setDecisionStatus,
} from "@/lib/decision/api";
import {
  DecisionError,
  isConflict,
  isNotAvailable,
} from "@/lib/decision/errors";
import {
  completeDocument,
  incompleteDocument,
} from "../../fixtures/decision-document";

const HEARING = "7a1e0000-0000-4000-8000-000000000001";

interface Sent {
  path: string;
  search: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

const mockFetch = vi.fn();
let sent: Sent[] = [];

beforeEach(() => {
  global.fetch = mockFetch;
  sent = [];
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  mockFetch.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function answer(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: vi.fn().mockReturnValue(null) },
    json: vi.fn().mockResolvedValue(body),
    blob: vi.fn().mockResolvedValue(new Blob(["docx"])),
  };
}

/** Replies in turn, and records what each call sent. */
function reply(...answers: unknown[]) {
  let i = 0;
  mockFetch.mockImplementation(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    sent.push({
      path: u.pathname,
      search: u.search,
      method: String(init.method),
      headers: { ...(init.headers as Record<string, string>) },
      body: init.body as string | undefined,
    });
    const next = answers[Math.min(i, answers.length - 1)];
    i += 1;
    return next;
  });
}

const header = (call: Sent, name: string) =>
  Object.entries(call.headers).find(
    ([key]) => key.toLowerCase() === name.toLowerCase()
  )?.[1];

describe("what each function sends", () => {
  it("previewDecision: POST /api/decisions/preview, the inputs as octet-stream JSON text", async () => {
    reply(answer(completeDocument()));
    const inputs = {
      template_id: "t-1",
      template_revision: "rev-1",
      values: {
        Appellant: "select * from -- {{Tag}}",
        Remote: true,
        Issues: ["a", "b"],
      },
      sections: { Reasons: ["one", "two"] },
      transcript: ["one", "two"],
      notes: "<p>notes</p>",
    };
    const doc = await previewDecision(inputs);
    expect(doc).toEqual(completeDocument());
    expect(sent).toHaveLength(1);
    expect(sent[0].method).toBe("POST");
    expect(sent[0].path).toBe("/api/decisions/preview");
    expect(header(sent[0], "Content-Type")).toBe("application/octet-stream");
    expect(typeof sent[0].body).toBe("string");
    expect(JSON.parse(sent[0].body as string)).toEqual(inputs);
  });

  it("getDecision: GET /api/decisions/{h}, no body, the id encoded", async () => {
    reply(answer(completeDocument()));
    await getDecision(HEARING);
    expect(sent[0]).toMatchObject({
      method: "GET",
      path: `/api/decisions/${HEARING}`,
      body: undefined,
    });
    reply(answer(completeDocument()));
    sent = [];
    await getDecision("a/b c");
    expect(sent[0].path).toBe("/api/decisions/a%2Fb%20c");
  });

  it("createDecision: PUT /api/decisions/{h}, no body, octet-stream", async () => {
    reply(answer(completeDocument()));
    await createDecision(HEARING);
    expect(sent[0]).toMatchObject({
      method: "PUT",
      path: `/api/decisions/${HEARING}`,
      body: undefined,
    });
    expect(header(sent[0], "Content-Type")).toBe(DECISION_CONTENT_TYPE);
  });

  it("setDecisionStatus: POST .../status with {to, version}", async () => {
    reply(answer(completeDocument()));
    await setDecisionStatus(HEARING, "issued", 4);
    expect(sent[0]).toMatchObject({
      method: "POST",
      path: `/api/decisions/${HEARING}/status`,
    });
    expect(JSON.parse(sent[0].body as string)).toEqual({
      to: "issued",
      version: 4,
    });
    await setDecisionStatus(HEARING, "draft", null);
    expect(JSON.parse(sent[1].body as string)).toEqual({
      to: "draft",
      version: null,
    });
  });

  it("saveBlock: PUT .../blocks/{tag} with {paragraphs, version}; the tag is encoded", async () => {
    reply(answer(completeDocument()));
    await saveBlock(HEARING, "Case ref/1", ["a", "b"], null);
    expect(sent[0]).toMatchObject({
      method: "PUT",
      path: `/api/decisions/${HEARING}/blocks/Case%20ref%2F1`,
    });
    expect(JSON.parse(sent[0].body as string)).toEqual({
      paragraphs: ["a", "b"],
      version: null,
    });
  });

  it("resetBlock: DELETE .../blocks/{tag}/edit, with the version in the query when given", async () => {
    reply(answer(completeDocument()));
    await resetBlock(HEARING, "Reasons");
    expect(sent[0]).toMatchObject({
      method: "DELETE",
      path: `/api/decisions/${HEARING}/blocks/Reasons/edit`,
      search: "",
      body: undefined,
    });
    await resetBlock(HEARING, "Reasons", 7);
    expect(sent[1].search).toBe("?version=7");
  });

  it("a delete that answers 204 is followed by a read of the decision", async () => {
    reply(answer(undefined, 204), answer(completeDocument()));
    const doc = await removeQuote(HEARING, "q-1");
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      `DELETE /api/decisions/${HEARING}/quotes/q-1`,
      `GET /api/decisions/${HEARING}`,
    ]);
    expect(doc).toEqual(completeDocument());
  });

  it("listVersions: GET .../versions?limit=50, and ?before= for the next page", async () => {
    reply(answer({ versions: [] }));
    await listVersions(HEARING);
    expect(sent[0]).toMatchObject({
      method: "GET",
      path: `/api/decisions/${HEARING}/versions`,
    });
    expect(new URLSearchParams(sent[0].search).get("limit")).toBe("50");
    await listVersions(HEARING, { before: 51, limit: 10 });
    const query = new URLSearchParams(sent[1].search);
    expect(query.get("before")).toBe("51");
    expect(query.get("limit")).toBe("10");
  });

  it("listVersions reads a page as an array or as an object, and says where the next one starts", async () => {
    const row = (number: number) => ({
      number,
      created_at: "2026-12-15T10:00:00Z",
      who: "A Judge",
      summary: ["Edited “Reasons”"],
      current: number === 3,
      locked: false,
    });
    reply(answer({ versions: [row(3), row(2)], next_before: 2 }));
    expect(await listVersions(HEARING)).toEqual({
      versions: [row(3), row(2)],
      nextBefore: 2,
    });
    reply(answer([row(3), row(2), row(1)]));
    // A short page is the last one.
    expect((await listVersions(HEARING)).nextBefore).toBeNull();
    // A full page without a cursor: the next page starts before the oldest one seen.
    reply(answer([row(3), row(2)]));
    expect((await listVersions(HEARING, { limit: 2 })).nextBefore).toBe(2);
    reply(answer({ items: [row(1)] }));
    expect((await listVersions(HEARING)).versions).toEqual([row(1)]);
    reply(answer({ versions: [row(1)], next_before: null }));
    expect((await listVersions(HEARING, { limit: 1 })).nextBefore).toBeNull();
    reply(answer({}));
    expect(await listVersions(HEARING)).toEqual({
      versions: [],
      nextBefore: null,
    });
  });

  it("getVersion and restoreVersion", async () => {
    reply(
      answer({ ...completeDocument(), view: { version: 2, current: false } })
    );
    const doc = await getVersion(HEARING, 2);
    expect(doc.view).toEqual({ version: 2, current: false });
    expect(sent[0]).toMatchObject({
      method: "GET",
      path: `/api/decisions/${HEARING}/versions/2`,
    });
    await restoreVersion(HEARING, 2, 5);
    expect(sent[1]).toMatchObject({
      method: "POST",
      path: `/api/decisions/${HEARING}/versions/2/restore`,
    });
    expect(JSON.parse(sent[1].body as string)).toEqual({ version: 5 });
  });

  it("addQuote sends the ids and nothing else (DA-15)", async () => {
    reply(answer(completeDocument()));
    await addQuote(HEARING, {
      job_id: "job-1",
      segment_id: "seg_1",
      // Not part of the type; never sent.
      text: "words from the recording",
    } as never);
    expect(sent[0]).toMatchObject({
      method: "POST",
      path: `/api/decisions/${HEARING}/quotes`,
    });
    expect(JSON.parse(sent[0].body as string)).toEqual({
      job_id: "job-1",
      segment_id: "seg_1",
    });
  });

  it("removeQuote: DELETE .../quotes/{id}", async () => {
    reply(answer(completeDocument()));
    await removeQuote(HEARING, "q 1");
    expect(sent[0]).toMatchObject({
      method: "DELETE",
      path: `/api/decisions/${HEARING}/quotes/q%201`,
    });
  });

  it("downloadDecision: a hearing's file by GET, a draft's by POST of its inputs; a Blob either way", async () => {
    reply(answer(null));
    const first = await downloadDecision({
      kind: "hearing",
      hearingId: HEARING,
    });
    expect(first).toBeInstanceOf(Blob);
    expect(sent[0]).toMatchObject({
      method: "GET",
      path: `/api/decisions/${HEARING}/document`,
    });
    const inputs = { template_id: "t-1", values: { Appellant: "x" } };
    const second = await downloadDecision({ kind: "draft", inputs });
    expect(second).toBeInstanceOf(Blob);
    expect(sent[1]).toMatchObject({
      method: "POST",
      path: "/api/decisions/document",
    });
    expect(header(sent[1], "Content-Type")).toBe("application/octet-stream");
    expect(JSON.parse(sent[1].body as string)).toEqual(inputs);
  });
});

describe("fetchDecisionFile (decision-15)", () => {
  it("hands back the bytes and the header that names the file", async () => {
    const disposition = "attachment; filename*=UTF-8''IA-1%20%28draft%29.docx";
    reply({
      ...answer(null),
      headers: {
        get: vi.fn((name: string) =>
          name === "Content-Disposition" ? disposition : null
        ),
      },
    });
    const file = await fetchDecisionFile({
      kind: "hearing",
      hearingId: HEARING,
    });
    expect(file.blob).toBeInstanceOf(Blob);
    expect(file.contentDisposition).toBe(disposition);
    expect(sent[0]).toMatchObject({
      method: "GET",
      path: `/api/decisions/${HEARING}/document`,
    });
  });

  it("has no name when the response gave none", async () => {
    reply(answer(null));
    const file = await fetchDecisionFile({
      kind: "draft",
      inputs: { template_id: "t" },
    });
    expect(file.contentDisposition).toBeUndefined();
  });

  it("a refusal is a DecisionError that carries the request id", async () => {
    reply({
      ...answer({ detail: { code: "render_failed", message: "no" } }, 500),
      headers: {
        get: vi.fn((name: string) =>
          name === "X-Request-Id" ? "req-5" : null
        ),
      },
    });
    await expect(
      fetchDecisionFile({ kind: "hearing", hearingId: HEARING })
    ).rejects.toMatchObject({ status: 500, requestId: "req-5" });
  });

  it("a 204 with no file is an error, not an empty download", async () => {
    reply({ ...answer(null, 204) });
    await expect(
      fetchDecisionFile({ kind: "hearing", hearingId: HEARING })
    ).rejects.toMatchObject({ code: "unknown" });
  });
});

describe("the WAF rule (DA-3, DIAAT-322): no write is labelled application/json", () => {
  const writes: [string, () => Promise<unknown>][] = [
    ["previewDecision", () => previewDecision({ template_id: "t" })],
    ["createDecision", () => createDecision(HEARING)],
    ["setDecisionStatus", () => setDecisionStatus(HEARING, "ready", 1)],
    ["saveBlock", () => saveBlock(HEARING, "Reasons", ["x"], 1)],
    ["resetBlock", () => resetBlock(HEARING, "Reasons", 1)],
    ["restoreVersion", () => restoreVersion(HEARING, 1, 2)],
    ["addQuote", () => addQuote(HEARING, { job_id: "j", segment_id: "s" })],
    ["removeQuote", () => removeQuote(HEARING, "q")],
    [
      "downloadDecision (draft)",
      () => downloadDecision({ kind: "draft", inputs: { template_id: "t" } }),
    ],
  ];

  it.each(
    writes
  )("%s sends application/octet-stream and never application/json", async (_name, run) => {
    reply(answer(completeDocument()));
    await run();
    expect(sent).toHaveLength(1);
    expect(sent[0].method).not.toBe("GET");
    expect(header(sent[0], "Content-Type")).toBe("application/octet-stream");
    expect(JSON.stringify(sent[0].headers).toLowerCase()).not.toContain(
      "application/json"
    );
  });

  it("a body is the JSON text of the object: a string, not an object, not FormData", async () => {
    reply(answer(completeDocument()));
    await saveBlock(HEARING, "Reasons", ["x"], 1);
    expect(typeof sent[0].body).toBe("string");
  });
});

describe("a refusal", () => {
  function refusal(
    status: number,
    code: string,
    message: string,
    extra: object = {}
  ) {
    return answer({ detail: { code, message, ...extra } }, status);
  }

  it("keeps the API's status, code and sentence, and its list of problems", async () => {
    reply(
      refusal(400, "template_values_invalid", "Some answers are wrong.", {
        problems: ["Date of hearing"],
      })
    );
    const error = await previewDecision({ template_id: "t" }).catch((e) => e);
    expect(error).toBeInstanceOf(DecisionError);
    expect(error).toMatchObject({
      status: 400,
      code: "template_values_invalid",
      message: "Some answers are wrong.",
      problems: ["Date of hearing"],
    });
    expect(error.document).toBeUndefined();
  });

  it("a 409 decision_changed carries the current document", async () => {
    const current = {
      ...completeDocument(),
      state: "draft" as const,
      version: 6,
    };
    reply(
      refusal(
        409,
        "decision_changed",
        "This decision was changed somewhere else."
      ),
      answer(current)
    );
    const error = await saveBlock(HEARING, "Reasons", ["mine"], 5).catch(
      (e) => e
    );
    expect(error).toBeInstanceOf(DecisionError);
    expect(error.status).toBe(409);
    expect(isConflict(error)).toBe(true);
    expect(error.document).toEqual(current);
    // The document came from reading the decision.
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      `PUT /api/decisions/${HEARING}/blocks/Reasons`,
      `GET /api/decisions/${HEARING}`,
    ]);
  });

  it("a 409 decision_not_ready carries the document, whose gaps are the list", async () => {
    const current = incompleteDocument();
    reply(
      refusal(409, "decision_not_ready", "Fix the gaps first."),
      answer(current)
    );
    const error = await setDecisionStatus(HEARING, "ready", 2).catch((e) => e);
    expect(error.code).toBe("decision_not_ready");
    expect(error.document.gaps).toHaveLength(3);
  });

  it("a 409 decision_issued carries the document, and any other 409 does not trigger a read", async () => {
    reply(
      refusal(409, "decision_issued", "It is issued."),
      answer(completeDocument())
    );
    expect(
      (
        await addQuote(HEARING, { job_id: "j", segment_id: "s" }).catch(
          (e) => e
        )
      ).document
    ).toBeDefined();
    sent = [];
    reply(refusal(409, "no_template", "No template."));
    const error = await createDecision(HEARING).catch((e) => e);
    expect(error.code).toBe("no_template");
    expect(error.document).toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it("a conflict whose document cannot be read is still the conflict", async () => {
    reply(
      refusal(409, "decision_changed", "Changed."),
      answer({ detail: "boom" }, 500)
    );
    const error = await saveBlock(HEARING, "Reasons", ["x"], 1).catch((e) => e);
    expect(error).toMatchObject({ status: 409, code: "decision_changed" });
    expect(error.document).toBeUndefined();
  });

  it("a preview refused with 409 has no hearing to read", async () => {
    reply(refusal(409, "decision_changed", "Changed."));
    await previewDecision({ template_id: "t" }).catch(() => undefined);
    expect(sent).toHaveLength(1);
  });

  it("404 decision_tab_off is the quiet not-available state; 404 template_not_available is not", async () => {
    reply(refusal(404, "decision_tab_off", "Not available."));
    const off = await getDecision(HEARING).catch((e) => e);
    expect(isNotAvailable(off)).toBe(true);
    reply(
      refusal(404, "template_not_available", "The template is not available.")
    );
    const gone = await getDecision(HEARING).catch((e) => e);
    expect(isNotAvailable(gone)).toBe(false);
    expect(gone.code).toBe("template_not_available");
    expect(isNotAvailable(new Error("x"))).toBe(false);
    expect(isConflict(new Error("x"))).toBe(false);
  });

  it("a refusal with no code is `unknown`, and a plain-text one still has a status", async () => {
    reply({
      ok: false,
      status: 502,
      headers: { get: () => null },
      json: vi.fn().mockRejectedValue(new Error("html")),
    });
    const error = await getDecision(HEARING).catch((e) => e);
    expect(error).toMatchObject({ status: 502, code: "unknown" });
    expect(error.message).toBeTruthy();
  });

  it("no answer at all is status 0, code network, and a sentence that is ours", async () => {
    mockFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await getDecision(HEARING).catch((e) => e);
    expect(error).toMatchObject({ status: 0, code: "network" });
    expect(error.message).not.toContain("Failed to fetch");
  });

  it("an answer with nothing in it where a document is due is an error, not undefined", async () => {
    reply(answer(undefined, 204));
    const error = await getDecision(HEARING).catch((e) => e);
    expect(error).toBeInstanceOf(DecisionError);
    reply(answer(undefined, 204));
    expect(
      await downloadDecision({ kind: "hearing", hearingId: HEARING }).catch(
        (e) => e
      )
    ).toBeInstanceOf(DecisionError);
  });

  it("the deadline: a call that gets no answer in 15 s is abandoned as a timeout", async () => {
    vi.useFakeTimers();
    let aborted = false;
    mockFetch.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(
              new DOMException("The operation was aborted.", "AbortError")
            );
          });
        })
    );
    expect(DECISION_REQUEST_TIMEOUT_MS).toBe(15_000);
    const pending = getDecision(HEARING).catch((e) => e);
    await vi.advanceTimersByTimeAsync(DECISION_REQUEST_TIMEOUT_MS - 1);
    expect(aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await pending;
    expect(aborted).toBe(true);
    expect(error).toMatchObject({ status: 0, code: "timeout" });
  });

  it("a failed call is only an exception: nothing the caller holds is changed (AC-X15)", async () => {
    const held = completeDocument();
    const before = JSON.stringify(held);
    reply(
      refusal(409, "decision_changed", "Changed."),
      answer(completeDocument())
    );
    await saveBlock(HEARING, "Reasons", ["x"], 1).catch(() => undefined);
    expect(JSON.stringify(held)).toBe(before);
  });
});
