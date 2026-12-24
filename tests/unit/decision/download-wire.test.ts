import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-544: the same download through the real client and a stubbed `fetch`: the requests in order, the
// name read from the real `Content-Disposition` header, the object URL and the click, and a failure that
// writes nothing to disk.

vi.mock("@/lib/environment", () => ({
  isLocalDevelopment: () => true,
  isLocalhostRuntime: () => true,
  shouldPrepopulateLocalDemoData: () => false,
}));

import { downloadDecision } from "@/lib/decision/download";
import { DecisionError } from "@/lib/decision/errors";
import { completeDocument } from "../../fixtures/decision-document";

const HEARING = "7a1e0000-0000-4000-8000-000000000001";
const mockFetch = vi.fn();
const sent: { path: string; method: string; type?: string }[] = [];

function respond(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
) {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => lower[name.toLowerCase()] ?? null },
    json: async () => body,
    blob: async () => new Blob(["docx"]),
  };
}

function script(...answers: ReturnType<typeof respond>[]) {
  let i = 0;
  mockFetch.mockImplementation(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    const headers = (init.headers ?? {}) as Record<string, string>;
    sent.push({
      path: u.pathname,
      method: String(init.method ?? "GET"),
      type: Object.entries(headers).find(
        ([k]) => k.toLowerCase() === "content-type"
      )?.[1],
    });
    const next = answers[Math.min(i, answers.length - 1)];
    i += 1;
    return next;
  });
}

let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;
let clicked: { download: string; href: string }[];

beforeEach(() => {
  sent.length = 0;
  global.fetch = mockFetch;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  createObjectURL = vi.fn(() => "blob:decision");
  revokeObjectURL = vi.fn();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicked.push({ download: this.download, href: this.href });
  });
});
afterEach(() => {
  mockFetch.mockReset();
  vi.restoreAllMocks();
});

describe("download through the client", () => {
  it("none: PUT the draft, then GET the document; saves under the header's name (RFC 5987)", async () => {
    script(
      respond(200, completeDocument()),
      respond(200, null, {
        "Content-Disposition":
          "attachment; filename*=UTF-8''IA-50123-2025%20%28draft%29.docx",
      })
    );
    const name = await downloadDecision(
      { kind: "hearing", hearingId: HEARING },
      { state: "none" }
    );
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      `PUT /api/decisions/${HEARING}`,
      `GET /api/decisions/${HEARING}/document`,
    ]);
    expect(sent[0].type).toBe("application/octet-stream");
    expect(name).toBe("IA-50123-2025 (draft).docx");
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clicked).toEqual([
      { download: "IA-50123-2025 (draft).docx", href: "blob:decision" },
    ]);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:decision");
  });

  it("a stored draft: only GET; a plain quoted name with spaces and brackets", async () => {
    script(
      respond(200, null, {
        "Content-Disposition": 'attachment; filename="IA 1 [final] (2).docx"',
      })
    );
    const name = await downloadDecision(
      { kind: "hearing", hearingId: HEARING },
      { state: "draft" }
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].method).toBe("GET");
    expect(name).toBe("IA 1 [final] (2).docx");
  });

  it("/hearing/current: POST /document with the inputs as octet-stream, no PUT", async () => {
    script(respond(200, null));
    const name = await downloadDecision({
      kind: "draft",
      inputs: { template_id: "t-1" },
    });
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual([
      "POST /api/decisions/document",
    ]);
    expect(sent[0].type).toBe("application/octet-stream");
    expect(name).toBe("decision.docx");
  });

  it.each([
    [401, "not_authenticated"],
    [404, "template_not_available"],
    [500, "render_failed"],
  ])("a %s refusal: a DecisionError with the reference, nothing saved", async (status, code) => {
    script(
      respond(
        status,
        { detail: { code, message: "no" } },
        { "X-Request-Id": "req-77" }
      )
    );
    const failure = await downloadDecision(
      { kind: "hearing", hearingId: HEARING },
      { state: "ready" }
    ).catch((e) => e);
    expect(failure).toBeInstanceOf(DecisionError);
    expect(failure).toMatchObject({ status, code, requestId: "req-77" });
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(clicked).toEqual([]);
  });

  it("a network failure: status 0, nothing saved", async () => {
    mockFetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const failure = await downloadDecision({
      kind: "draft",
      inputs: { template_id: "t-1" },
    }).catch((e) => e);
    expect(failure).toMatchObject({ status: 0, code: "network" });
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
