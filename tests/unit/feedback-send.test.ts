import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api-client";
import {
  characterCount,
  FEEDBACK_CONTENT_TYPE,
  type FeedbackReport,
  hasReadableText,
  sendFeedback,
  storableText,
} from "@/lib/feedback/send-feedback";

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
const request = vi.mocked(apiClient.request);

const HEARING_ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

const ACCEPTED = {
  id: "a-report",
  issue_type: "Bug",
  priority: "Highest",
  ticket: null,
  team_alerted: false,
};

function report(overrides: Partial<FeedbackReport> = {}): FeedbackReport {
  return {
    kind: "problem",
    description: "The audio stopped at 10:42; select the reason from -- <u>",
    impact: "stuck",
    may_contact: true,
    technical: {
      page: "/hearings/:id",
      opened_at: "2026-12-10T10:00:00.000Z",
      web_version: "a4002ba",
      browser: { name: "Edge", major: 131 },
      os: "Windows",
      window_width: 1280,
      window_height: 800,
      appearance: "light",
      online: true,
      failed_calls: [],
    },
    ...overrides,
  };
}

beforeEach(() => request.mockReset());

describe("sendFeedback", () => {
  it("sends the report's JSON as application/octet-stream to POST /api/feedback", async () => {
    request.mockResolvedValue({ data: ACCEPTED, status: 201 });
    const sent = report({ hearing: { hearing_id: HEARING_ID } });

    expect(await sendFeedback(sent)).toEqual({
      sent: true,
      id: "a-report",
      ticket: null,
    });
    expect(request).toHaveBeenCalledTimes(1);
    const [endpoint, init] = request.mock.calls[0];
    expect(endpoint).toBe("/feedback");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "Content-Type": FEEDBACK_CONTENT_TYPE });
    expect(FEEDBACK_CONTENT_TYPE).toBe("application/octet-stream");
    expect(JSON.parse(init?.body as string)).toEqual(sent);
  });

  it("sends a recording after the report's JSON and a newline, in one body", async () => {
    request.mockResolvedValue({ data: ACCEPTED, status: 201 });
    const sent = report({
      recording: {
        mime_type: "video/webm",
        duration_seconds: 48.2,
        with_voice: true,
      },
    });
    const video = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]);

    expect((await sendFeedback(sent, new Blob([video]))).sent).toBe(true);

    const body = request.mock.calls[0][1]?.body as Blob;
    expect(body.type).toBe(FEEDBACK_CONTENT_TYPE);
    const bytes = new Uint8Array(await body.arrayBuffer());
    const end = bytes.indexOf(0x0a);
    expect(JSON.parse(new TextDecoder().decode(bytes.slice(0, end)))).toEqual(
      sent
    );
    expect(Array.from(bytes.slice(end + 1))).toEqual(Array.from(video));
  });

  it("keeps the ticket when the API gives one", async () => {
    request.mockResolvedValue({
      data: { ...ACCEPTED, ticket: "DIAAT-512", team_alerted: true },
      status: 201,
    });

    expect(await sendFeedback(report())).toEqual({
      sent: true,
      id: "a-report",
      ticket: "DIAAT-512",
    });
  });

  it.each([
    ["with none of them", { id: "a-report" }],
    [
      "with ones it does not know",
      {
        ...ACCEPTED,
        issue_type: "Epic",
        priority: "Medium",
        team_alerted: "yes",
      },
    ],
  ])("reads nothing of the type, priority or alert, and counts an answer %s as sent", async (_label, data) => {
    request.mockResolvedValue({ data, status: 201 });

    expect(await sendFeedback(report())).toEqual({
      sent: true,
      id: "a-report",
      ticket: null,
    });
  });

  it.each([
    ["the limit", { error: "x", status: 429 }, report(), "too_many"],
    [
      "the flag switched off",
      { error: "x", status: 403, code: "feedback_reports_disabled" },
      report(),
      "switched_off",
    ],
    [
      "Front Door's own 403 page",
      { error: "x", status: 403 },
      report(),
      "failed",
    ],
    [
      "a hearing the sender cannot read",
      { error: "Hearing not found", status: 404 },
      report({ hearing: { hearing_id: HEARING_ID } }),
      "hearing_not_found",
    ],
    ["a 404 with no hearing", { error: "x", status: 404 }, report(), "failed"],
    [
      "a tab still showing another context, with a hearing",
      { error: "x", status: 409, code: "context_changed" },
      report({ hearing: { hearing_id: HEARING_ID } }),
      "context_changed",
    ],
    [
      "another 409",
      { error: "x", status: 409, code: "something_else" },
      report({ hearing: { hearing_id: HEARING_ID } }),
      "failed",
    ],
    ["a body too large", { error: "x", status: 413 }, report(), "too_large"],
    ["the wrong type", { error: "x", status: 415 }, report(), "failed"],
    ["a refused field", { error: "x", status: 422 }, report(), "failed"],
    ["a server error", { error: "x", status: 500 }, report(), "failed"],
    ["no answer at all", { error: "Failed to fetch" }, report(), "failed"],
    ["an answer with no id", { data: {}, status: 201 }, report(), "failed"],
    [
      "an answer whose ticket is not text",
      { data: { ...ACCEPTED, ticket: 512 }, status: 201 },
      report(),
      "failed",
    ],
  ])("names %s", async (_label, answer, sent, reason) => {
    request.mockResolvedValue(answer);

    expect(await sendFeedback(sent)).toEqual({ sent: false, reason });
  });
});

describe("storableText and characterCount", () => {
  it("turns pasted line and page breaks into new lines and drops other control characters", () => {
    expect(storableText("one\u000Btwo\u000Cthree")).toBe("one\ntwo\nthree");
    expect(storableText("a\u0000b\u0007c\u001Fd\u007Fe")).toBe("abcde");
    expect(storableText("a\u0080b\u0085c\u009Bd\u00A0e")).toBe("abcd\u00A0e");
    expect(storableText("tab\there\r\nnext")).toBe("tab\there\r\nnext");
  });

  it("replaces half of a broken character pair, and keeps whole ones", () => {
    expect(storableText("x\uD83Dy")).toBe("x�y");
    expect(storableText("ok 👍")).toBe("ok 👍");
  });

  it("counts characters as the API does: once trimmed, one for each character", () => {
    expect(characterCount("  hello  ")).toBe(5);
    expect(characterCount("👍".repeat(1000))).toBe(1000);
    expect(characterCount(" \n\t ")).toBe(0);
    expect(characterCount("\u0085")).toBe(0);
  });

  it("finds nothing to read in spaces and invisible characters only, as the API does", () => {
    expect(hasReadableText("\u200B\uFEFF \u2060\u200E\n")).toBe(false);
    expect(hasReadableText(" \u0085\u0007 ")).toBe(false);
    expect(hasReadableText("\u200Bx")).toBe(true);
    expect(hasReadableText("👩\u200D⚖️")).toBe(true);
  });

  it.each([
    ["a variation selector", "\uFE0F"],
    ["the grapheme joiner and spaces", " \u034F\u200B "],
    ["marks with nothing to mark", "\u0301\u20DD"],
    ["Hangul fillers", "\u3164\u115F\uFFA0"],
    ["blank braille cells", "\u2800 \u2800"],
    ["unassigned invisible code points", "\u2065\uFFF0\u{E0002}"],
  ])("finds nothing to read in %s, as the API does", (_label, text) => {
    expect(hasReadableText(text)).toBe(false);
  });

  it("finds something to read in letters with combining accents", () => {
    expect(hasReadableText("Re\u0301sume\u0301 page froze")).toBe(true);
  });
});
